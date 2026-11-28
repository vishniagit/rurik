import { boolean, integer, jsonb, pgTable, text, timestamp, uuid, index } from "drizzle-orm/pg-core";
import { user } from "./auth";

/** Key/value app settings. `secret` holds AES-GCM-encrypted JSON (see src/lib/secrets.ts) and never leaves the server. */
export const appSetting = pgTable("app_setting", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull().default({}),
  secret: text("secret"),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const mailAccount = pgTable(
  "mail_account",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull().unique(),
    displayName: text("display_name"),
    provider: text("provider").notNull().default("custom"),
    username: text("username").notNull(),
    passwordEnc: text("password_enc").notNull(),
    imapHost: text("imap_host").notNull(),
    imapPort: integer("imap_port").notNull().default(993),
    imapSecure: boolean("imap_secure").notNull().default(true),
    smtpHost: text("smtp_host").notNull(),
    smtpPort: integer("smtp_port").notNull().default(465),
    smtpSecure: boolean("smtp_secure").notNull().default(true),
    /** null = shared mailbox of the team */
    ownerUserId: text("owner_user_id").references(() => user.id, { onDelete: "set null" }),
    isActive: boolean("is_active").notNull().default(true),
    /** First sync loads this many days back. */
    syncDays: integer("sync_days").notNull().default(30),
    saveAttachments: boolean("save_attachments").notNull().default(true),
    signature: text("signature"),
    lastCheckAt: timestamp("last_check_at", { withTimezone: true }),
    lastCheckOk: boolean("last_check_ok"),
    lastCheckMessage: text("last_check_message"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull().$onUpdate(() => new Date()),
  },
  (t) => [index("mail_account_owner_idx").on(t.ownerUserId)],
);
