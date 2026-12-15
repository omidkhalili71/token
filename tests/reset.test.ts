import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_PASSWORD } from "@/lib/config";
import type { EmployeeDto, SessionDto, StatsDto } from "@/lib/dto";
import { createTestDb, seedSampleData, type TestDb } from "./fixtures";

let testDb: TestDb;

async function jsonOf<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

async function callRoutes(method: string, pathname: string, init: RequestInit = {}): Promise<Response> {
  const req = new Request(`http://localhost/api${pathname}`, {
    method,
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });

  if (pathname.startsWith("/admin/reset")) {
    const route = await import("@/app/api/admin/reset/route");
    return route.POST(req);
  }

  if (pathname.startsWith("/employees")) {
    const route = await import("@/app/api/employees/route");
    return method === "GET" ? route.GET(req) : route.POST(req);
  }

  if (pathname.startsWith("/transactions")) {
    const route = await import("@/app/api/transactions/route");
    return route.GET(req);
  }

  if (pathname.startsWith("/stats")) {
    const route = await import("@/app/api/stats/route");
    return route.GET(req);
  }

  const route = await import("@/app/api/auth/login/route");
  return route.POST(req);
}

async function signIn(identifier: string): Promise<SessionDto> {
  const res = await callRoutes("POST", "/auth/login", {
    body: JSON.stringify({ identifier, password: DEFAULT_PASSWORD }),
  });
  expect(res.status).toBe(200);
  return jsonOf<SessionDto>(res);
}

type Call = (method: string, pathname: string, body?: unknown) => Promise<Response>;

function authorized(accessToken: string): Call {
  return async (method, pathname, body) =>
    callRoutes(method, pathname, {
      headers: { authorization: `Bearer ${accessToken}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
}

beforeAll(async () => {
  testDb = await createTestDb({ asAppDb: true });
  await seedSampleData(testDb.db);
});

afterAll(() => testDb.dispose());

describe("پاک کردن تراکنش‌ها", () => {
  it("درخواست بی‌توکن 401 می‌گیرد", async () => {
    expect((await callRoutes("POST", "/admin/reset")).status).toBe(401);
  });

  it("اپراتور و بیننده 403 می‌گیرند و داده دست‌نخورده می‌ماند", async () => {
    const asOperator = authorized((await signIn("09120000001")).accessToken);
    const asViewer = authorized((await signIn("09120000002")).accessToken);

    const forbidden = await asOperator("POST", "/admin/reset");
    expect(forbidden.status).toBe(403);
    expect((await jsonOf<{ error: { code: string } }>(forbidden)).error.code).toBe("forbidden");
    expect((await asViewer("POST", "/admin/reset")).status).toBe(403);

    const list = await jsonOf<{ items: EmployeeDto[] }>(await asOperator("GET", "/employees"));
    expect(list.items.length).toBe(5);
  });

  it("فقط تاریخچه می‌رود؛ همکاران و موجودی‌ها باقی می‌مانند", async () => {
    const operatorToken = (await signIn("09120000001")).accessToken;
    const asAdmin = authorized((await signIn("admin")).accessToken);

    const before = await jsonOf<{ items: EmployeeDto[] }>(await asAdmin("GET", "/employees"));
    const totalBefore = (await jsonOf<{ total: number }>(await asAdmin("GET", "/transactions"))).total;
    expect(totalBefore).toBeGreaterThan(0);
    expect(before.items.some((e) => e.balance !== 0)).toBe(true);

    const res = await asAdmin("POST", "/admin/reset");
    expect(res.status).toBe(200);
    expect(await jsonOf<{ ok: boolean; deleted: number }>(res)).toEqual({ ok: true, deleted: totalBefore });

    const after = await jsonOf<{ items: EmployeeDto[] }>(await asAdmin("GET", "/employees"));
    expect(after.items.length).toBe(5);
    expect(after.items.map((e) => e.balance)).toEqual(after.items.map(() => 0));
    expect((await jsonOf<{ total: number }>(await asAdmin("GET", "/transactions"))).total).toBe(0);
    expect(await jsonOf<StatsDto>(await asAdmin("GET", "/stats"))).toEqual({
      activeEmployees: after.items.filter((e) => e.status === "active").length,
      grantedTokens: 0,
      spentTokens: 0,
      totalTokens: 0,
    });

    // نشست‌ها و حساب‌ها پاک نمی‌شوند: توکن قبلی اپراتور همچنان معتبر است.
    expect((await authorized(operatorToken)("GET", "/employees")).status).toBe(200);
    expect((await callRoutes("POST", "/auth/login", {
      body: JSON.stringify({ identifier: "09120000001", password: DEFAULT_PASSWORD }),
    })).status).toBe(200);
    expect((await asAdmin("GET", "/employees")).status).toBe(200);
  });

  it("اجرای دوباره بی‌effect است و همکاران را حذف نمی‌کند", async () => {
    const asAdmin = authorized((await signIn("admin")).accessToken);
    const keeper = await jsonOf<EmployeeDto>(
      await asAdmin("POST", "/employees", {
        fullName: "مدیر دوم",
        personnelCode: "8001",
        mobile: "09128880001",
        role: "admin",
        status: "active",
        initialTokens: 7,
      }),
    );

    const second = await jsonOf<{ deleted: number }>(await asAdmin("POST", "/admin/reset"));
    expect(second.deleted).toBe(1);

    const list = await jsonOf<{ items: EmployeeDto[] }>(await asAdmin("GET", "/employees"));
    expect(list.items.length).toBe(6);
    expect(list.items.find((e) => e.id === keeper.id)?.balance).toBe(0);

    const asKeeper = authorized((await signIn("09128880001")).accessToken);
    expect((await asKeeper("GET", "/employees")).status).toBe(200);
    expect((await asAdmin("GET", "/employees")).status).toBe(200);
  });
});