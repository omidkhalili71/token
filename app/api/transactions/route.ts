import { getDb } from "@/lib/db";
import { transactionCreateSchema, transactionsQuerySchema } from "@/lib/validation";
import { requireCapability } from "@/lib/server/auth";
import { createTransaction, listTransactions } from "@/lib/server/transactions";
import { route } from "@/lib/server/errors";
import { parseQuery, readJson } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return route(async () => {
    const db = getDb();
    await requireCapability(req, db, "transaction:read");
    const { type, from, to, page } = parseQuery(req, transactionsQuerySchema);
    return Response.json(await listTransactions(db, { type, from, to, page }));
  });
}

export async function POST(req: Request) {
  return route(async () => {
    const db = getDb();
    await requireCapability(req, db, "transaction:write");
    const input = transactionCreateSchema.parse(await readJson(req));
    return Response.json(await createTransaction(db, input), { status: 201 });
  });
}
