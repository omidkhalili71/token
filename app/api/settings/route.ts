import { getDb } from "@/lib/db";
import { requireCapability } from "@/lib/server/auth";
import { route } from "@/lib/server/errors";
import { readJson } from "@/lib/server/http";
import { getSettings, updateSettings } from "@/lib/server/settings";
import { settingsUpdateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return route(async () => {
    const db = getDb();
    await requireCapability(req, db, "transaction:read");
    return Response.json(await getSettings(db));
  });
}

export async function PATCH(req: Request) {
  return route(async () => {
    const db = getDb();
    await requireCapability(req, db, "settings:write");
    const input = settingsUpdateSchema.parse(await readJson(req));
    return Response.json(await updateSettings(db, input));
  });
}
