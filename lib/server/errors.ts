import { ZodError } from "zod";

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly status: number = 400,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export type ErrorCode =
  | "invalid_input"
  | "unauthorized"
  | "forbidden"
  | "invalid_credentials"
  | "account_not_found"
  | "employee_not_found"
  | "duplicate_personnel_code"
  | "duplicate_mobile"
  | "insufficient_balance"
  | "employee_inactive"
  | "employee_deleted"
  | "internal_error";

export function errorBody(code: ErrorCode, message: string) {
  return { error: { code, message } };
}

/**
 * drizzle خطای libsql را داخل `cause` می‌گذارد و آنجا `code` فقط `SQLITE_CONSTRAINT` است؛
 * نام ستونِ نقض‌شده فقط در متن `cause` می‌آید، پس زنجیره‌ی خطا تا دو سطح بالا خوانده می‌شود.
 */
function errorChain(error: unknown): string {
  const parts: string[] = [];
  let current = error as { code?: unknown; message?: unknown; cause?: unknown } | undefined;
  for (let depth = 0; current && depth < 3; depth++) {
    parts.push(String(current.code ?? ""), String(current.message ?? ""));
    current = current.cause as typeof current;
  }
  return parts.join(" ");
}

export function isUniqueConstraint(error: unknown): boolean {
  const chain = errorChain(error);
  return chain.includes("SQLITE_CONSTRAINT_UNIQUE") || /UNIQUE constraint failed/i.test(chain);
}

export function uniqueViolationOn(error: unknown, column: string): boolean {
  return isUniqueConstraint(error) && errorChain(error).includes(column);
}

export function toErrorResponse(error: unknown): Response {
  if (error instanceof AppError) {
    return Response.json(errorBody(error.code, error.message), { status: error.status });
  }
  if (error instanceof ZodError) {
    const first = error.issues[0];
    const message = first?.message ?? "ورودی نامعتبر است.";
    return Response.json(errorBody("invalid_input", message), { status: 422 });
  }
  console.error("[api] خطای غیرمنتظره:", error);
  return Response.json(errorBody("internal_error", "خطای غیرمنتظره‌ای رخ داد. دوباره تلاش کنید."), { status: 500 });
}

export async function route(handler: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    return toErrorResponse(error);
  }
}
