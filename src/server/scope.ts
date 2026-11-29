import "server-only";
import { getSetting } from "@/lib/settings/store";

/**
 * When «менеджер видит только своих клиентов» is on, managers are limited to clients they own
 * (and deals they own); admins and observers see everything. Returns the owner id to filter by, or null.
 */
export async function ownerScope(me: { id: string; role: string }): Promise<string | null> {
  if (me.role !== "manager") return null;
  return (await getSetting("security")).value.ownClientsOnly ? me.id : null;
}
