import { getDb } from "@/lib/db";
import { profileUpdateSchema } from "@/lib/validation";
import { requireSession, updateProfile } from "@/lib/server/auth";
import { route } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return route(async () => Response.json((await requireSession(req, getDb())).user));
}

export async function PATCH(req: Request) {
  return route(async () => {
    const db = getDb();
    const session = await requireSession(req, db);
    const input = profileUpdateSchema.parse(await readJson(req));
    return Response.json(await updateProfile(db, session, input));
  });
}
