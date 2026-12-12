import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { setupApp } from "./app.setup.js";
import { loadConfig, loadRootEnv } from "./config.js";
import { RealtimeService } from "./realtime/realtime.service.js";

async function bootstrap(): Promise<void> {
  loadRootEnv();
  const config = loadConfig();
  // rawBody: webhook signatures are checked on the exact bytes received.
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    rawBody: true,
  });
  setupApp(app, config);
  // Socket.IO shares the HTTP server (plan: one API process holds the sockets).
  app.get(RealtimeService).attach(app.getHttpServer());
  // Local only: nginx is the one door to the internet.
  await app.listen(config.port, "127.0.0.1");
  new Logger("Bootstrap").log(`API listening on http://127.0.0.1:${config.port}/api`);
}

void bootstrap();
