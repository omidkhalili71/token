import { getDb } from "@/lib/db";
import { employeeUpdateSchema } from "@/lib/validation";
import { requireCapability } from "@/lib/server/auth";
import { deleteEmployee, updateEmployee } from "@/lib/server/employees";
import { route } from "@/lib/server/errors";
import { parseId, readJson } from "@/lib/server/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Context) {
  return route(async () => {
    const db = getDb();
    await requireCapability(req, db, "employee:update");
    const { id } = await params;
    const input = employeeUpdateSchema.parse(await readJson(req));
    return Response.json(await updateEmployee(db, parseId(id), input));
  });
}

export async function DELETE(req: Request, { params }: Context) {
  return route(async () => {
    const db = getDb();
    await requireCapability(req, db, "employee:delete");
    const { id } = await params;
    await deleteEmployee(db, parseId(id));
    return Response.json({ ok: true });
  });
}
