import { getDb } from "@/lib/db";
import { requireCapability } from "@/lib/server/auth";
import { route } from "@/lib/server/errors";
import { clearTransactions } from "@/lib/server/reset";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return route(async () => {
    const db = getDb();
    await requireCapability(req, db, "data:reset");
    return Response.json({ ok: true, deleted: await clearTransactions(db) });
  });
}
