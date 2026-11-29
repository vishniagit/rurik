import "server-only";
import { getSetting } from "@/lib/settings/store";
import { activeUsers } from "@/server/crm";
import { consultationTypes } from "@/server/consulting/service";
import type { ConsultingOptions } from "./consultation-dialog";

export async function consultingOptions(meId: string): Promise<ConsultingOptions> {
  const [types, users, crm] = await Promise.all([consultationTypes(), activeUsers(), getSetting("crm")]);
  return { types: types.map((t) => ({ id: t.id, name: t.name, durationMin: t.durationMin, price: t.price })), users, meId, defaultFormat: crm.value.defaultFormat };
}
