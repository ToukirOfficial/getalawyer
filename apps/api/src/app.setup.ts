import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import type { AppConfig } from "./config.js";

/** Everything the HTTP app needs besides its modules. Tests use the same setup. */
export function setupApp(app: NestExpressApplication, config: AppConfig): void {
  app.setGlobalPrefix("api");
  app.disable("x-powered-by");
  // nginx and the Next.js proxy run on this machine; trust their X-Forwarded-For.
  app.set("trust proxy", "loopback");
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      strictTransportSecurity: { maxAge: 31_536_000 },
    }),
  );
  app.use(cookieParser());
  app.enableCors({ origin: config.webOrigins, credentials: true });
  app.useBodyParser("json", { limit: "1mb" });
  app.enableShutdownHooks();
}
