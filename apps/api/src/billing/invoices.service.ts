import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
  type StreamableFile,
} from "@nestjs/common";
import PDFDocument from "pdfkit";
import type { AdminInvoiceDto, FirmInvoicesDto, InvoiceDto, InvoiceQuery, Page } from "@gal/shared";
import { pounds } from "../bookings/text.js";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser, FirmUser } from "../common/decorators.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { FilesService } from "../files/files.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { QueueService } from "../queue/queue.service.js";
import { invoiceNumber, invoicePeriod, nextAttemptAt } from "../rules/billing.js";
import { fromLondon, toLondon } from "../rules/london-time.js";
import { StripeService } from "../stripe/stripe.service.js";
import { assertNotLinked } from "../common/conflicts.js";

const PAGE_SIZE = 20;
const HOUR_MS = 3_600_000;
const SIGN_OFF = ["Get A Lawyer"];

const invoiceInclude = {
  lines: {
    orderBy: { createdAt: "asc" },
    include: { booking: { select: { reference: true } } },
  },
} satisfies Prisma.InvoiceInclude;
type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;

const toInvoice = (invoice: InvoiceRow): InvoiceDto => ({
  id: invoice.id,
  number: invoice.number,
  period: invoice.period,
  totalPence: invoice.totalPence,
  status: invoice.status,
  createdAt: invoice.createdAt.toISOString(),
  paidAt: invoice.paidAt?.toISOString() ?? null,
  attempts: invoice.attempts,
  nextAttemptAt: invoice.status === "due" ? (invoice.nextAttemptAt?.toISOString() ?? null) : null,
  lastError: invoice.lastError,
  pdfReady: invoice.pdfFileId !== null,
  lines: invoice.lines.map((line) => ({
    description: line.description,
    amountPence: line.amountPence,
    bookingReference: line.booking?.reference ?? null,
  })),
});

