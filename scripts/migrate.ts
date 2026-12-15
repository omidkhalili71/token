import { closeDb } from "../lib/db";
import { applyMigrations } from "../lib/db/bootstrap";
import { loadEnvFiles } from "./load-env";

loadEnvFiles();

async function main(): Promise<void> {
  await applyMigrations();
  closeDb();
  console.log("✓ migration اعمال شد");
}

main().catch((error) => {
  console.error("✗ migration ناموفق بود:", error instanceof Error ? error.message : error);
  process.exit(1);
});
