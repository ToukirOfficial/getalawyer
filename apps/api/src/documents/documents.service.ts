import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DOCUMENT_TYPE_LABELS, type DocumentDto, type DocumentUploadInput } from "@gal/shared";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser, FirmUser } from "../common/decorators.js";
import { DOCUMENT_TYPES, FilesService } from "../files/files.service.js";
import type { Prisma, StoredFile } from "../generated/prisma/client.js";
import { ComplianceService } from "../compliance/compliance.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.module.js";
import { assertNotLinked } from "../common/conflicts.js";

export const documentInclude = {
  file: { select: { originalName: true } },
  lawyer: { select: { id: true, member: { select: { user: { select: { name: true } } } } } },
} satisfies Prisma.DocumentInclude;

type DocumentRow = Prisma.DocumentGetPayload<{ include: typeof documentInclude }>;

const DAY = 24 * 60 * 60 * 1000;

export function toDocumentDto(row: DocumentRow): DocumentDto {
  const today = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const daysLeft = Math.round((row.expiresOn.getTime() - today) / DAY);
  return {
    id: row.id,
    type: row.type,
    lawyer: row.lawyer ? { id: row.lawyer.id, name: row.lawyer.member.user.name } : null,
    fileId: row.fileId,
    fileName: row.file.originalName,
    expiresOn: row.expiresOn.toISOString().slice(0, 10),
    daysLeft,
    // Past its date counts as expired even before the nightly job has marked it.
    status: daysLeft < 0 && row.status !== "rejected" ? "expired" : row.status,
    rejectionReason: row.rejectionReason,
    uploadedAt: row.createdAt.toISOString(),
  };
}

/** Insurance and practising certificates, each with an expiry date (PRD 5.10). */
@Injectable()
export class DocumentsService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(FilesService) private readonly files: FilesService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ComplianceService) private readonly compliance: ComplianceService,
  ) {}

  /** Managers see the firm's documents; a lawyer sees only their own certificates. */
  async list(user: FirmUser): Promise<DocumentDto[]> {
    if (user.role === "lawyer" && !user.lawyerId) return [];
    const rows = await this.db.document.findMany({
      where: {
        firmId: user.firmId,
        ...(user.role === "lawyer" ? { lawyerId: user.lawyerId } : {}),
      },
      include: documentInclude,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return rows.map(toDocumentDto);
  }

  async upload(
    user: FirmUser,
    input: DocumentUploadInput,
    upload: Express.Multer.File | undefined,
  ): Promise<DocumentDto> {
    const isLawyer = user.role === "lawyer";
    let lawyerId: string | null = null;
    if (input.type === "insurance") {
      if (isLawyer) throw new ForbiddenException("Only the firm's managers upload insurance");
    } else {
      lawyerId = isLawyer ? user.lawyerId : (input.lawyerId ?? user.lawyerId);
      if (isLawyer && input.lawyerId && input.lawyerId !== user.lawyerId) {
        throw new ForbiddenException("You can only upload your own certificate");
      }
      if (!lawyerId) throw new BadRequestException("Choose whose certificate this is");
      const lawyer = await this.db.lawyerProfile.findFirst({
        where: { id: lawyerId, firmId: user.firmId, member: { removedAt: null } },
        select: { id: true },
      });
      if (!lawyer) throw new NotFoundException("Lawyer not found");
    }
    const mime = this.files.check(upload, DOCUMENT_TYPES, "the document");
    const written: StoredFile[] = [];
    try {
      const row = await this.db.$transaction(async (tx) => {
        const file = await this.files.store(tx, upload!, {
          firmId: user.firmId,
          mime,
          uploadedById: user.id,
        });
        written.push(file);
        return tx.document.create({
          data: {
            firmId: user.firmId,
            lawyerId,
            type: input.type,
            fileId: file.id,
            expiresOn: new Date(`${input.expiresOn}T00:00:00Z`),
          },
          include: documentInclude,
        });
      });
      return toDocumentDto(row);
    } catch (error) {
      await this.files.discard(written);
      throw error;
    }
  }

  /** Admin checks a document that arrived after the firm or lawyer was approved. */
  async review(actor: AuthUser, id: string, reason: string | null): Promise<void> {
    const row = await this.db.document.findUnique({
      where: { id },
      include: { ...documentInclude, firm: { select: { name: true } } },
    });
    if (!row) throw new NotFoundException("Document not found");
    assertNotLinked(actor, row.firmId);
    if (row.status !== "pending") throw new ConflictException("This document was already checked");
    const status = reason === null ? "approved" : "rejected";
    await this.db.$transaction(async (tx) => {
      await tx.document.update({
        where: { id },
        data: { status, rejectionReason: reason, reviewedAt: new Date(), reviewedById: actor.id },
      });
      await this.audit.log(
        {
          actor,
          action: `document.${status}`,
          entity: "Document",
          entityId: id,
          firmId: row.firmId,
          before: { status: "pending" },
          after: { status, type: row.type },
        },
        tx,
      );
    });
    // A firm or lawyer suspended for this expired document goes live again (PRD W10).
    if (reason === null) await this.compliance.liftIfCovered(id);
    if (reason !== null) {
      const whose = row.lawyer ? ` for ${row.lawyer.member.user.name}` : "";
      await this.notify.emailAll(await this.notify.firmManagers(row.firmId), {
        firmId: row.firmId,
        subject: `Document not accepted: ${DOCUMENT_TYPE_LABELS[row.type]}`,
        text: [
          `We could not accept the ${DOCUMENT_TYPE_LABELS[row.type].toLowerCase()}${whose}.`,
          `Reason: ${reason}`,
          "",
          "Please upload a new one:",
          this.notify.link("/portal/documents"),
        ].join("\n"),
      });
    }
  }
}
