import { closeDb, getDb } from "../lib/db";
import { employees, sessions, transactions, users } from "../lib/db/schema";
import { bootstrapDatabase } from "../lib/db/bootstrap";
import { loadEnvFiles } from "./load-env";

loadEnvFiles();

/** ترتیب به خاطر `foreign key` است: فرزند قبل از پدر. */
const tablesInOrder = [sessions, users, transactions, employees] as const;

async function main(): Promise<void> {
  const db = getDb();
  console.log(`⚠ تمام ردیف‌های ${process.env.TURSO_DATABASE_URL} پاک می‌شود.`);
  for (const table of tablesInOrder) {
    await db.delete(table).run();
  }
  await bootstrapDatabase(db);
  closeDb();
  console.log("✓ بازنشانی انجام شد؛ schema می‌ماند و فقط داده‌ها و حساب مدیر/تنظیمات از نو ساخته می‌شود.");
}

main().catch((error) => {
  console.error("✗ بازنشانی ناموفق بود:", error instanceof Error ? error.message : error);
  process.exit(1);
});
