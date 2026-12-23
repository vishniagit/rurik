import { describe, expect, it } from "vitest";
import { isRole, ROLE_LABELS, roles } from "@/lib/auth/permissions";
import { loginErrorMessage } from "@/lib/auth/messages";
import { findNavItem, NAV_MAIN } from "@/config/nav";

describe("roles", () => {
  it("knows exactly admin, manager and observer", () => {
    expect(Object.keys(roles).sort()).toEqual(["admin", "manager", "observer"]);
    expect(isRole("admin")).toBe(true);
    expect(isRole("owner")).toBe(false);
    expect(ROLE_LABELS.manager).toBe("Менеджер");
  });
  it("manager has no user-management rights, admin does", () => {
    expect(roles.manager.authorize({ user: ["create"] }).success).toBe(false);
    expect(roles.admin.authorize({ user: ["create", "set-role", "ban"] }).success).toBe(true);
  });
});

describe("loginErrorMessage", () => {
  it("maps auth errors to Russian", () => {
    expect(loginErrorMessage({ code: "INVALID_EMAIL_OR_PASSWORD" })).toBe("Неверный email или пароль.");
    expect(loginErrorMessage({ status: 429 })).toMatch(/Слишком много попыток/);
    expect(loginErrorMessage({ code: "X", message: "boom" })).toBe("Не удалось войти. Попробуйте ещё раз.");
  });
});

describe("navigation", () => {
  it("puts at most 4 sections in the phone bar", () => {
    expect(NAV_MAIN.filter((i) => i.mobile).length).toBeLessThanOrEqual(4);
  });
  it("matches nested paths to their section", () => {
    expect(findNavItem("/settings/users")?.title).toBe("Настройки");
    expect(findNavItem("/clients/123")?.title).toBe("Контрагенты");
    expect(findNavItem("/documents/register")?.title).toBe("Документы");
    expect(findNavItem("/nope")).toBeUndefined();
  });
});
