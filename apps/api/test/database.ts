import { loadRootEnv } from "../src/config.js";

/** The tests use their own database: the configured one with "_test" added to its name. */
export function testDatabaseUrl(): string {
  loadRootEnv();
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/_test$/, "")}_test`;
  return url.toString();
}
