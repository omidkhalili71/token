import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createTestDb, seedSampleData } from "./fixtures";
import { transactions } from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import { AppError } from "@/lib/server/errors";
import { computeBalance } from "@/lib/server/balance";
import { createEmployee, deleteEmployee, listEmployees, updateEmployee } from "@/lib/server/employees";
import { createTransaction, listTransactions } from "@/lib/server/transactions";
import { getStats } from "@/lib/server/stats";
import { transactionCreateSchema, employeeCreateSchema } from "@/lib/validation";
import { TOKEN_VALUE_TOMAN } from "@/lib/config";

let db: Db;
let disposeDb: () => void;

async function employeeByCode(code: string) {
  const found = (await listEmployees(db)).find((e) => e.personnelCode === code);
  if (!found) throw new Error(`همکار ${code} پیدا نشد`);
  return found;
}

function spend(employeeId: number, tokens: number, description = "خرید بستنی در کافه شرکت") {
  return createTransaction(db, { employeeId, type: "spend", tokens, description });
}

async function transactionCount(): Promise<number> {
  return Number((await db.select({ n: sql<number>`count(*)` }).from(transactions).get())?.n ?? 0);
}

async function thrownCode(action: () => unknown): Promise<string | null> {
  try {
    await action();
    return null;
  } catch (error) {
    return error instanceof AppError ? error.code : null;
  }
}

beforeAll(async () => {
  const created = await createTestDb();
  db = created.db;
  disposeDb = created.dispose;
  await seedSampleData(db);
});

afterAll(() => disposeDb());

describe("داده‌ی seed و فرمول کارت‌ها", () => {
  it("موجودی‌ها دقیقاً ۱۲، ۸، ۳۵، ۰ و ۲۱ است", async () => {
    expect((await listEmployees(db)).map((e) => e.balance)).toEqual([12, 8, 35, 0, 21]);
  });

  it("مجموع توکن‌ها = اهدا شده − مصرف شده = مجموع موجودی‌ها", async () => {
    const stats = await getStats(db);
    const balances = (await listEmployees(db)).reduce((sum, e) => sum + e.balance, 0);
    expect(stats.grantedTokens).toBe(129);
    expect(stats.spentTokens).toBe(53);
    expect(stats.totalTokens).toBe(stats.grantedTokens - stats.spentTokens);
    expect(stats.totalTokens).toBe(balances);
  });

  it("همکار غیرفعال در لیست هست ولی در «همکاران فعال» شمارده نمی‌شود", async () => {
    expect((await listEmployees(db)).some((e) => e.personnelCode === "1004")).toBe(true);
    expect((await getStats(db)).activeEmployees).toBe(4);
  });
});

describe("قانون ۱ — سقف موجودی در مصرف", () => {
  it("مصرف تا سقف موجودی مجاز است", async () => {
    const maryam = await employeeByCode("1002");
    expect(maryam.balance).toBe(8);
    const result = await spend(maryam.id, 8);
    expect(result.balanceAfter).toBe(0);
    expect(await computeBalance(db, maryam.id)).toBe(0);
  });

  it("مصرف بیشتر از موجودی رد می‌شود و ردیفی اضافه نمی‌کند", async () => {
    const ali = await employeeByCode("1001");
    const before = await transactionCount();
    expect(await thrownCode(() => spend(ali.id, ali.balance + 1))).toBe("insufficient_balance");
    expect(await transactionCount()).toBe(before);
    expect(await computeBalance(db, ali.id)).toBe(ali.balance);
  });

  it("خطای موجودی ناکافی کد و پیام فارسی با status 409 دارد", async () => {
    const ali = await employeeByCode("1001");
    await expect(spend(ali.id, ali.balance + 1)).rejects.toThrowError(AppError);
    try {
      await spend(ali.id, ali.balance + 1);
      expect.unreachable("باید خطا می‌داد");
    } catch (error) {
      const appError = error as AppError;
      expect(appError.code).toBe("insufficient_balance");
      expect(appError.status).toBe(409);
      expect(appError.message).toContain("موجودی کافی نیست");
    }
  });

  it("تعداد توکن صفر یا اعشاری از همان اسکیمای Zod رد می‌شود ولی عدد منفی پذیرفته است", async () => {
    const ali = await employeeByCode("1001");
    const base = { employeeId: ali.id, type: "spend", description: "تست" };
    for (const tokens of [0, 2.5]) {
      expect(() => transactionCreateSchema.parse({ ...base, tokens })).toThrow();
    }
    expect(transactionCreateSchema.parse({ ...base, tokens: -3 }).tokens).toBe(-3);
  });
});

