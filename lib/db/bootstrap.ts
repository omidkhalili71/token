import path from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getDb, type Db } from "./index";
import { ensureDefaultAdmin, ensureDefaultSettings } from "./seed";

export const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle");

export async function applyMigrations(db: Db = getDb()): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
}

export async function bootstrapDatabase(db: Db = getDb()): Promise<Db> {
  await applyMigrations(db);
  await ensureDefaultAdmin(db);
  await ensureDefaultSettings(db);
  return db;
}
