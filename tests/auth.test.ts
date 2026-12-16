import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { DEFAULT_PASSWORD } from "@/lib/config";
import type { Db } from "@/lib/db";
import { employees, users } from "@/lib/db/schema";
import { ensureDefaultAdmin } from "@/lib/db/seed";
import { createTestDb, seedSampleData, type TestDb } from "./fixtures";
import type { SessionDto, UserDto } from "@/lib/dto";

let testDb: TestDb;
let loginRoute: typeof import("@/app/api/auth/login/route");
let refreshRoute: typeof import("@/app/api/auth/refresh/route");
let logoutRoute: typeof import("@/app/api/auth/logout/route");
let meRoute: typeof import("@/app/api/auth/me/route");
let passwordRoute: typeof import("@/app/api/auth/password/route");
let forgotPasswordRoute: typeof import("@/app/api/auth/forgot-password/route");
let statsRoute: typeof import("@/app/api/stats/route");
let employeesRoute: typeof import("@/app/api/employees/route");

const url = (search: string) => `http://localhost/api${search}`;

async function jsonOf<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

function post(pathname: string, body: unknown, accessToken?: string) {
  return new Request(url(pathname), {
    method: "POST",
    headers: accessToken ? { authorization: `Bearer ${accessToken}` } : undefined,
    body: JSON.stringify(body),
  });
}

function withToken(accessToken: string, method = "GET") {
  return (pathname: string) => new Request(url(pathname), { method, headers: { authorization: `Bearer ${accessToken}` } });
}