describe("قانون ۱ب — توکن منفی و بدهکار شدن", () => {
  async function addEmployee(personnelCode: string, initialTokens: number) {
    return createEmployee(db, {
      fullName: `تست منفی ${personnelCode}`,
      personnelCode,
      status: "active",
      avatarUrl: undefined,
      initialTokens,
    });
  }

  it("افزایشِ منفی موجودی را کم می‌کند و می‌تواند آن را زیر صفر ببرد", async () => {
    const target = await addEmployee("1031", 3);
    const result = await createTransaction(db, {
      employeeId: target.id,
      type: "grant",
      tokens: -7,
      description: "اصلاح ثبت اشتباه",
    });

    expect(result.balanceAfter).toBe(-4);
    expect(result.amountToman).toBe(-7 * TOKEN_VALUE_TOMAN);
    expect(await computeBalance(db, target.id)).toBe(-4);
    expect((await employeeByCode("1031")).balance).toBe(-4);
  });

  it("مصرفِ مثبت همچنان تا سقف موجودی محدود است", async () => {
    const target = await addEmployee("1032", 2);
    expect(await thrownCode(() => spend(target.id, 3))).toBe("insufficient_balance");
    expect(await computeBalance(db, target.id)).toBe(2);
  });

  it("مصرفِ منفی مثل بازگشت توکن موجودی را زیاد می‌کند", async () => {
    const target = await addEmployee("1033", 5);
    await spend(target.id, 5);
    const result = await createTransaction(db, {
      employeeId: target.id,
      type: "spend",
      tokens: -2,
      description: "بازگشت توکن",
    });
    expect(result.balanceAfter).toBe(2);
    expect(result.amountToman).toBe(-2 * TOKEN_VALUE_TOMAN);
  });

  it("تراکنش منفی جمع کارت‌ها را هم درست جابه‌جا می‌کند", async () => {
    const target = await addEmployee("1034", 6);
    const before = await getStats(db);
    await createTransaction(db, { employeeId: target.id, type: "grant", tokens: -4, description: "کسر" });
    const after = await getStats(db);

    expect(after.grantedTokens).toBe(before.grantedTokens - 4);
    expect(after.totalTokens).toBe(before.totalTokens - 4);
  });
});

describe("قانون ۲ — همکار غیرفعال یا حذف‌شده", () => {
  it("خرج توکن روی همکار غیرفعال رد می‌شود", async () => {
    const neda = await employeeByCode("1004");
    expect(neda.status).toBe("inactive");
    await expect(spend(neda.id, 1)).rejects.toThrowError(/غیرفعال/);
  });

  it("خرج توکن روی همکار حذف‌شده رد می‌شود", async () => {
    const hamed = await employeeByCode("1005");
    await deleteEmployee(db, hamed.id);
    await expect(spend(hamed.id, 1)).rejects.toThrowError(/پیدا نشد/);
  });

  it("اهدای توکن روی همکار غیرفعال مجاز است (تصمیم: فقط مصرف محدود می‌شود)", async () => {
    const neda = await employeeByCode("1004");
    const before = neda.balance;
    const result = await createTransaction(db, { employeeId: neda.id, type: "grant", tokens: 5, description: "پاداش" });
    expect(result.balanceAfter).toBe(before + 5);
  });
});

