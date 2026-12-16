import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { ACCESS_TOKEN_TTL_MS, REFRESH_TOKEN_TTL_MS } from "../config";
import type { Db } from "../db";
import { employees, sessions, users } from "../db/schema";
import type { UserDto } from "../dto";

export type IssuedTokens = {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: string;
};

export type AuthenticatedSession = {
  user: UserDto;
  sessionId: number;
};

function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function issueSession(db: Db, userId: number, now = new Date()): Promise<IssuedTokens> {
  const accessToken = randomToken();
  const refreshToken = randomToken();
  const accessExpiresAt = new Date(now.getTime() + ACCESS_TOKEN_TTL_MS);

  await db
    .insert(sessions)
    .values({
      userId,
      accessTokenHash: tokenHash(accessToken),
      refreshTokenHash: tokenHash(refreshToken),
      accessExpiresAt,
      refreshExpiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
      createdAt: now,
    })
    .run();

  return { accessToken, refreshToken, accessExpiresAt: accessExpiresAt.toISOString() };
}

type SessionRow = {
  sessionId: number;
  userId: number;
  fullName: string;
  mobile: string;
  role: UserDto["role"];
  avatarUrl: string | null;
};

/** عکس پروفایل کاربر؛ اگر خودش عکسی ست نکرده باشد، عکس رکورد همکارش استفاده می‌شود. */
export const userAvatarSql = sql<string | null>`coalesce(${users.avatarUrl}, ${employees.avatarUrl})`;

const sessionColumns = {
  sessionId: sessions.id,
  userId: users.id,
  fullName: users.fullName,
  mobile: users.mobile,
  role: users.role,
  avatarUrl: userAvatarSql,
} as const;

function toAuthenticatedSession(row: SessionRow): AuthenticatedSession {
  return {
    sessionId: row.sessionId,
    user: {
      id: row.userId,
      fullName: row.fullName,
      mobile: row.mobile,
      role: row.role,
      avatarUrl: row.avatarUrl,
    },
  };
}

export async function resolveAccessToken(db: Db, token: string, now = new Date()): Promise<AuthenticatedSession | null> {
  const row = await db
    .select(sessionColumns)
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .where(
      and(
        eq(sessions.accessTokenHash, tokenHash(token)),
        isNull(sessions.revokedAt),
        gt(sessions.accessExpiresAt, now),
      ),
    )
    .get();

  return row ? toAuthenticatedSession(row) : null;
}

export async function resolveRefreshToken(db: Db, token: string, now = new Date()): Promise<AuthenticatedSession | null> {
  const row = await db
    .select(sessionColumns)
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .where(
      and(
        eq(sessions.refreshTokenHash, tokenHash(token)),
        isNull(sessions.revokedAt),
        gt(sessions.refreshExpiresAt, now),
      ),
    )
    .get();

  return row ? toAuthenticatedSession(row) : null;
}

export async function revokeSession(db: Db, sessionId: number, now = new Date()): Promise<void> {
  await db.update(sessions).set({ revokedAt: now }).where(eq(sessions.id, sessionId)).run();
}

export async function revokeAllSessions(db: Db, userId: number, now = new Date()): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .run();
}

export async function revokeOtherSessions(db: Db, userId: number, keepSessionId: number, now = new Date()): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt), ne(sessions.id, keepSessionId)))
    .run();
}
