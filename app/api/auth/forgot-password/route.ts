import { getDb } from "@/lib/db";
import { forgotPasswordSchema } from "@/lib/validation";
import { resetPasswordToDefault } from "@/lib/server/auth";
import { route } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return route(async () => {
    const input = forgotPasswordSchema.parse(await readJson(req));
    return Response.json({ ok: true, password: await resetPasswordToDefault(getDb(), input) });
  });
}
