import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addDays, differenceInCalendarDays, startOfMonth } from "date-fns-jalali";
import { closeDb, createDb, createTursoClient, getDb, type Db } from "@/lib/db";
import { bootstrapDatabase } from "@/lib/db/bootstrap";
import { employees, transactions } from "@/lib/db/schema";
import { ensureUserAccount } from "@/lib/db/seed";
import { expectedAmountToman } from "@/lib/validation";
import type { UserRole } from "@/lib/dto";

export type TestDb = { db: Db; dispose: () => void };

const TEMP_ROOT = path.join(os.tmpdir(), "token-dashboard-tests");
const STALE_AFTER_MS = 10 * 60 * 1000;
const pendingDirs = new Set<string>();
let dbCounter = 0;
let swept = false;

/** libsql هندل connectionِ transaction را آزاد نمی‌کند، پس فایل روی ویندوز قفل می‌ماند و پاک‌سازی فقط بهترین‌تلاش است. */
function removeDir(dir: string): void {
  pendingDirs.delete(dir);
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* اجراهای بعدی پوشه‌ی رهاشده را جاروب می‌کنند */
  }
}

process.on("exit", () => {
  for (const dir of pendingDirs) removeDir(dir);
});

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** پوشه‌های `db-<pid>-…` مربوط به پروسه‌های مرده‌ی قبلی تا پیش از ساخت DB تازه پاک می‌شوند. */
function sweepStaleRuns(): void {
  if (swept) return;
  swept = true;
  let entries: string[];
  try {
    entries = fs.readdirSync(TEMP_ROOT);
  } catch {
    return;
  }
  const now = Date.now();
  for (const entry of entries) {
    const pid = Number(/^db-(\d+)-/.exec(entry)?.[1]);
    if (!pid || pid === process.pid) continue;
    const dir = path.join(TEMP_ROOT, entry);
    let mtimeMs: number;
    try {
      mtimeMs = fs.statSync(dir).mtimeMs;
    } catch {
      // worker موازیِ همان اجرا دقیقاً بین readdir و stat همین پوشه را جاروب کرده است.
      continue;
    }
    if (now - mtimeMs < STALE_AFTER_MS || isPidAlive(pid)) continue;
    removeDir(dir);
  }
}

/**
 * `:memory:` در libsqlِ محلی قابل استفاده نیست: `client.transaction()` کانکشن فعلی را تصرف می‌کند و
 * کانکشن بعدی را تازه می‌سازد، یعنی دیتابیس حافظه‌ای هر connection جداست و داده‌ی commit‌شده گم می‌شود.
 * پس هر DB تست یک فایل موقت مستقل است؛ `asAppDb` همان فایل را به `getDb()` روت‌ها وصل می‌کند.
 */
export async function createTestDb({ asAppDb = false }: { asAppDb?: boolean } = {}): Promise<TestDb> {
  fs.mkdirSync(TEMP_ROOT, { recursive: true });
  sweepStaleRuns();
  const dir = fs.mkdtempSync(path.join(TEMP_ROOT, `db-${process.pid}-${dbCounter++}-`));
  pendingDirs.add(dir);
  const url = `file:${path.join(dir, "app.db").replaceAll("\\", "/")}`;

  if (!asAppDb) {
    const client = createTursoClient(url);
    const db = await bootstrapDatabase(createDb(client));
    return {
      db,
      dispose: () => {
        client.close();
        removeDir(dir);
      },
    };
  }

  const previousUrl = process.env.TURSO_DATABASE_URL;
  closeDb();
  process.env.TURSO_DATABASE_URL = url;
  const db = await bootstrapDatabase(getDb());
  return {
    db,
    dispose: () => {
      closeDb();
      if (previousUrl === undefined) delete process.env.TURSO_DATABASE_URL;
      else process.env.TURSO_DATABASE_URL = previousUrl;
      removeDir(dir);
    },
  };
}


