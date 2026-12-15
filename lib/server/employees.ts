import { and, asc, eq, isNull, like, or } from "drizzle-orm";
import type { Db } from "../db";
import { employees, sessions, transactions, users } from "../db/schema";
import { balanceSql } from "./balance";
import { AppError, isUniqueConstraint, uniqueViolationOn } from "./errors";
import { toLatinDigits } from "../format";
import { type EmployeeCreateInput, type EmployeeUpdateInput } from "../validation";
import { amountTomanFor } from "./settings";
import type { EmployeeDto, UserRole } from "../dto";
import { createUserAccount } from "./auth";

const notDeleted = isNull(employees.deletedAt);

const employeeColumns = {
  id: employees.id,
  fullName: employees.fullName,
  personnelCode: employees.personnelCode,
  mobile: users.mobile,
  role: users.role,
  avatarUrl: employees.avatarUrl,
  status: employees.status,
  balance: balanceSql,
} as const;

type AccountWriter = Pick<Db, "insert" | "update" | "select">;

export async function listEmployees(db: Db, query = ""): Promise<EmployeeDto[]> {
  const q = toLatinDigits(query).trim();
  const search = q
    ? or(like(employees.fullName, `%${q}%`), like(employees.personnelCode, `%${q}%`))
    : undefined;

  const rows = await db
    .select(employeeColumns)
    .from(employees)
    .leftJoin(transactions, eq(transactions.employeeId, employees.id))
    .leftJoin(users, eq(users.employeeId, employees.id))
    .where(search ? and(notDeleted, search) : notDeleted)
    .groupBy(employees.id)
    .orderBy(asc(employees.personnelCode))
    .all();

  return rows as EmployeeDto[];
}

export async function getEmployee(db: Db, id: number): Promise<EmployeeDto> {
  const row = await db
    .select(employeeColumns)
    .from(employees)
    .leftJoin(transactions, eq(transactions.employeeId, employees.id))
    .leftJoin(users, eq(users.employeeId, employees.id))
    .where(and(eq(employees.id, id), notDeleted))
    .groupBy(employees.id)
    .get();
  if (!row) throw new AppError("employee_not_found", "همکار مورد نظر پیدا نشد.", 404);
  return row as EmployeeDto;
}

function rethrowUnique(error: unknown): never {
  if (uniqueViolationOn(error, "users.mobile")) {
    throw new AppError("duplicate_mobile", "این شماره موبایل قبلاً ثبت شده است.", 409);
  }
  if (isUniqueConstraint(error)) {
    throw new AppError("duplicate_personnel_code", "این کد پرسنلی قبلاً ثبت شده است.", 409);
  }
  throw error;
}

type AccountInput = { mobile: string; role: UserRole };

async function syncEmployeeAccount(
  db: AccountWriter,
  employeeId: number,
  fullName: string,
  account: AccountInput | undefined,
): Promise<void> {
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.employeeId, employeeId)).get();

  if (existing) {
    if (!account) {
      await db.update(users).set({ fullName }).where(eq(users.id, existing.id)).run();
      return;
    }
    await db
      .update(users)
      .set({ fullName, mobile: account.mobile, role: account.role })
      .where(eq(users.id, existing.id))
      .run();
    return;
  }

  if (account) {
    await createUserAccount(db, { fullName, mobile: account.mobile, role: account.role, employeeId });
  }
}

function accountInput(input: { mobile?: string; role?: UserRole }): AccountInput | undefined {
  return input.mobile ? { mobile: input.mobile, role: input.role ?? "viewer" } : undefined;
}

export async function createEmployee(db: Db, input: EmployeeCreateInput): Promise<EmployeeDto> {
  let createdId = 0;
  try {
    createdId = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(employees)
        .values({
          fullName: input.fullName,
          personnelCode: input.personnelCode,
          status: input.status,
          avatarUrl: input.avatarUrl ?? null,
          createdAt: new Date(),
        })
        .returning({ id: employees.id })
        .all();
      const id = inserted[0].id;

      await syncEmployeeAccount(tx, id, input.fullName, accountInput(input));

      const initial = input.initialTokens ?? 0;
      if (initial > 0) {
        await tx
          .insert(transactions)
          .values({
            employeeId: id,
            type: "grant",
            tokens: initial,
            amountToman: await amountTomanFor(tx, initial),
            description: "موجودی اولیه",
            createdAt: new Date(),
          })
          .run();
      }

      return id;
    });
  } catch (error) {
    rethrowUnique(error);
  }

  return getEmployee(db, createdId);
}

export async function updateEmployee(db: Db, id: number, input: EmployeeUpdateInput): Promise<EmployeeDto> {
  const current = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.id, id), notDeleted))
    .get();
  if (!current) throw new AppError("employee_not_found", "همکار مورد نظر پیدا نشد.", 404);

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(employees)
        .set({
          fullName: input.fullName,
          personnelCode: input.personnelCode,
          status: input.status,
          avatarUrl: input.avatarUrl ?? null,
        })
        .where(eq(employees.id, id))
        .run();

      await syncEmployeeAccount(tx, id, input.fullName, accountInput(input));
    });
  } catch (error) {
    rethrowUnique(error);
  }

  return getEmployee(db, id);
}

export async function deleteEmployee(db: Db, id: number): Promise<void> {
  const now = new Date();
  await db.transaction(async (tx) => {
    const current = await tx
      .select({ id: employees.id, fullName: employees.fullName })
      .from(employees)
      .where(and(eq(employees.id, id), notDeleted))
      .get();
    if (!current) throw new AppError("employee_not_found", "همکار مورد نظر پیدا نشد.", 404);

    const balanceRow = await tx
      .select({ balance: balanceSql })
      .from(transactions)
      .where(eq(transactions.employeeId, current.id))
      .get();
    const balance = Number(balanceRow?.balance ?? 0);

    if (balance > 0) {
      await tx
        .insert(transactions)
        .values({
          employeeId: current.id,
          type: "spend",
          tokens: balance,
          amountToman: await amountTomanFor(tx, balance),
          description: `توکن‌های "${current.fullName}" به دلیل حذف کاربر پاک شد.`,
          createdAt: now,
        })
        .run();
    }

    const account = await tx.select({ id: users.id }).from(users).where(eq(users.employeeId, current.id)).get();
    if (account) {
      await tx.delete(sessions).where(eq(sessions.userId, account.id)).run();
      await tx.delete(users).where(eq(users.id, account.id)).run();
    }

    await tx.update(employees).set({ deletedAt: now }).where(eq(employees.id, current.id)).run();
  });
}
