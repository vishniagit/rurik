import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

const ts = (name: string) => timestamp(name, { withTimezone: true });

export type AssistantProposal =
  | { id: string; type: "task"; title: string; dueDate: string | null; clientId: string | null; dealId: string | null; details: string | null; status: "pending" | "done" | "dismissed" }
  | { id: string; type: "note"; text: string; clientId: string; dealId: string | null; status: "pending" | "done" | "dismissed" }
  | { id: string; type: "email"; to: string; subject: string; body: string; clientId: string | null; status: "pending" | "done" | "dismissed" };

export type AssistantMessage = { role: "user" | "assistant"; text: string; at: string; proposals?: AssistantProposal[]; tools?: string[] };

export const assistantChat = pgTable(
  "assistant_chat",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    messages: jsonb("messages").$type<AssistantMessage[]>().notNull().default([]),
    tokens: jsonb("tokens").$type<{ input: number; output: number }>().notNull().default({ input: 0, output: 0 }),
    createdAt: ts("created_at").defaultNow().notNull(),
    updatedAt: ts("updated_at").defaultNow().notNull().$onUpdate(() => new Date()),
  },
  (t) => [index("assistant_chat_user_idx").on(t.userId, t.updatedAt)],
);
