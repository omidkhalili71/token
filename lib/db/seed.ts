import { eq } from "drizzle-orm";
import { DEFAULT_ADMIN_FULL_NAME, DEFAULT_ADMIN_MOBILE, DEFAULT_PASSWORD, TOKEN_VALUE_TOMAN } from "../config";
import type { Db } from "./index";
import { settings, users } from "./schema";
import { hashPassword } from "../server/passwords";
import { isUniqueConstraint } from "../server/errors";
import type { UserRole } from "../dto";

type AccountWriter = Pick<Db, "insert" | "select">;

/** ردیف تک‌نفره‌ی تنظیمات؛ `id` عمداً ثابت است تا هرگز دومین ردیف ساخته نشود. */
export const SETTINGS_ID = 1;

export async function ensureDefaultSettings(db: AccountWriter, now = new Date()): Promise<void> {
  const existing = await db.select({ id: settings.id }).from(settings).where(eq(settings.id, SETTINGS_ID)).get();
  if (existing) return;

  await db
    .insert(settings)
    .values({ id: SETTINGS_ID, tokenValueToman: TOKEN_VALUE_TOMAN, updatedAt: now })
    .run();
}

export async function ensureDefaultAdmin(db: AccountWriter, now = new Date()): Promise<void> {
  await ensureUserAccount(db, { fullName: DEFAULT_ADMIN_FULL_NAME, mobile: DEFAULT_ADMIN_MOBILE, role: "admin" }, now);
}

export async function ensureUserAccount(
  db: AccountWriter,
  input: { fullName: string; mobile: string; role: UserRole; employeeId?: number | null },
  now = new Date(),
): Promise<void> {
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.mobile, input.mobile)).get();
  if (existing) return;

  try {
    await db
      .insert(users)
      .values({
        fullName: input.fullName,
        mobile: input.mobile,
        passwordHash: hashPassword(DEFAULT_PASSWORD),
        role: input.role,
        employeeId: input.employeeId ?? null,
        createdAt: now,
      })
      .run();
  } catch (error) {
    if (!isUniqueConstraint(error)) throw error;
  }
}
