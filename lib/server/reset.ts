import { count } from "drizzle-orm";
import type { Db } from "../db";
import { transactions } from "../db/schema";

/**
 * فقط تاریخچه می‌رود: چون موجودی از مجموع تراکنش‌ها مشتق می‌شود، با خالی‌شدن این جدول
 * موجودی همه‌ی همکاران خودبه‌خود صفر می‌شود و لازم نیست چیزی در `employees` نوشته شود.
 */
export async function clearTransactions(db: Db): Promise<number> {
  return db.transaction(async (tx) => {
    const total = Number((await tx.select({ n: count() }).from(transactions).get())?.n ?? 0);
    await tx.delete(transactions).run();
    return total;
  });
}