describe("قانون ۳ — ثبت و چک موجودی در یک transaction", () => {
  it("دو مصرف پشت‌هم روی همان snapshot نمی‌توانند موجودی را منفی کنند", async () => {
    const said = await employeeByCode("1003");
    const initial = said.balance;
    const first = await spend(said.id, 20);
    const second = await spend(said.id, 15);
    expect([first.balanceAfter, second.balanceAfter]).toEqual([initial - 20, initial - 35]);
    expect(await computeBalance(db, said.id)).toBe(0);
    await expect(spend(said.id, 1)).rejects.toThrowError(/موجودی کافی نیست/);
  });

  it("خطای داخل transaction باعث می‌شود هیچ ردیفی نوشته نشود", async () => {
    const ali = await employeeByCode("1001");
    const before = await transactionCount();
    await expect(spend(ali.id, ali.balance + 5)).rejects.toThrow();
    expect(await transactionCount()).toBe(before);
  });

  it("همکار با موجودی اولیه، grant را در همان transaction می‌نویسد", async () => {
    const created = await createEmployee(db, {
      fullName: "زهرا کاظمی",
      personnelCode: "1006",
      status: "active",
      avatarUrl: undefined,
      initialTokens: 7,
    });
    expect(created.balance).toBe(7);
    const history = (await listTransactions(db, { pageSize: 500 })).items.filter((t) => t.employeeId === created.id);
    expect(history).toHaveLength(1);
    expect(history[0].description).toBe("موجودی اولیه");
    expect(history[0].type).toBe("grant");
  });
});

describe("قانون ۴ — یکتا بودن کد پرسنلی", () => {
  it("ساخت همکار با کد تکراری خطای duplicate_personnel_code می‌دهد", async () => {
    await expect(
      createEmployee(db, {
        fullName: "تکراری",
        personnelCode: "1001",
        status: "active",
        avatarUrl: undefined,
      }),
    ).rejects.toThrowError(/کد پرسنلی قبلاً/);
  });

  it("کد پرسنلی با ارقام فارسی نرمال می‌شود و همان تکرار شناسایی می‌شود", async () => {
    const input = employeeCreateSchema.parse({
      fullName: "تکراری فارسی",
      personnelCode: "۱۰۰۱",
      status: "active",
    });
    expect(input.personnelCode).toBe("1001");
    await expect(createEmployee(db, input)).rejects.toThrowError(/کد پرسنلی قبلاً/);
  });

  it("ویرایش به کد تکراری رد می‌شود و ردیف جدیدی ساخته نمی‌شود", async () => {
    const zahra = await employeeByCode("1006");
    await expect(
      updateEmployee(db, zahra.id, {
        fullName: zahra.fullName,
        personnelCode: "1002",
        status: "active",
        avatarUrl: undefined,
      }),
    ).rejects.toThrowError(/کد پرسنلی قبلاً/);
    expect((await employeeByCode("1006")).personnelCode).toBe("1006");
  });
});

describe("قانون ۵ — توضیحات اجباری و حداکثر ۲۰۰ کاراکتر", () => {
  it("توضیحات خالی یا بلند رد می‌شود", async () => {
    const ali = await employeeByCode("1001");
    expect(() => transactionCreateSchema.parse({ employeeId: ali.id, type: "spend", tokens: 1, description: "   " })).toThrow();
    expect(() =>
      transactionCreateSchema.parse({ employeeId: ali.id, type: "spend", tokens: 1, description: "ب".repeat(201) }),
    ).toThrow();
  });

  it("۲۰۰ کاراکتر پذیرفته می‌شود", async () => {
    const ali = await employeeByCode("1001");
    const parsed = transactionCreateSchema.parse({
      employeeId: ali.id,
      type: "spend",
      tokens: 1,
      description: "ب".repeat(200),
    });
    expect(parsed.description).toHaveLength(200);
  });
});

