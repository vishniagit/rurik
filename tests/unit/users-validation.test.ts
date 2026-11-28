import { describe, expect, it } from "vitest";
import {
  canRemoveAdmin, changePasswordSchema, createUserSchema, generatePassword, toFieldErrors,
} from "@/lib/validation/users";

describe("createUserSchema", () => {
  it("normalizes email and accepts a valid user", () => {
    const r = createUserSchema.parse({ name: " Иван Петров ", email: " Ivan@Example.COM ", role: "manager", password: "0123456789" });
    expect(r.email).toBe("ivan@example.com");
    expect(r.name).toBe("Иван Петров");
  });
  it("rejects a short password, bad email and unknown role with Russian messages", () => {
    const r = createUserSchema.safeParse({ name: "И", email: "nope", role: "owner", password: "123" });
    expect(r.success).toBe(false);
    const errors = toFieldErrors(r.error!);
    expect(Object.keys(errors).sort()).toEqual(["email", "name", "password", "role"]);
    expect(errors.password).toMatch(/10 символов/);
  });
});

describe("changePasswordSchema", () => {
  it("requires matching confirmation", () => {
    const r = changePasswordSchema.safeParse({ currentPassword: "old-password", newPassword: "new-password-1", confirm: "other" });
    expect(r.success).toBe(false);
    expect(toFieldErrors(r.error!).confirm).toBe("Пароли не совпадают");
  });
  it("rejects reusing the current password", () => {
    const r = changePasswordSchema.safeParse({ currentPassword: "same-password", newPassword: "same-password", confirm: "same-password" });
    expect(toFieldErrors(r.error!).newPassword).toMatch(/совпадает/);
  });
});

describe("canRemoveAdmin (last-admin guard)", () => {
  it("blocks removing the only active admin", () => {
    expect(canRemoveAdmin(["a"], "a")).toBe(false);
  });
  it("allows it when another active admin exists", () => {
    expect(canRemoveAdmin(["a", "b"], "a")).toBe(true);
  });
  it("allows touching a non-admin", () => {
    expect(canRemoveAdmin(["a"], "m")).toBe(true);
  });
});

describe("generatePassword", () => {
  it("is long enough, unambiguous and random", () => {
    const a = generatePassword();
    expect(a).toHaveLength(14);
    expect(a).not.toMatch(/[0O1lI]/);
    expect(generatePassword()).not.toBe(a);
  });
});
