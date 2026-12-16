import { eq } from "drizzle-orm";
import { DEFAULT_PASSWORD } from "../config";
import type { Db } from "../db";
import { employees, users } from "../db/schema";
import type { SessionDto, UserDto, UserRole } from "../dto";
import { can, type Capability } from "../permissions";
import type { ChangePasswordInput, ForgotPasswordInput, LoginInput, ProfileUpdateInput } from "../validation";
import { AppError, uniqueViolationOn } from "./errors";
import { hashPassword, verifyPassword, verifyPasswordOrPad } from "./passwords";
import {
  issueSession,
  resolveAccessToken,
  resolveRefreshToken,
  revokeAllSessions,
  revokeOtherSessions,
  revokeSession,
  userAvatarSql,
  type AuthenticatedSession,
} from "./sessions";

export function bearerToken(req: Request): string | null {
  const [scheme, token] = (req.headers.get("authorization") ?? "").split(" ");
  return scheme?.toLowerCase() === "bearer" && token ? token : null;
}

export async function requireSession(req: Request, db: Db, now = new Date()): Promise<AuthenticatedSession> {
  const token = bearerToken(req);
  const session = token ? await resolveAccessToken(db, token, now) : null;
  if (!session) {
    throw new AppError("unauthorized", "برای این کار باید وارد حساب کاربری شوید.", 401);
  }
  return session;
}

export async function requireCapability(
  req: Request,
  db: Db,
  capability: Capability,
  now = new Date(),
): Promise<AuthenticatedSession> {
  const session = await requireSession(req, db, now);
  if (!can(session.user.role, capability)) {
    throw new AppError("forbidden", "نقش شما اجازه‌ی انجام این کار را ندارد.", 403);
  }
  return session;
}

export async function authenticate(db: Db, input: LoginInput, now = new Date()): Promise<SessionDto> {
  const row = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      mobile: users.mobile,
      role: users.role,
      avatarUrl: userAvatarSql,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .where(eq(users.mobile, input.identifier))
    .get();

  const passwordMatches = verifyPasswordOrPad(input.password, row?.passwordHash ?? null);
  if (!row || !passwordMatches) {
    throw new AppError("invalid_credentials", "شماره موبایل یا رمز عبور اشتباه است.", 401);
  }

  const user: UserDto = {
    id: row.id,
    fullName: row.fullName,
    mobile: row.mobile,
    role: row.role,
    avatarUrl: row.avatarUrl,
  };
  return { ...(await issueSession(db, user.id, now)), user };
}

export async function refreshSession(db: Db, refreshToken: string, now = new Date()): Promise<SessionDto> {
  const current = await resolveRefreshToken(db, refreshToken, now);
  if (!current) {
    throw new AppError("unauthorized", "نشست شما منقضی شده است؛ دوباره وارد شوید.", 401);
  }
  await revokeSession(db, current.sessionId, now);
  return { ...(await issueSession(db, current.user.id, now)), user: current.user };
}

export async function logout(db: Db, session: AuthenticatedSession, now = new Date()): Promise<void> {
  await revokeSession(db, session.sessionId, now);
}

export async function resetPasswordToDefault(
  db: Db,
  input: ForgotPasswordInput,
  now = new Date(),
): Promise<string> {
  const row = await db.select({ id: users.id }).from(users).where(eq(users.mobile, input.identifier)).get();

  if (!row) {
    throw new AppError("account_not_found", "حساب کاربری با این شماره موبایل پیدا نشد.", 404);
  }

  await db
    .update(users)
    .set({ passwordHash: hashPassword(DEFAULT_PASSWORD) })
    .where(eq(users.id, row.id))
    .run();
  await revokeAllSessions(db, row.id, now);
  return DEFAULT_PASSWORD;
}

export async function changePassword(
  db: Db,
  session: AuthenticatedSession,
  input: ChangePasswordInput,
  now = new Date(),
): Promise<void> {
  const row = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, session.user.id))
    .get();

  if (!row) {
    throw new AppError("unauthorized", "حساب کاربری شما پیدا نشد.", 401);
  }
  if (!verifyPassword(input.currentPassword, row.passwordHash)) {
    throw new AppError("invalid_credentials", "رمز عبور فعلی اشتباه است.", 403);
  }

  await db
    .update(users)
    .set({ passwordHash: hashPassword(input.newPassword) })
    .where(eq(users.id, session.user.id))
    .run();

  await revokeOtherSessions(db, session.user.id, session.sessionId, now);
}

export async function updateProfile(
  db: Db,
  session: AuthenticatedSession,
  input: ProfileUpdateInput,
  now = new Date(),
): Promise<UserDto> {
  const current = await db
    .select({ id: users.id, mobile: users.mobile })
    .from(users)
    .where(eq(users.id, session.user.id))
    .get();

  if (!current) {
    throw new AppError("unauthorized", "حساب کاربری شما پیدا نشد.", 401);
  }

  const mobile = input.mobile ?? current.mobile;

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ fullName: input.fullName, mobile, avatarUrl: input.avatarUrl ?? null })
        .where(eq(users.id, current.id))
        .run();

      const linked = await tx
        .select({ employeeId: users.employeeId })
        .from(users)
        .where(eq(users.id, current.id))
        .get();

      if (linked?.employeeId) {
        await tx
          .update(employees)
          .set({ fullName: input.fullName })
          .where(eq(employees.id, linked.employeeId))
          .run();
      }
    });
  } catch (error) {
    if (uniqueViolationOn(error, "users.mobile")) {
      throw new AppError("duplicate_mobile", "این شماره موبایل قبلاً ثبت شده است.", 409);
    }
    throw error;
  }

  // شماره موبایل همان شناسه‌ی ورود است، پس نشست‌های دیگر باطل می‌شوند و فقط همین مرورگر می‌ماند.
  if (current.mobile !== mobile) {
    await revokeOtherSessions(db, current.id, session.sessionId, now);
  }

  const saved = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      mobile: users.mobile,
      role: users.role,
      avatarUrl: userAvatarSql,
    })
    .from(users)
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .where(eq(users.id, current.id))
    .get();

  if (!saved) {
    throw new AppError("unauthorized", "حساب کاربری شما پیدا نشد.", 401);
  }
  return saved;
}

export async function createUserAccount(
  db: Pick<Db, "insert">,
  input: {
    fullName: string;
    mobile: string;
    role: UserRole;
    employeeId?: number | null;
    password?: string;
    now?: Date;
  },
): Promise<void> {
  await db
    .insert(users)
    .values({
      fullName: input.fullName,
      mobile: input.mobile,
      passwordHash: hashPassword(input.password ?? DEFAULT_PASSWORD),
      role: input.role,
      employeeId: input.employeeId ?? null,
      createdAt: input.now ?? new Date(),
    })
    .run();
}
