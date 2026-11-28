import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";

export const ac = createAccessControl(defaultStatements);

export const roles = {
  admin: adminAc,
  manager: ac.newRole({ user: [], session: [] }),
} as const;

export type Role = keyof typeof roles;
export const ROLE_LABELS: Record<Role, string> = {
  admin: "Администратор",
  manager: "Менеджер",
};
export function isRole(value: unknown): value is Role {
  return typeof value === "string" && value in roles;
}
