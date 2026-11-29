"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { client, deal } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { clientInScope, dealInScope } from "@/server/scope";
import { activeFields } from "./custom-fields";

/** Field definitions plus the current values of one card, for the edit forms. */
export async function customFormData(entity: "client" | "deal", id: string | null) {
  const me = await requireUser();
  const e = z.enum(["client", "deal"]).parse(entity);
  const fields = (await activeFields(e)).map((f) => ({ id: f.id, label: f.label, type: f.type, options: f.options, required: f.required }));
  let values: Record<string, string> = {};
  if (id && z.uuid().safeParse(id).success) {
    if (e === "client" && (await clientInScope(me, id))) values = (await db.select({ v: client.custom }).from(client).where(eq(client.id, id)))[0]?.v ?? {};
    if (e === "deal" && (await dealInScope(me, id))) values = (await db.select({ v: deal.custom }).from(deal).where(eq(deal.id, id)))[0]?.v ?? {};
  }
  return { fields, values };
}
