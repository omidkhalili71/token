import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import type { Db } from "../db";
import { employees, transactions } from "../db/schema";
import { TRANSACTIONS_PAGE_SIZE } from "../config";
import { type TransactionCreateInput } from "../validation";
import { AppError } from "./errors";
import { balanceSql } from "./balance";
import { amountTomanFor } from "./settings";
import type { TransactionDto } from "../dto";

const transactionColumns = {
  id: transactions.id,
  employeeId: transactions.employeeId,
  employeeName: employees.fullName,
  type: transactions.type,
  tokens: transactions.tokens,
  amountToman: transactions.amountToman,
  description: transactions.description,
  createdAt: transactions.createdAt,
} as const;

export type TransactionFilters = {
  type?: "grant" | "spend";
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
};

export async function listTransactions(
  db: Db,
  filters: TransactionFilters = {},
): Promise<{ items: TransactionDto[]; page: number; pageSize: number; total: number }> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = filters.pageSize ?? TRANSACTIONS_PAGE_SIZE;

  const conditions = [];
  if (filters.type) conditions.push(eq(transactions.type, filters.type));
  if (filters.from) conditions.push(gte(transactions.createdAt, filters.from));
  if (filters.to) conditions.push(lte(transactions.createdAt, endOfDay(filters.to)));

  const where = conditions.length ? and(...conditions) : undefined;

  const [totalRow, rows] = await Promise.all([
    db.select({ n: sql<number>`count(*)` }).from(transactions).where(where).get(),
    db
      .select(transactionColumns)
      .from(transactions)
      .innerJoin(employees, eq(employees.id, transactions.employeeId))
      .where(where)
      .orderBy(desc(transactions.createdAt), desc(transactions.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .all(),
  ]);

  return {
    items: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    page,
    pageSize,
    total: Number(totalRow?.n ?? 0),
  };
}

function endOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(23, 59, 59, 999);
  return copy;
}

export type CreateTransactionResult = {
  id: number;
  employeeId: number;
  type: "grant" | "spend";
  tokens: number;
  amountToman: number;
  description: string;
  createdAt: string;
  balanceAfter: number;
};

export async function createTransaction(
  db: Db,
  input: TransactionCreateInput,
  now = new Date(),
): Promise<CreateTransactionResult> {
  return db.transaction(async (tx) => {
    const readBalance = async (employeeId: number) =>
      Number(
        (
          await tx
            .select({ balance: balanceSql })
            .from(transactions)
            .where(eq(transactions.employeeId, employeeId))
            .get()
        )?.balance ?? 0,
      );

    const employee = await tx
      .select({ id: employees.id, status: employees.status, deletedAt: employees.deletedAt })
      .from(employees)
      .where(eq(employees.id, input.employeeId))
      .get();

    if (!employee || employee.deletedAt) {
      throw new AppError("employee_not_found", "همکار مورد نظر پیدا نشد.", 404);
    }

    if (input.type === "spend") {
      if (employee.status !== "active") {
        throw new AppError("employee_inactive", "روی همکار غیرفعال نمی‌شود توکن خرج کرد.", 409);
      }
      const balance = await readBalance(input.employeeId);
      if (input.tokens > balance) {
        throw new AppError(
          "insufficient_balance",
          `موجودی کافی نیست. موجودی فعلی ${balance} توکن است.`,
          409,
        );
      }
    }

    const amountToman =
      input.type === "grant" || input.amountToman === undefined
        ? await amountTomanFor(tx, input.tokens)
        : input.amountToman;

    const inserted = await tx
      .insert(transactions)
      .values({
        employeeId: employee.id,
        type: input.type,
        tokens: input.tokens,
        amountToman,
        description: input.description,
        createdAt: now,
      })
      .returning({ id: transactions.id })
      .all();

    return {
      id: inserted[0].id,
      employeeId: employee.id,
      type: input.type,
      tokens: input.tokens,
      amountToman,
      description: input.description,
      createdAt: now.toISOString(),
      balanceAfter: await readBalance(employee.id),
    };
  });
}
