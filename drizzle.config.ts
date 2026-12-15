import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
  dialect: "sqlite",
  // برای `db:generate` اتصالی انجام نمی‌شود؛ این مقدار فقط برای `db:push` خوانده می‌شود.
  dbCredentials: { url: process.env.TURSO_DATABASE_URL ?? "file:./data/drizzle-kit.db" },
});
