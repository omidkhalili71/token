import { eq } from "drizzle-orm";
import { TOKEN_VALUE_TOMAN } from "../config";
import type { Db } from "../db";
import { SETTINGS_ID } from "../db/seed";
import { settings } from "../db/schema";
import type { SettingsDto } from "../dto";
import { expectedAmountToman, type SettingsUpdateInput } from "../validation";

type SettingsReader = Pick<Db, "select">;

export async function readTokenValueToman(db: SettingsReader): Promise<number> {
  const row = await db
    .select({ tokenValueToman: settings.tokenValueToman })
    .from(settings)
    .where(eq(settings.id, SETTINGS_ID))
    .get();
  return row?.tokenValueToman ?? TOKEN_VALUE_TOMAN;
}

export async function amountTomanFor(db: SettingsReader, tokens: number): Promise<number> {
  return expectedAmountToman(tokens, await readTokenValueToman(db));
}

export async function getSettings(db: SettingsReader): Promise<SettingsDto> {
  return { tokenValueToman: await readTokenValueToman(db) };
}

export async function updateSettings(db: Db, input: SettingsUpdateInput, now = new Date()): Promise<SettingsDto> {
  await db
    .insert(settings)
    .values({ id: SETTINGS_ID, tokenValueToman: input.tokenValueToman, updatedAt: now })
    .onConflictDoUpdate({
      target: settings.id,
      set: { tokenValueToman: input.tokenValueToman, updatedAt: now },
    })
    .run();

  return { tokenValueToman: input.tokenValueToman };
}
