import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "prisma/config";

// One .env at the repo root serves both apps.
const rootEnv = path.join(import.meta.dirname, "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // "prisma generate" does not connect, so it must also work with no database set.
    url: process.env.DATABASE_URL ?? "postgresql://localhost:5432/getalawyernew_dev",
  },
});