type SeedEntry = { type: "grant" | "spend"; tokens: number; description: string };
type SeedEmployee = {
  fullName: string;
  personnelCode: string;
  status: "active" | "inactive";
  entries: SeedEntry[];
  account?: { mobile: string; role: UserRole };
};

const SEED_EMPLOYEES: SeedEmployee[] = [
  {
    fullName: "علی رضایی",
    personnelCode: "1001",
    status: "active",
    account: { mobile: "09120000001", role: "operator" },
    entries: [
      { type: "grant", tokens: 20, description: "پاداش ماهانه" },
      { type: "spend", tokens: 8, description: "خرید بستنی در کافه شرکت" },
    ],
  },
  {
    fullName: "مریم احمدی",
    personnelCode: "1002",
    status: "active",
    account: { mobile: "09120000002", role: "viewer" },
    entries: [
      { type: "grant", tokens: 18, description: "پاداش ماهانه" },
      { type: "spend", tokens: 10, description: "خرید نوشیدنی" },
    ],
  },
  {
    fullName: "سعید محمدی",
    personnelCode: "1003",
    status: "active",
    entries: [
      { type: "grant", tokens: 50, description: "تشویق بابت پروژه موفق" },
      { type: "spend", tokens: 15, description: "خرید نوشیدنی" },
    ],
  },
  {
    fullName: "ندا کریمی",
    personnelCode: "1004",
    status: "inactive",
    entries: [
      { type: "grant", tokens: 11, description: "تشویق بابت پروژه موفق" },
      { type: "spend", tokens: 11, description: "خرید شکلات" },
    ],
  },
  {
    fullName: "حامد اسدی",
    personnelCode: "1005",
    status: "active",
    entries: [
      { type: "grant", tokens: 30, description: "پاداش ماهانه" },
      { type: "spend", tokens: 9, description: "خرید بستنی در کافه شرکت" },
    ],
  },
];

const HOURS = [9, 10, 11, 12, 14, 15, 16, 17, 18, 13, 8, 19];

function spreadDatesWithinPersianMonth(count: number, now: Date): Date[] {
  const monthStart = startOfMonth(now);
  const span = Math.max(1, differenceInCalendarDays(now, monthStart) + 1);
  return Array.from({ length: count }, (_, i) => {
    const dayOffset = count === 1 ? 0 : Math.floor((i * (span - 1)) / (count - 1));
    const candidate = addDays(monthStart, dayOffset);
    candidate.setHours(HOURS[i % HOURS.length], (i * 7) % 60, 0, 0);
    if (candidate.getTime() > now.getTime()) {
      candidate.setTime(now.getTime() - (count - i) * 60_000);
    }
    return candidate;
  });
}

export async function seedSampleData(db: Db, now = new Date()): Promise<void> {
  const dates = spreadDatesWithinPersianMonth(SEED_EMPLOYEES.reduce((n, e) => n + e.entries.length, 0), now);
  let cursor = 0;

  await db.transaction(async (tx) => {
    const ids: number[] = [];
    for (const employee of SEED_EMPLOYEES) {
      const inserted = await tx
        .insert(employees)
        .values({
          fullName: employee.fullName,
          personnelCode: employee.personnelCode,
          status: employee.status,
          avatarUrl: null,
          createdAt: startOfMonth(now),
        })
        .returning({ id: employees.id })
        .all();
      ids.push(inserted[0].id);
    }

    for (const [employeeIndex, employee] of SEED_EMPLOYEES.entries()) {
      if (employee.account) {
        await ensureUserAccount(
          tx,
          {
            fullName: employee.fullName,
            mobile: employee.account.mobile,
            role: employee.account.role,
            employeeId: ids[employeeIndex],
          },
          now,
        );
      }

      for (const entry of employee.entries) {
        await tx
          .insert(transactions)
          .values({
            employeeId: ids[employeeIndex],
            type: entry.type,
            tokens: entry.tokens,
            amountToman: expectedAmountToman(entry.tokens),
            description: entry.description,
            createdAt: dates[cursor++],
          })
          .run();
      }
    }
  });
}