describe("قانون ۶ — تراکنش‌ها غیرقابل ویرایش و حذف", () => {
  it("پوشه‌ی سرویس تراکنش فقط تابع ثبت و خواندن export دارد", async () => {
    const module = await import("@/lib/server/transactions");
    const mutations = Object.keys(module).filter((name) => /update|delete|edit|patch/i.test(name));
    expect(mutations).toEqual([]);
  });

  it("حذف همکار تراکنش‌های او را پاک نمی‌کند", async () => {
    const before = await transactionCount();
    const created = await createEmployee(db, {
      fullName: "رضا نوری",
      personnelCode: "1007",
      status: "active",
      avatarUrl: undefined,
      initialTokens: 3,
    });
    await deleteEmployee(db, created.id);
    expect(await transactionCount()).toBe(before + 2);
    expect((await listEmployees(db)).some((e) => e.id === created.id)).toBe(false);
    const history = (await listTransactions(db, { pageSize: 500 })).items.filter((t) => t.employeeId === created.id);
    expect(history.map((t) => t.type).sort()).toEqual(["grant", "spend"]);
  });
});

describe("حذف همکار — پاک شدن توکن‌های باقی‌مانده", () => {
  it("موجودی باقی‌مانده با یک تراکنش مصرف صفر می‌شود و در گزارش می‌ماند", async () => {
    const created = await createEmployee(db, {
      fullName: "مینا صادقی",
      personnelCode: "1008",
      status: "active",
      avatarUrl: undefined,
      initialTokens: 6,
    });
    const statsBefore = await getStats(db);

    await deleteEmployee(db, created.id);

    expect(await computeBalance(db, created.id)).toBe(0);
    const history = (await listTransactions(db, { pageSize: 500 })).items.filter((t) => t.employeeId === created.id);
    expect(history).toHaveLength(2);
    const clearing = history.find((t) => t.type === "spend");
    expect(clearing?.description).toBe('توکن‌های "مینا صادقی" به دلیل حذف کاربر پاک شد.');
    expect(clearing?.tokens).toBe(6);
    expect(clearing?.amountToman).toBe(6 * TOKEN_VALUE_TOMAN);

    const statsAfter = await getStats(db);
    expect(statsAfter.grantedTokens).toBe(statsBefore.grantedTokens);
    expect(statsAfter.spentTokens).toBe(statsBefore.spentTokens + 6);
    expect(statsAfter.totalTokens).toBe(statsBefore.totalTokens - 6);
    expect((await listEmployees(db)).reduce((sum, e) => sum + e.balance, 0)).toBe(statsAfter.totalTokens);
  });

  it("همکار با موجودی صفر، ردیف تراکنش اضافی نمی‌سازد", async () => {
    const created = await createEmployee(db, {
      fullName: "سمانه قاسمی",
      personnelCode: "1009",
      status: "active",
      avatarUrl: undefined,
    });
    const before = await transactionCount();
    await deleteEmployee(db, created.id);
    expect(await transactionCount()).toBe(before);
  });

  it("همکار غیرفعال با موجودی مثبت هم با حذف صفر می‌شود", async () => {
    const neda = await employeeByCode("1004");
    const clearedTokens = neda.balance + 4;
    await createTransaction(db, { employeeId: neda.id, type: "grant", tokens: 4, description: "پاداش" });

    await deleteEmployee(db, neda.id);

    expect(await computeBalance(db, neda.id)).toBe(0);
    const clearing = (await listTransactions(db, { pageSize: 500 })).items.find(
      (t) => t.employeeId === neda.id && t.description.includes("حذف کاربر"),
    );
    expect(clearing?.tokens).toBe(clearedTokens);
  });

  it("حذف دوباره 404 می‌دهد و ردیف تکراری پاک‌سازی نمی‌سازد", async () => {
    const created = await createEmployee(db, {
      fullName: "طهره امینی",
      personnelCode: "1010",
      status: "active",
      avatarUrl: undefined,
      initialTokens: 2,
    });
    await deleteEmployee(db, created.id);
    const before = await transactionCount();
    await expect(deleteEmployee(db, created.id)).rejects.toThrowError(/پیدا نشد/);
    expect(await transactionCount()).toBe(before);
  });
});