const monthName = (period: string): string =>
  new Date(`${period}-01T12:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
const ukDate = (date: Date): string =>
  date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });

/**
 * The firm's monthly invoice (PRD 5.8.6–7, S-08): fees that could not come out of a client's
 * payment. Built for the month just ended, charged to the card on file, tried again 3 and 7
 * days later, and after that the firm is hidden from the marketplace until it is paid.
 */
@Injectable()
export class InvoicesService implements OnModuleInit {
  private readonly logger = new Logger("Invoices");

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(StripeService) private readonly stripe: StripeService,
    @Inject(QueueService) private readonly queue: QueueService,
    @Inject(FilesService) private readonly files: FilesService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.queue.register("invoices.tick", () => this.tick());
    this.queue.register("invoice.pdf", (data) => this.writePdf((data as { id: string }).id));
    // Hourly, not once on the 1st: a server that was down that night still catches up.
    this.queue.every("invoices.tick", 60);
  }

  async tick(now = new Date()): Promise<void> {
    await this.build(now);
    await this.chargeDue(now);
  }

  // ── Building ──────────────────────────────────────────────────────────────────────────────

  /** Fees earned and not yet on an invoice, for bookings that ended before `before` (null = all). */
  private owed(before: Date | null, firmId?: string) {
    return this.db.booking.findMany({
      where: {
        ...(firmId ? { firmId } : {}),
        feeStatus: "earned",
        invoiceFeePence: { gt: 0 },
        ...(before ? { endsAt: { lt: before } } : {}),
        invoiceLines: { none: {} },
      },
      select: {
        id: true,
        firmId: true,
        reference: true,
        serviceName: true,
        startsAt: true,
        feeType: true,
        invoiceFeePence: true,
      },
      orderBy: { startsAt: "asc" },
    });
  }

  /** One invoice per firm for the month just ended. Safe to run again: it only fills gaps. */
  async build(now = new Date()): Promise<number> {
    const period = invoicePeriod(now);
    const monthStart = fromLondon(`${toLondon(now).date.slice(0, 7)}-01`);
    const [done, bookings, credits] = await Promise.all([
      this.db.invoice.findMany({ where: { period }, select: { firmId: true } }),
      this.owed(monthStart),
      this.db.invoiceLine.findMany({ where: { invoiceId: null } }),
    ]);
    const skip = new Set(done.map((invoice) => invoice.firmId));
    const firmIds = new Set([...bookings, ...credits].map((item) => item.firmId));
    let built = 0;
    for (const firmId of firmIds) {
      if (skip.has(firmId)) continue;
      const fees = bookings.filter((booking) => booking.firmId === firmId);
      const waiting = credits.filter((credit) => credit.firmId === firmId);
      const totalPence =
        fees.reduce((sum, booking) => sum + booking.invoiceFeePence, 0) +
        waiting.reduce((sum, credit) => sum + credit.amountPence, 0);
      // Nothing owed (or more credit than fees): no invoice, and it all waits for next month.
      if (totalPence <= 0) continue;
      try {
        const invoice = await this.db.$transaction(async (tx) => {
          const sequence = (await tx.invoice.count({ where: { period } })) + 1;
          const created = await tx.invoice.create({
            data: {
              firmId,
              period,
              number: invoiceNumber(period, sequence),
              totalPence,
              nextAttemptAt: now,
            },
          });
          await tx.invoiceLine.createMany({
            data: fees.map((booking) => ({
              firmId,
              invoiceId: created.id,
              bookingId: booking.id,
              description: `${booking.feeType === "processing" ? "Processing fee" : "New-client fee"}: ${booking.serviceName}, ${ukDate(booking.startsAt)}`,
              amountPence: booking.invoiceFeePence,
            })),
          });
          await tx.invoiceLine.updateMany({
            where: { id: { in: waiting.map((credit) => credit.id) }, invoiceId: null },
            data: { invoiceId: created.id },
          });
          await this.audit.log(
            {
              actor: null,
              action: "invoice.create",
              entity: "Invoice",
              entityId: created.id,
              firmId,
              after: { number: created.number, totalPence },
            },
            tx,
          );
          return created;
        });
        built++;
        await this.queue.add("invoice.pdf", { id: invoice.id });
        await this.tellOwners(firmId, {
          subject: `Your Get A Lawyer invoice for ${monthName(period)}`,
          text: [
            `Invoice ${invoice.number} for ${monthName(period)} is ${pounds(totalPence)}.`,
            "We will charge the card on file. There is nothing you need to do.",
            `See it and download the PDF: ${this.config.publicUrl}/portal/billing`,
          ],
        });
      } catch (error) {
        // One firm's problem (two builds at once, say) does not stop the others.
        this.logger.error(`Could not build the invoice for firm ${firmId}: ${String(error)}`);
      }
    }
    return built;
  }

  // ── Charging ──────────────────────────────────────────────────────────────────────────────

  async chargeDue(now = new Date()): Promise<void> {
    const due = await this.db.invoice.findMany({
      where: { status: "due", nextAttemptAt: { lte: now } },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });
    for (const invoice of due) {
      try {
        await this.charge(invoice.id, now);
      } catch (error) {
        this.logger.error(`Could not charge invoice ${invoice.id}: ${String(error)}`);
      }
    }
  }

  /** One try at the card. A try that is cut short is repeated with the same key an hour later. */
  async charge(id: string, now = new Date(), by: AuthUser | null = null): Promise<void> {
    const invoice = await this.db.invoice.findUnique({
      where: { id },
      include: {
        firm: { select: { name: true, stripeCustomerId: true, stripePaymentMethodId: true } },
      },
    });
    if (!invoice || invoice.status === "paid") return;
    // Whoever changes the row first has the try; a second click or a second worker stops here.
    const claimed = await this.db.invoice.updateMany({
      where: { id, status: invoice.status, updatedAt: invoice.updatedAt },
      data: { nextAttemptAt: invoice.status === "due" ? new Date(now.getTime() + HOUR_MS) : null },
    });
    if (claimed.count === 0) return;

    const result = await this.stripe.chargeInvoice({
      customerId: invoice.firm.stripeCustomerId,
      paymentMethodId: invoice.firm.stripePaymentMethodId,
      amountPence: invoice.totalPence,
      description: `Get A Lawyer invoice ${invoice.number}`,
      metadata: { invoiceId: invoice.id, firmId: invoice.firmId },
      idempotencyKey: `invoice-${invoice.id}-${invoice.attempts + 1}`,
    });

    if (result.ok) {
      await this.db.$transaction((tx) =>
        this.settle(tx, invoice, { by, paymentIntentId: result.id, now }),
      );
      await this.queue.add("invoice.pdf", { id });
      await this.tellOwners(invoice.firmId, {
        subject: `Invoice ${invoice.number} is paid`,
        text: [`We charged ${pounds(invoice.totalPence)} to your card. Thank you.`],
      });
      return;
    }

    const attempts = invoice.attempts + 1;
    const next = invoice.status === "unpaid" ? null : nextAttemptAt(invoice.createdAt, attempts);
    await this.db.$transaction(async (tx) => {
      await tx.invoice.update({
        where: { id },
        data: {
          attempts,
          lastError: result.reason,
          status: next ? "due" : "unpaid",
          nextAttemptAt: next,
        },
      });
      if (!next) {
        await tx.firm.update({ where: { id: invoice.firmId }, data: { feesOverdue: true } });
      }
      await this.audit.log(
        {
          actor: by,
          action: "invoice.charge_failed",
          entity: "Invoice",
          entityId: id,
          firmId: invoice.firmId,
          after: { attempts, status: next ? "due" : "unpaid" },
        },
        tx,
      );
    });
    if (invoice.status === "unpaid") return;
    const billing = `${this.config.publicUrl}/portal/billing`;
    await this.tellOwners(invoice.firmId, {
      subject: next
        ? `We could not take payment for invoice ${invoice.number}`
        : `Invoice ${invoice.number} is unpaid: your firm is hidden from search`,
      text: next
        ? [
            `The charge of ${pounds(invoice.totalPence)} did not go through: ${result.reason}`,
            `We will try again on ${ukDate(next)}. You can change the card here: ${billing}`,
          ]
        : [
            `Three tries to charge ${pounds(invoice.totalPence)} did not go through: ${result.reason}`,
            "Your firm is hidden from the Get A Lawyer search until this invoice is paid. Your own booking link still works.",
            `Change the card and tell us, and we will try again: ${billing}`,
          ],
    });
  }

  /** Marks an invoice paid and brings the firm back into the marketplace if nothing else is owed. */
  private async settle(
    tx: Prisma.TransactionClient,
    invoice: { id: string; firmId: string; attempts: number; status: string },
    how: { by: AuthUser | null; paymentIntentId?: string; byHand?: boolean; now: Date },
  ): Promise<void> {
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        status: "paid",
        paidAt: how.now,
        nextAttemptAt: null,
        lastError: null,
        ...(how.paymentIntentId
          ? { stripePaymentIntentId: how.paymentIntentId, attempts: invoice.attempts + 1 }
          : {}),
        ...(how.byHand ? { markedPaidById: how.by?.id ?? null } : {}),
      },
    });
    await this.unhide(tx, invoice.firmId);
    await this.audit.log(
      {
        actor: how.by,
        action: how.byHand ? "invoice.mark_paid" : "invoice.paid",
        entity: "Invoice",
        entityId: invoice.id,
        firmId: invoice.firmId,
        before: { status: invoice.status },
        after: { status: "paid" },
      },
      tx,
    );
  }

  private async unhide(tx: Prisma.TransactionClient, firmId: string): Promise<void> {
    const unpaid = await tx.invoice.count({ where: { firmId, status: "unpaid" } });
    if (unpaid === 0) await tx.firm.update({ where: { id: firmId }, data: { feesOverdue: false } });
  }

  /**
   * A fee that was invoiced turned out not to be owed (an accepted appeal, a refund). An
   * invoice not yet paid is made smaller; a paid one becomes a credit on the next invoice.
   * Returns the invoice whose PDF needs writing again, if any.
   */
  async credit(
    tx: Prisma.TransactionClient,
    booking: { id: string; firmId: string; reference: string },
    why: string,
  ): Promise<string | null> {
    const lines = await tx.invoiceLine.findMany({
      where: { bookingId: booking.id },
      include: { invoice: { select: { id: true, status: true, totalPence: true } } },
    });
    const owedPence = lines.reduce((sum, line) => sum + line.amountPence, 0);
    if (owedPence <= 0) return null;
    const invoice = lines.find((line) => line.amountPence > 0)?.invoice ?? null;
    const open = invoice !== null && invoice.status !== "paid";
    await tx.invoiceLine.create({
      data: {
        firmId: booking.firmId,
        bookingId: booking.id,
        invoiceId: open ? invoice.id : null,
        description: `Credit for ${booking.reference}: ${why}`,
        amountPence: -owedPence,
      },
    });
    if (!open) return null;
    const totalPence = invoice.totalPence - owedPence;
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        totalPence,
        ...(totalPence <= 0
          ? { status: "paid", paidAt: new Date(), nextAttemptAt: null, lastError: null }
          : {}),
      },
    });
    if (totalPence <= 0) await this.unhide(tx, booking.firmId);
    return invoice.id;
  }

  refreshPdf(id: string): Promise<void> {
    return this.queue.add("invoice.pdf", { id });
  }

  // ── Admin actions ─────────────────────────────────────────────────────────────────────────

  async retry(admin: AuthUser, id: string): Promise<AdminInvoiceDto> {
    const invoice = await this.db.invoice.findUnique({
      where: { id },
      select: { status: true, firmId: true },
    });
    if (!invoice) throw new NotFoundException("Invoice not found");
    assertNotLinked(admin, invoice.firmId);
    if (invoice.status === "paid") throw new ConflictException("This invoice is already paid.");
    await this.charge(id, new Date(), admin);
    return this.adminOne(id);
  }

  async markPaid(admin: AuthUser, id: string): Promise<AdminInvoiceDto> {
    const invoice = await this.db.invoice.findUnique({ where: { id } });
    if (!invoice) throw new NotFoundException("Invoice not found");
    assertNotLinked(admin, invoice.firmId);
    await this.db.$transaction(async (tx) => {
      const claimed = await tx.invoice.updateMany({
        where: { id, status: { not: "paid" }, updatedAt: invoice.updatedAt },
        data: { status: "paid" },
      });
      if (claimed.count === 0) {
        throw new ConflictException("This invoice is already paid, or has just been changed.");
      }
      await this.settle(tx, invoice, { by: admin, byHand: true, now: new Date() });
    });
    await this.queue.add("invoice.pdf", { id });
    return this.adminOne(id);
  }

  // ── Reading ───────────────────────────────────────────────────────────────────────────────

  async forFirm(user: FirmUser): Promise<FirmInvoicesDto> {
    const [firm, invoices, owed, credits] = await Promise.all([
      this.db.firm.findUniqueOrThrow({ where: { id: user.firmId }, select: { feesOverdue: true } }),
      this.db.invoice.findMany({
        where: { firmId: user.firmId },
        include: invoiceInclude,
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
      this.owed(null, user.firmId),
      this.db.invoiceLine.aggregate({
        where: { firmId: user.firmId, invoiceId: null },
        _sum: { amountPence: true },
      }),
    ]);
    const comingPence =
      owed.reduce((sum, booking) => sum + booking.invoiceFeePence, 0) +
      (credits._sum.amountPence ?? 0);
    return {
      hidden: firm.feesOverdue,
      comingPence: Math.max(0, comingPence),
      invoices: invoices.map(toInvoice),
    };
  }

  private adminInclude = {
    ...invoiceInclude,
    firm: { select: { id: true, name: true, stripePaymentMethodId: true, feesOverdue: true } },
  } satisfies Prisma.InvoiceInclude;

  private toAdmin(
    invoice: Prisma.InvoiceGetPayload<{ include: InvoicesService["adminInclude"] }>,
  ): AdminInvoiceDto {
    return {
      ...toInvoice(invoice),
      firm: {
        id: invoice.firm.id,
        name: invoice.firm.name,
        hasCard: invoice.firm.stripePaymentMethodId !== null,
        hidden: invoice.firm.feesOverdue,
      },
      paidByHand: invoice.markedPaidById !== null,
    };
  }

  private async adminOne(id: string): Promise<AdminInvoiceDto> {
    return this.toAdmin(
      await this.db.invoice.findUniqueOrThrow({ where: { id }, include: this.adminInclude }),
    );
  }

  async list(query: InvoiceQuery): Promise<Page<AdminInvoiceDto>> {
    const where: Prisma.InvoiceWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.firmId ? { firmId: query.firmId } : {}),
      ...(query.q
        ? {
            OR: [
              { number: { contains: query.q, mode: "insensitive" } },
              { firm: { name: { contains: query.q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.db.invoice.findMany({
        where,
        include: this.adminInclude,
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.db.invoice.count({ where }),
    ]);
    return {
      items: items.map((item) => this.toAdmin(item)),
      total,
      page: query.page,
      pageSize: PAGE_SIZE,
    };
  }

  /** The owner's own invoice, or any invoice for platform staff. */
  async openPdf(user: AuthUser, id: string): Promise<StreamableFile> {
    const invoice = await this.db.invoice.findFirst({
      where: { id, ...(user.firmId ? { firmId: user.firmId } : {}) },
      select: { pdfFileId: true },
    });
    if (!invoice) throw new NotFoundException("Invoice not found");
    if (!invoice.pdfFileId) {
      throw new ConflictException("The PDF is still being made. Try again in a minute.");
    }
    return this.files.openStored(invoice.pdfFileId);
  }

  // ── PDF and email ─────────────────────────────────────────────────────────────────────────

  /** Writes (or rewrites) the PDF. Runs on the queue. */
  async writePdf(id: string): Promise<void> {
    const invoice = await this.db.invoice.findUnique({
      where: { id },
      include: { ...invoiceInclude, firm: { select: { name: true } }, pdfFile: true },
    });
    if (!invoice) return;
    const buffer = await this.pdf(invoice, invoice.firm.name);
    const upload = {
      buffer,
      size: buffer.length,
      originalname: `${invoice.number}.pdf`,
    } as Express.Multer.File;
    await this.db.$transaction(async (tx) => {
      const file = await this.files.store(tx, upload, {
        firmId: invoice.firmId,
        mime: "application/pdf",
      });
      await tx.invoice.update({ where: { id }, data: { pdfFileId: file.id } });
      if (invoice.pdfFile) await tx.storedFile.delete({ where: { id: invoice.pdfFile.id } });
    });
    if (invoice.pdfFile) await this.files.discard([invoice.pdfFile]);
  }

  private pdf(invoice: InvoiceRow, firmName: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: "A4", margin: 56, info: { Title: invoice.number } });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      const right = doc.page.width - 56;
      const width = right - 56;
      doc.font("Helvetica-Bold").fontSize(20).text("Get A Lawyer");
      doc.font("Helvetica").fontSize(10).fillColor("#555555").text("Invoice for marketplace fees");
      doc.moveDown(2).fillColor("#000000");

      doc.font("Helvetica-Bold").fontSize(14).text(`Invoice ${invoice.number}`);
      doc.font("Helvetica").fontSize(10).moveDown(0.5);
      doc.text(`To: ${firmName}`);
      doc.text(`For: ${monthName(invoice.period)}`);
      doc.text(`Date: ${ukDate(invoice.createdAt)}`);
      doc.text(
        invoice.status === "paid" && invoice.paidAt
          ? `Status: paid on ${ukDate(invoice.paidAt)}`
          : "Status: to be charged to the card on file",
      );
      doc.moveDown(1.5);

      const amountWidth = 80;
      const row = (left: string, amount: string, bold = false) => {
        if (doc.y > doc.page.height - 110) doc.addPage();
        const y = doc.y;
        doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(10);
        doc.text(amount, right - amountWidth, y, { width: amountWidth, align: "right" });
        doc.text(left, 56, y, { width: width - amountWidth - 12 });
        doc.moveDown(0.5);
      };
      const rule = () => {
        doc.moveTo(56, doc.y).lineTo(right, doc.y).strokeColor("#cccccc").stroke();
        doc.moveDown(0.5);
      };
      row("Description", "Amount", true);
      rule();
      for (const line of invoice.lines) {
        const reference = line.booking ? ` (${line.booking.reference})` : "";
        const amount =
          line.amountPence < 0 ? `-${pounds(-line.amountPence)}` : pounds(line.amountPence);
        row(`${line.description}${reference}`, amount);
      }
      rule();
      row("Total", pounds(invoice.totalPence), true);

      doc.moveDown(2).font("Helvetica").fontSize(9).fillColor("#555555");
      doc.text(
        "A new-client fee is owed only when the firm keeps the client's money, or when a free appointment is completed. Fees taken from a client's card payment are not on this invoice.",
        56,
        doc.y,
        { width },
      );
      doc.end();
    });
  }

  private async tellOwners(
    firmId: string,
    message: { subject: string; text: string[] },
  ): Promise<void> {
    const owners = await this.db.firmMember.findMany({
      where: { firmId, removedAt: null, role: "owner" },
      select: { user: { select: { email: true } } },
    });
    await this.notifications.emailAll(
      owners.map((owner) => owner.user.email),
      { firmId, subject: message.subject, text: [...message.text, "", ...SIGN_OFF].join("\n") },
    );
  }
}
