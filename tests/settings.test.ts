import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_PASSWORD, TOKEN_VALUE_TOMAN } from "@/lib/config";
import type { EmployeeDto, SessionDto, SettingsDto, TransactionDto } from "@/lib/dto";
import { createTestDb, seedSampleData, type TestDb } from "./fixtures";

let testDb: TestDb;
let loginRoute: typeof import("@/app/api/auth/login/route");
let settingsRoute: typeof import("@/app/api/settings/route");
let transactionsRoute: typeof import("@/app/api/transactions/route");
let employeesRoute: typeof import("@/app/api/employees/route");
let employeesByIdRoute: typeof import("@/app/api/employees/[id]/route");

function jsonOf<T>(res: Response): Promise<T> {
  return res.json() as Promise<T>;
}

function req(pathname: string, method: string, body?: unknown, accessToken?: string) {
  return new Request(`http://localhost/api${pathname}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function signIn(identifier: string): Promise<string> {
  const res = await loginRoute.POST(req("/auth/login", "POST", { identifier, password: DEFAULT_PASSWORD }));
  expect(res.status).toBe(200);
  return (await jsonOf<SessionDto>(res)).accessToken;
}

async function addEmployee(token: string, fullName: string, personnelCode: string): Promise<EmployeeDto> {
  const res = await employeesRoute.POST(
    req("/employees", "POST", { fullName, personnelCode, status: "active" }, token),
  );
  expect(res.status).toBe(201);
  return jsonOf<EmployeeDto>(res);
}

async function grant(token: string, employeeId: number, tokens: number): Promise<TransactionDto & { balanceAfter: number }> {
  const res = await transactionsRoute.POST(
    req("/transactions", "POST", { employeeId, type: "grant", tokens, description: "کمک رفاهی" }, token),
  );
  expect(res.status).toBe(201);
  return jsonOf(res);
}

beforeAll(async () => {
  testDb = await createTestDb({ asAppDb: true });
  await seedSampleData(testDb.db);

  loginRoute = await import("@/app/api/auth/login/route");
  settingsRoute = await import("@/app/api/settings/route");
  transactionsRoute = await import("@/app/api/transactions/route");
  employeesRoute = await import("@/app/api/employees/route");
  employeesByIdRoute = await import("@/app/api/employees/[id]/route");
});

afterAll(() => testDb.dispose());

describe("GET /api/settings", () => {
  it("بی‌توکن 401 می‌دهد", async () => {
    expect((await settingsRoute.GET(req("/settings", "GET"))).status).toBe(401);
  });

  it("به اپراتور و بیننده هم مقدار فعلی را می‌دهد (برای پیش‌محاسبه‌ی مبلغ لازم است)", async () => {
    const asOperator = await signIn("09120000001");
    const asViewer = await signIn("09120000002");

    expect(await jsonOf<SettingsDto>(await settingsRoute.GET(req("/settings", "GET", undefined, asOperator)))).toEqual({
      tokenValueToman: TOKEN_VALUE_TOMAN,
    });
    expect((await settingsRoute.GET(req("/settings", "GET", undefined, asViewer))).status).toBe(200);
  });
});

describe("PATCH /api/settings", () => {
  it("اپراتور و بیننده 403 می‌گیرند و مقدار عوض نمی‌شود", async () => {
    const asOperator = await signIn("09120000001");
    const res = await settingsRoute.PATCH(req("/settings", "PATCH", { tokenValueToman: 55000 }, asOperator));
    expect(res.status).toBe(403);
    expect((await jsonOf<{ error: { code: string } }>(res)).error.code).toBe("forbidden");

    const asViewer = await signIn("09120000002");
    expect((await settingsRoute.PATCH(req("/settings", "PATCH", { tokenValueToman: 55000 }, asViewer))).status).toBe(403);

    const asAdmin = await signIn("admin");
    expect(await jsonOf<SettingsDto>(await settingsRoute.GET(req("/settings", "GET", undefined, asAdmin)))).toEqual({
      tokenValueToman: TOKEN_VALUE_TOMAN,
    });
  });

  it("مبلغ صفر، منفی، اعشاری یا فیلد ناشناخته 422 می‌گیرد", async () => {
    const asAdmin = await signIn("admin");
    for (const body of [{ tokenValueToman: 0 }, { tokenValueToman: -5 }, { tokenValueToman: 12.5 }, { tokenValueToman: 20000, extra: 1 }]) {
      const res = await settingsRoute.PATCH(req("/settings", "PATCH", body, asAdmin));
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
  });

  it("مدیر مبلغ مبنا را عوض می‌کند و مبلغ تراکنش‌های تازه از همان محاسبه می‌شود", async () => {
    const asAdmin = await signIn("admin");
    const before = await jsonOf<{ items: TransactionDto[] }>(
      await transactionsRoute.GET(req("/transactions", "GET", undefined, asAdmin)),
    );
    const preexisting = before.items[0];
    expect(preexisting.amountToman).toBe(preexisting.tokens * TOKEN_VALUE_TOMAN);

    const updated = await settingsRoute.PATCH(req("/settings", "PATCH", { tokenValueToman: 250000 }, asAdmin));
    expect(updated.status).toBe(200);
    expect(await jsonOf<SettingsDto>(updated)).toEqual({ tokenValueToman: 250000 });

    const employee = await addEmployee(asAdmin, "سمانه قاسمی", "9101");
    const grantRes = await grant(asAdmin, employee.id, 4);
    expect(grantRes.amountToman).toBe(4 * 250000);

    const spend = await transactionsRoute.POST(
      req("/transactions", "POST", { employeeId: employee.id, type: "spend", tokens: 2, description: "خرید" }, asAdmin),
    );
    expect((await jsonOf<{ amountToman: number }>(spend)).amountToman).toBe(2 * 250000);

    // مبلغ تراکنش‌های قبلی بازنویسی نمی‌شود: تاریخچه ارزش لحظه‌ی ثبت خود را نگه می‌دارد.
    const after = await jsonOf<{ items: TransactionDto[] }>(
      await transactionsRoute.GET(req("/transactions", "GET", undefined, asAdmin)),
    );
    expect(after.items.find((t) => t.id === preexisting.id)?.amountToman).toBe(preexisting.amountToman);
  });

  it("موجودی اولیه‌ی همکار و تسویه‌ی هنگام حذف هم با نرخ جاری نوشته می‌شود", async () => {
    const asAdmin = await signIn("admin");
    const res = await employeesRoute.POST(
      req("/employees", "POST", { fullName: "حمید نوروزی", personnelCode: "9102", status: "active", initialTokens: 3 }, asAdmin),
    );
    const employee = await jsonOf<EmployeeDto>(res);
    expect(employee.balance).toBe(3);

    const deleted = await employeesByIdRoute.DELETE(req(`/employees/${employee.id}`, "DELETE", undefined, asAdmin), {
      params: Promise.resolve({ id: String(employee.id) }),
    });
    expect(deleted.status).toBe(200);

    const history = await jsonOf<{ items: TransactionDto[] }>(
      await transactionsRoute.GET(req("/transactions", "GET", undefined, asAdmin)),
    );
    const clearing = history.items.find((t) => t.employeeId === employee.id && t.type === "spend");
    expect(clearing?.amountToman).toBe(3 * 250000);
  });
});
