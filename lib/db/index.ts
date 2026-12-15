import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

export type Db = LibSQLDatabase<typeof schema>;

const cache = globalThis as unknown as { __tokenDashboardDb?: { client: Client; db: Db } };

/** آدرس‌های `file:` و `:memory:` داخل خود libsql اجرا می‌شوند و به token نیاز ندارند (dev و تست). */
function isLocalUrl(url: string): boolean {
  return url === ":memory:" || url.startsWith("file:");
}

export function createTursoClient(
  url = (process.env.TURSO_DATABASE_URL ?? "").trim(),
  authToken = (process.env.TURSO_AUTH_TOKEN ?? "").trim(),
): Client {
  if (!url) {
    throw new Error("TURSO_DATABASE_URL تنظیم نشده است؛ آن را در .env.local بگذارید (مثلاً libsql://<db>.turso.io).");
  }
  if (!isLocalUrl(url) && !authToken) {
    throw new Error("TURSO_AUTH_TOKEN تنظیم نشده است؛ بدون آن اتصال به Turso رد می‌شود.");
  }
  return isLocalUrl(url) ? createClient({ url }) : createClient({ url, authToken });
}

export function createDb(client: Client): Db {
  return drizzle(client, { schema });
}

export function getDb(): Db {
  if (!cache.__tokenDashboardDb) {
    const client = createTursoClient();
    cache.__tokenDashboardDb = { client, db: createDb(client) };
  }
  return cache.__tokenDashboardDb.db;
}

export function getDbClient(): Client {
  getDb();
  return cache.__tokenDashboardDb!.client;
}

export function closeDb(): void {
  const entry = cache.__tokenDashboardDb;
  if (!entry) return;
  entry.client.close();
  delete cache.__tokenDashboardDb;
}
