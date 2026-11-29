import { boolean, date, index, integer, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { billingDoc } from "./billing";
import { client, deal } from "./crm";
import { calendarEvent } from "./inbox";

const ts = (name: string) => timestamp(name, { withTimezone: true });
const who = {
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at").defaultNow().notNull(),
  updatedAt: ts("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
};

/** Kinds of consultation the firm sells: duration and price fill in when one is booked. */
export const consultationType = pgTable("consultation_type", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  durationMin: integer("duration_min").notNull().default(60),
  price: numeric("price", { precision: 14, scale: 2 }).notNull().default("0"),
  vatRate: integer("vat_rate"),
  position: integer("position").notNull().default(0),
  active: boolean("active").notNull().default(true),
  ...who,
});

/** A prepaid block of hours («абонемент») a client spends on consultations. */
export const servicePackage = pgTable(
  "service_package",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    minutesTotal: integer("minutes_total").notNull(),
    price: numeric("price", { precision: 14, scale: 2 }).notNull().default("0"),
    startedOn: date("started_on").notNull(),
    validUntil: date("valid_until"),
    status: text("status").$type<"active" | "used" | "expired" | "cancelled">().notNull().default("active"),
    billingDocId: uuid("billing_doc_id").references(() => billingDoc.id, { onDelete: "set null" }),
    note: text("note"),
    lowNotifiedAt: ts("low_notified_at"),
    ...who,
  },
  (t) => [index("service_package_client_idx").on(t.clientId, t.status)],
);

export type ConsultationStatus = "planned" | "done" | "cancelled" | "no_show";
export type ConsultationFormat = "online" | "office" | "phone" | "visit";

export const consultation = pgTable(
  "consultation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id").references(() => deal.id, { onDelete: "set null" }),
    typeId: uuid("type_id").references(() => consultationType.id, { onDelete: "set null" }),
    consultantId: text("consultant_id").references(() => user.id, { onDelete: "set null" }),
    startAt: ts("start_at").notNull(),
    durationMin: integer("duration_min").notNull(),
    format: text("format").$type<ConsultationFormat>().notNull().default("online"),
    location: text("location"),
    status: text("status").$type<ConsultationStatus>().notNull().default("planned"),
    topic: text("topic").notNull(),
    summary: text("summary"),
    nextSteps: text("next_steps"),
    billable: boolean("billable").notNull().default(true),
    /** Price of this session when it is not covered by a package. */
    price: numeric("price", { precision: 14, scale: 2 }).notNull().default("0"),
    vatRate: integer("vat_rate"),
    packageId: uuid("package_id").references(() => servicePackage.id, { onDelete: "set null" }),
    /** Minutes taken from the package; the rest of a longer session is invoiced. */
    packageMinutes: integer("package_minutes"),
    billingDocId: uuid("billing_doc_id").references(() => billingDoc.id, { onDelete: "set null" }),
    calendarEventId: uuid("calendar_event_id").references(() => calendarEvent.id, { onDelete: "set null" }),
    ...who,
  },
  (t) => [
    index("consultation_client_idx").on(t.clientId, t.startAt),
    index("consultation_consultant_idx").on(t.consultantId, t.startAt),
    index("consultation_status_idx").on(t.status, t.startAt),
  ],
);

/** Admin-defined extra fields of client and deal cards; values live in `client.custom` / `deal.custom`. */
export const customField = pgTable("custom_field", {
  id: uuid("id").primaryKey().defaultRandom(),
  entity: text("entity").$type<"client" | "deal">().notNull(),
  label: text("label").notNull(),
  type: text("type").$type<"text" | "number" | "date" | "select" | "checkbox">().notNull(),
  options: text("options").array().notNull().default([]),
  required: boolean("required").notNull().default(false),
  position: integer("position").notNull().default(0),
  active: boolean("active").notNull().default(true),
  ...who,
});
