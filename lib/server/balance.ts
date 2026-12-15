import { eq, sql } from "drizzle-orm";
import type { Db } from "../db";
import { transactions } from "../db/schema";

export const balanceSql = sql<number>`coalesce(sum(case when ${transactions.type} = 'grant' then ${transactions.tokens} else -${transactions.tokens} end), 0)`;

export async function computeBalance(db: Db, employeeId: number): Promise<number> {
  const row = await db
    .select({ balance: balanceSql })
    .from(transactions)
    .where(eq(transactions.employeeId, employeeId))
    .get();
  return Number(row?.balance ?? 0);
}
