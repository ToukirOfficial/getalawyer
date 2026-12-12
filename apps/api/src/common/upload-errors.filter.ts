import {
  type ArgumentsHost,
  BadRequestException,
  Catch,
  type ExceptionFilter,
  HttpException,
  PayloadTooLargeException,
} from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";

/**
 * An upload whose body stops short (a dropped connection, or a file far over the limit cut
 * off by a proxy) reaches multer as a plain error. Answer it as a clear 400, not a 500.
 */
@Catch()
export class UploadErrorsFilter extends BaseExceptionFilter implements ExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost): void {
    const e = exception as { storageErrors?: unknown; message?: string } | null;
    if (
      !(exception instanceof HttpException) &&
      e &&
      (Array.isArray(e.storageErrors) ||
        /Unexpected end of form|Request aborted/.test(e.message ?? ""))
    ) {
      super.catch(
        new BadRequestException("The upload did not finish. Use a file under 10 MB and try again"),
        host,
      );
      return;
    }
    // Multer's own size limit says only "File too large"; say what the limit is.
    if (exception instanceof PayloadTooLargeException) {
      super.catch(new PayloadTooLargeException("The file is larger than 10 MB"), host);
      return;
    }
    super.catch(exception, host);
  }
}
