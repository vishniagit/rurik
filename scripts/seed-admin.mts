// Usage: pnpm seed:admin --email a@b.c --name "Имя" [--password ...] [--password-file path]
// Creates the first administrator. Without --password a strong one is generated
// and written only to --password-file (default .data/admin-password.txt, mode 600).
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string", default: "Администратор" },
    password: { type: "string" },
    "password-file": { type: "string", default: ".data/admin-password.txt" },
  },
});
if (!values.email) throw new Error("--email is required");

const { auth } = await import("../src/lib/auth/index.ts");
const { db } = await import("../src/db/index.ts");
const { user } = await import("../src/db/schema/index.ts");
const { eq } = await import("drizzle-orm");

const existing = await db.select({ id: user.id, role: user.role }).from(user).where(eq(user.email, values.email.toLowerCase()));
if (existing.length) {
  console.log(`User ${values.email} already exists (role: ${existing[0].role}). Nothing to do.`);
  process.exit(0);
}

const password = values.password ?? randomBytes(12).toString("base64url");
await auth.api.createUser({
  body: { email: values.email, name: values.name!, password, role: "admin" },
});
if (!values.password) {
  const file = values["password-file"]!;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${values.email}\n${password}\n`, { mode: 0o600 });
  console.log(`Admin ${values.email} created. Password written to ${file}`);
} else {
  console.log(`Admin ${values.email} created.`);
}
process.exit(0);
