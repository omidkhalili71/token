import { closeDb } from "../lib/db";
import { bootstrapDatabase } from "../lib/db/bootstrap";
import { loadEnvFiles } from "./load-env";

loadEnvFiles();

async function main(): Promise<void> {
  await bootstrapDatabase();
  closeDb();
}

main().catch((error) => {
  console.error("✗ آماده‌سازی دیتابیس ناموفق بود:", error instanceof Error ? error.message : error);
  process.exit(1);
});