function changePasswordRequest(accessToken: string, body: unknown) {
  return new Request(url("/auth/password"), {
    method: "PATCH",
    headers: { authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(body),
  });
}

async function signInAsAdmin(): Promise<SessionDto> {
  const res = await loginRoute.POST(post("/auth/login", { identifier: "admin", password: DEFAULT_PASSWORD }));
  expect(res.status).toBe(200);
  return jsonOf<SessionDto>(res);
}

let spareToken: string | null = null;

async function createSpareAccount(mobile = "09123334455", fullName = "رضا کریمی", personnelCode = "1010"): Promise<string> {
  spareToken ??= (await signInAsAdmin()).accessToken;
  const res = await employeesRoute.POST(
    new Request(url("/employees"), {
      method: "POST",
      headers: { authorization: `Bearer ${spareToken}`, "content-type": "application/json" },
      body: JSON.stringify({ fullName, personnelCode, mobile, status: "active" }),
    }),
  );
  expect(res.status).toBe(201);
  return mobile;
}

beforeAll(async () => {
  testDb = await createTestDb({ asAppDb: true });
  await seedSampleData(testDb.db);

  loginRoute = await import("@/app/api/auth/login/route");
  refreshRoute = await import("@/app/api/auth/refresh/route");
  logoutRoute = await import("@/app/api/auth/logout/route");
  meRoute = await import("@/app/api/auth/me/route");
  passwordRoute = await import("@/app/api/auth/password/route");
  forgotPasswordRoute = await import("@/app/api/auth/forgot-password/route");
  statsRoute = await import("@/app/api/stats/route");
  employeesRoute = await import("@/app/api/employees/route");
});

afterAll(() => testDb.dispose());

describe("POST /api/auth/login", () => {
  it("با نام کاربری مدیر و رمز پیش‌فرض نشست می‌دهد", async () => {
    const session = await signInAsAdmin();
    expect(session.user.fullName).toBe("مدیر سیستم");
    expect(session.accessToken).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(session.refreshToken).not.toBe(session.accessToken);
  });

  it("رمز غلط 401 با پیام فارسی می‌دهد", async () => {
    const res = await loginRoute.POST(post("/auth/login", { identifier: "admin", password: "111111" }));
    expect(res.status).toBe(401);
    expect((await jsonOf<{ error: { code: string; message: string } }>(res)).error.code).toBe("invalid_credentials");
  });

  it("نام کاربری ناشناس همان خطای رمز غلط را می‌دهد", async () => {
    const res = await loginRoute.POST(post("/auth/login", { identifier: "09120000000", password: DEFAULT_PASSWORD }));
    expect(res.status).toBe(401);
    expect((await jsonOf<{ error: { code: string } }>(res)).error.code).toBe("invalid_credentials");
  });
});

describe("حریم خصوصی مسیرها", () => {
  it("بدون توکن 401 می‌دهد", async () => {
    const res = await employeesRoute.GET(new Request(url("/employees")));
    expect(res.status).toBe(401);
    expect((await jsonOf<{ error: { code: string } }>(res)).error.code).toBe("unauthorized");

    expect((await statsRoute.GET(new Request(url("/stats")))).status).toBe(401);
  });

  it("توکن بی‌اعتبار 401 می‌دهد", async () => {
    const res = await employeesRoute.GET(withToken("this-is-not-a-token")("/employees"));
    expect(res.status).toBe(401);
  });

  it("با توکن معتبر داده می‌دهد", async () => {
    const { accessToken } = await signInAsAdmin();
    const res = await employeesRoute.GET(withToken(accessToken)("/employees"));
    expect(res.status).toBe(200);
    expect((await jsonOf<{ items: unknown[] }>(res)).items.length).toBeGreaterThan(0);
  });
});

describe("GET /api/auth/me", () => {
  it("کاربر جاری را برمی‌گرداند", async () => {
    const { accessToken } = await signInAsAdmin();
    const user = await jsonOf<UserDto>(await meRoute.GET(withToken(accessToken)("/auth/me")));
    expect(user.fullName).toBe("مدیر سیستم");
  });
});

describe("PATCH /api/auth/me", () => {
  function profileRequest(accessToken: string, body: unknown) {
    return new Request(url("/auth/me"), {
      method: "PATCH",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async function signIn(identifier: string): Promise<SessionDto> {
    return jsonOf<SessionDto>(await loginRoute.POST(post("/auth/login", { identifier, password: DEFAULT_PASSWORD })));
  }

  async function employeeNameByCode(code: string): Promise<string | undefined> {
    const row = await testDb.db
      .select({ fullName: employees.fullName })
      .from(employees)
      .where(eq(employees.personnelCode, code))
      .get();
    return row?.fullName;
  }

  it("نام و عکس خودش را عوض می‌کند و نام رکورد همکار هم می‌آید", async () => {
    const mobile = await createSpareAccount("09126667788", "سمیرا یوسفی", "1013");
    const { accessToken } = await signIn(mobile);

    const saved = await jsonOf<UserDto>(
      await meRoute.PATCH(profileRequest(accessToken, { fullName: "سمیرا یوسفی‌پور", mobile, avatarUrl: "https://cdn.test/x.png" })),
    );
    expect(saved.fullName).toBe("سمیرا یوسفی‌پور");
    expect(saved.avatarUrl).toBe("https://cdn.test/x.png");
    expect(saved.role).toBe("viewer");
    expect((await jsonOf<UserDto>(await meRoute.GET(withToken(accessToken)("/auth/me")))).avatarUrl).toBe("https://cdn.test/x.png");
    expect(await employeeNameByCode("1013")).toBe("سمیرا یوسفی‌پور");

    const cleared = await jsonOf<UserDto>(await meRoute.PATCH(profileRequest(accessToken, { fullName: saved.fullName, mobile })));
    expect(cleared.avatarUrl).toBeNull();
    expect(await employeeNameByCode("1013")).toBe("سمیرا یوسفی‌پور");
  });

  it("عکس رکورد همکار، پیش‌فرض پروفایل کاربر است", async () => {
    const adminToken = (await signInAsAdmin()).accessToken;
    const mobile = "09121113355";
    const res = await employeesRoute.POST(
      new Request(url("/employees"), {
        method: "POST",
        headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" },
        body: JSON.stringify({
          fullName: "الهام شرعی",
          personnelCode: "1017",
          mobile,
          status: "active",
          avatarUrl: "https://cdn.test/team.png",
        }),
      }),
    );
    expect(res.status).toBe(201);
    expect((await signIn(mobile)).user.avatarUrl).toBe("https://cdn.test/team.png");
  });

  it("بدون توکن 401 و موبایل نامعتبر 422 می‌دهد و نام را خراب نمی‌کند", async () => {
    expect((await meRoute.PATCH(new Request(url("/auth/me"), { method: "PATCH", body: "{}" }))).status).toBe(401);

    const { accessToken } = await signInAsAdmin();
    expect((await meRoute.PATCH(profileRequest(accessToken, { fullName: " ", mobile: "12345" }))).status).toBe(422);
    expect((await jsonOf<UserDto>(await meRoute.GET(withToken(accessToken)("/auth/me")))).fullName).toBe("مدیر سیستم");
  });

  it("شناسه‌ی غیرموبایلی (حساب مدیر) با خالی‌گذاشتن فیلد شماره دست نمی‌خورد", async () => {
    const { accessToken } = await signInAsAdmin();
    const saved = await jsonOf<UserDto>(
      await meRoute.PATCH(
        profileRequest(accessToken, { fullName: "مدیر سیستم", mobile: "", avatarUrl: "https://cdn.test/admin.png" }),
      ),
    );
    expect(saved.mobile).toBe("admin");
    expect(saved.avatarUrl).toBe("https://cdn.test/admin.png");
    expect((await jsonOf<UserDto>(await meRoute.GET(withToken(accessToken)("/auth/me")))).mobile).toBe("admin");
    expect((await loginRoute.POST(post("/auth/login", { identifier: "admin", password: DEFAULT_PASSWORD }))).status).toBe(200);
  });

  it("شماره‌ی تکراری 409 می‌دهد و شماره‌ی قبلی می‌ماند", async () => {
    const mine = await createSpareAccount("09127778899", "پیمان نادری", "1014");
    const taken = await createSpareAccount("09128889900", "شهاب رستمی", "1015");
    const { accessToken } = await signIn(mine);

    const res = await meRoute.PATCH(profileRequest(accessToken, { fullName: "پیمان نادری", mobile: taken }));
    expect(res.status).toBe(409);
    expect((await jsonOf<{ error: { code: string } }>(res)).error.code).toBe("duplicate_mobile");
    expect((await jsonOf<UserDto>(await meRoute.GET(withToken(accessToken)("/auth/me")))).mobile).toBe(mine);
  });

  it("با تغییر موبایل، نشست‌های دیگر باطل و همین نشست سالم می‌ماند", async () => {
    const mobile = await createSpareAccount("09129990011", "مهسا بهرامی", "1016");
    const current = await signIn(mobile);
    const other = await signIn(mobile);
    const next = "09129990022";

    expect((await meRoute.PATCH(profileRequest(current.accessToken, { fullName: "مهسا بهرامی", mobile: next }))).status).toBe(200);
    expect((await employeesRoute.GET(withToken(other.accessToken)("/employees"))).status).toBe(401);
    expect((await meRoute.GET(withToken(current.accessToken)("/auth/me"))).status).toBe(200);
    expect((await loginRoute.POST(post("/auth/login", { identifier: mobile, password: DEFAULT_PASSWORD }))).status).toBe(401);
    expect((await signIn(next)).user.mobile).toBe(next);
  });
});

describe("چرخه‌ی نشست", () => {
  it("تازه‌سازی، جفت توکن قبلی را باطل می‌کند", async () => {
    const first = await signInAsAdmin();
    const rotated = await jsonOf<SessionDto>(
      await refreshRoute.POST(post("/auth/refresh", { refreshToken: first.refreshToken })),
    );

    expect(rotated.accessToken).not.toBe(first.accessToken);
    expect((await meRoute.GET(withToken(rotated.accessToken)("/auth/me"))).status).toBe(200);
    expect((await refreshRoute.POST(post("/auth/refresh", { refreshToken: first.refreshToken }))).status).toBe(401);
  });

  it("خروج، توکن دسترسی را باطل می‌کند و بی‌effect نیست", async () => {
    const { accessToken, refreshToken } = await signInAsAdmin();
    expect((await logoutRoute.POST(post("/auth/logout", {}, accessToken))).status).toBe(200);
    expect((await employeesRoute.GET(withToken(accessToken)("/employees"))).status).toBe(401);
    expect((await refreshRoute.POST(post("/auth/refresh", { refreshToken }))).status).toBe(401);
  });

  it("خروج بدون توکن هم 200 می‌دهد", async () => {
    expect((await logoutRoute.POST(new Request(url("/auth/logout"), { method: "POST" }))).status).toBe(200);
  });
});

describe("PATCH /api/auth/password", () => {
  it("رمز فعلی اشتباه 403 می‌دهد", async () => {
    const { accessToken } = await signInAsAdmin();
    const res = await passwordRoute.PATCH(
      new Request(url("/auth/password"), {
        method: "PATCH",
        headers: { authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ currentPassword: "wrong", newPassword: "new-password-7", confirmPassword: "new-password-7" }),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("رمز جدید کوتاه‌تر از ۷ کاراکتر 422 می‌دهد", async () => {
    const { accessToken } = await signInAsAdmin();
    const res = await passwordRoute.PATCH(
      new Request(url("/auth/password"), {
        method: "PATCH",
        headers: { authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ currentPassword: DEFAULT_PASSWORD, newPassword: "123456", confirmPassword: "123456" }),
      }),
    );
    expect(res.status).toBe(422);
    expect((await jsonOf<{ error: { message: string } }>(res)).error.message).toContain("بیشتر از");
  });

  it("پس از تغییر رمز، نشست‌های دیگر باطل می‌شوند و رمز جدید کار می‌کند", async () => {
    const account = await createSpareAccount();
    const current = await jsonOf<SessionDto>(
      await loginRoute.POST(post("/auth/login", { identifier: account, password: DEFAULT_PASSWORD })),
    );
    const other = await jsonOf<SessionDto>(
      await loginRoute.POST(post("/auth/login", { identifier: account, password: DEFAULT_PASSWORD })),
    );
    const next = "new-secret-77";

    const res = await passwordRoute.PATCH(
      changePasswordRequest(current.accessToken, {
        currentPassword: DEFAULT_PASSWORD,
        newPassword: next,
        confirmPassword: next,
      }),
    );
    expect(res.status).toBe(200);

    expect((await employeesRoute.GET(withToken(other.accessToken)("/employees"))).status).toBe(401);
    expect((await loginRoute.POST(post("/auth/login", { identifier: account, password: DEFAULT_PASSWORD }))).status).toBe(401);
    expect((await loginRoute.POST(post("/auth/login", { identifier: account, password: next }))).status).toBe(200);
  });
});

describe("POST /api/auth/forgot-password", () => {
  it("رمز را به پیش‌فرض بازمی‌گرداند و نشست‌های جاری را باطل می‌کند", async () => {
    const account = await createSpareAccount("09124445566", "امیر صدر", "1011");
    const session = await jsonOf<SessionDto>(
      await loginRoute.POST(post("/auth/login", { identifier: account, password: DEFAULT_PASSWORD })),
    );
    const changed = "changed-secret-88";
    expect(
      (
        await passwordRoute.PATCH(
          changePasswordRequest(session.accessToken, {
            currentPassword: DEFAULT_PASSWORD,
            newPassword: changed,
            confirmPassword: changed,
          }),
        )
      ).status,
    ).toBe(200);

    const res = await forgotPasswordRoute.POST(post("/auth/forgot-password", { identifier: account }));
    expect(res.status).toBe(200);
    expect((await jsonOf<{ password: string }>(res)).password).toBe(DEFAULT_PASSWORD);

    expect((await employeesRoute.GET(withToken(session.accessToken)("/employees"))).status).toBe(401);
    expect((await loginRoute.POST(post("/auth/login", { identifier: account, password: changed }))).status).toBe(401);
    expect((await loginRoute.POST(post("/auth/login", { identifier: account, password: DEFAULT_PASSWORD }))).status).toBe(200);
  });

  it("شماره‌ی ناشناس 404 account_not_found می‌دهد", async () => {
    const res = await forgotPasswordRoute.POST(post("/auth/forgot-password", { identifier: "09129998877" }));
    expect(res.status).toBe(404);
    expect((await jsonOf<{ error: { code: string } }>(res)).error.code).toBe("account_not_found");
  });

  it("بی‌شماره 422 می‌دهد و چیزی را بازنشانی نمی‌کند", async () => {
    const res = await forgotPasswordRoute.POST(post("/auth/forgot-password", { identifier: "  " }));
    expect(res.status).toBe(422);

    expect((await loginRoute.POST(post("/auth/login", { identifier: "admin", password: DEFAULT_PASSWORD }))).status).toBe(200);
  });

  it("بدون توکن هم کار می‌کند (صفحه‌ی ورود عمومی است)", async () => {
    const account = await createSpareAccount("09125556677", "نگار احمدی", "1012");
    expect((await forgotPasswordRoute.POST(post("/auth/forgot-password", { identifier: account }))).status).toBe(200);
  });
});

describe("حساب همکار تازه", () => {
  it("با موبایل ساخته می‌شود و با رمز پیش‌فرض وارد می‌شود", async () => {
    const mobile = await createSpareAccount("09121112233", "زهرا رضایی", "1009");
    const res = await loginRoute.POST(post("/auth/login", { identifier: "0912 111 2233", password: DEFAULT_PASSWORD }));
    expect(res.status).toBe(200);
    const session = await jsonOf<SessionDto>(res);
    expect(session.user.fullName).toBe("زهرا رضایی");
    expect((await meRoute.GET(withToken(session.accessToken)("/auth/me"))).status).toBe(200);
    expect(mobile).toBe("09121112233");
  });
});

describe("حساب پیش‌فرض مدیر", () => {
  it("اجرای دوباره‌ی seed مدیر دومی نمی‌سازد", async () => {
    const { db, dispose } = await createTestDb();
    const before = await countUsers(db);
    await ensureDefaultAdmin(db);
    await ensureDefaultAdmin(db);
    expect(await countUsers(db)).toBe(before);
    dispose();
  });
});

async function countUsers(db: Db): Promise<number> {
  return Number((await db.select({ n: sql<number>`count(*)` }).from(users).get())?.n ?? 0);
}
