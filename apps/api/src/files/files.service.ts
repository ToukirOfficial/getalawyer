import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  StreamableFile,
} from "@nestjs/common";
import { MAX_UPLOAD_MB } from "@gal/shared";
import type { AuthUser } from "../common/decorators.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import type { Prisma, StoredFile } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.module.js";

export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png"];
export const DOCUMENT_TYPES = ["application/pdf", ...IMAGE_TYPES];

/** The file's first bytes decide its type, never the name or the browser's claim. */
function sniff(buffer: Buffer): string | null {
  const head = buffer.subarray(0, 8);
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  return null;
}

/** Uploads live in a private folder under random names; downloads check permission first. */
@Injectable()
export class FilesService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Checks the upload before anything is written. Returns the real file type. */
  check(file: Express.Multer.File | undefined, accept: string[], label: string): string {
    if (!file) throw new BadRequestException(`Choose a file for ${label}`);
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new BadRequestException(`The file for ${label} is larger than ${MAX_UPLOAD_MB} MB`);
    }
    const mime = sniff(file.buffer);
    if (!mime || !accept.includes(mime)) {
      const kinds = accept.includes("application/pdf") ? "a PDF, JPG or PNG" : "a JPG or PNG";
      throw new BadRequestException(`Upload ${kinds} file for ${label}`);
    }
    return mime;
  }

  /** Writes the file to disk and records it. Call `discard` if the surrounding work fails. */
  async store(
    tx: Prisma.TransactionClient,
    file: Express.Multer.File,
    opts: { firmId: string; mime: string; isPublic?: boolean; uploadedById?: string },
  ): Promise<StoredFile> {
    const storageName = randomBytes(24).toString("hex");
    const dir = path.join(this.config.storageDir, opts.firmId);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(path.join(dir, storageName), file.buffer, { mode: 0o600, flag: "wx" });
    return tx.storedFile.create({
      data: {
        firmId: opts.firmId,
        storageName,
        originalName: path.basename(file.originalname).slice(0, 200),
        mime: opts.mime,
        size: file.size,
        isPublic: opts.isPublic ?? false,
        uploadedById: opts.uploadedById ?? null,
      },
    });
  }

  async discard(files: Pick<StoredFile, "firmId" | "storageName">[]): Promise<void> {
    for (const file of files) {
      await rm(path.join(this.config.storageDir, file.firmId, file.storageName), { force: true });
    }
  }

  /** Logos and photos, for anyone. A private file answers "not found" here. */
  async openPublic(id: string): Promise<StreamableFile> {
    const file = await this.db.storedFile.findFirst({ where: { id, isPublic: true } });
    if (!file) throw new NotFoundException("File not found");
    return this.stream(file);
  }

  /**
   * Platform admin and support see every file; a verifier only documents and pictures. A firm's owner and admin see their firm's files.
   * A lawyer sees files they uploaded and their own documents.
   */
  async open(user: AuthUser, id: string): Promise<StreamableFile> {
    const file = await this.db.storedFile.findUnique({
      where: { id },
      include: { documents: { select: { lawyerId: true } }, invoice: { select: { id: true } } },
    });
    const missing = new NotFoundException("File not found");
    if (!file) throw missing;
    if (user.role === "platform_verifier") {
      // PRD 5.13: verification documents and profile pictures only, never invoices or client files.
      if (file.documents.length === 0 && !file.isPublic) throw missing;
    } else if (user.role !== "platform_admin" && user.role !== "support") {
      if (file.firmId !== user.firmId) throw missing;
      // Invoices are the owner's business only.
      if (file.invoice && user.role !== "owner") throw missing;
      if (user.role === "lawyer") {
        const own =
          file.uploadedById === user.id ||
          file.documents.some((d) => d.lawyerId !== null && d.lawyerId === user.lawyerId);
        if (!own && !file.isPublic) throw missing;
      }
    }
    return this.stream(file);
  }

  /** For a caller that has already checked who is asking. */
  async openStored(id: string): Promise<StreamableFile> {
    const file = await this.db.storedFile.findUnique({ where: { id } });
    if (!file) throw new NotFoundException("File not found");
    return this.stream(file);
  }

  private stream(file: StoredFile): StreamableFile {
    const name = encodeURIComponent(file.originalName);
    return new StreamableFile(
      createReadStream(path.join(this.config.storageDir, file.firmId, file.storageName)),
      {
        type: file.mime,
        length: file.size,
        disposition: `inline; filename*=UTF-8''${name}`,
      },
    );
  }
}
