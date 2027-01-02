import { z } from "zod";
import { AGENT_MODES } from "./agents";
export const labels = {
  task: "Задача",
  decision: "Решение",
  fact: "Факт",
  agreement: "Договорённость",
  constraint: "Ограничение",
  idea: "Идея",
  note: "Заметка",
  question: "Открытый вопрос",
  work: "Материал",
  forget: "Забыть запись",
  replace: "Заменить запись",
} as const;
export type Kind = keyof typeof labels;
export type Option = { id: string; name: string };
export type Project = Option & {
  aliases: string[];
  goal: string;
  members: Record<string, "read" | "edit">;
  createdBy: string;
  archived: boolean;
  clientId: string | null;
  dealId: string | null;
};
export type Source = {
  id: string;
  label: string;
  projectId: string | null;
  version: number;
  line?: number;
  task?: boolean;
  projectName?: boolean;
};
export type Card = {
  id: string;
  n: number;
  source: string;
  quote: string;
  kind: Kind;
  title: string;
  projectId: string | null;
  personal: boolean;
  reason: string;
  missing: string[];
  assignee: string | null;
  date: string;
  time: string;
  direct: boolean;
  /** Last conversational turn asking about this draft. Never replaces its original source. */
  dialogTurn?: string;
  similar?: string;
  choice?: "update" | "new";
  target?: string;
  dependencies?: Source[];
  manual?: boolean;
  destination?: string;
};
export type WorkTask = {
  id: string;
  title: string;
  assignee: string | null;
  projectId: string | null;
  personal: boolean;
  date: string;
  time: string;
  status: string;
  overdue: boolean;
  source?: string;
  reviewer: string | null;
};
export type Entry = {
  id: string;
  kind: string;
  projectId: string | null;
  title: string;
  body: string;
  status: string;
  folder: string;
  link: string | null;
  version: number;
  createdBy: string;
  createdAt: string;
  sourceId: string | null;
  taskId: string | null;
  documentId: string | null;
  file: boolean;
  previous: string | null;
  dependencies: Source[];
};
export type Context = {
  me: string;
  people: (Option & { leader?: boolean })[];
  projects: Project[];
  tasks: WorkTask[];
  records: Entry[];
  projectId: string | null;
  topic: string | null;
  document?: Entry;
};
export type Turn = { id: string; query: string; answer: string; spoken: string; sources: Source[]; createdAt: string };
export type Receipt = {
  id: string;
  sourceId: string;
  turnId: string;
  projectId: string | null;
  taskId: string | null;
  recordId: string | null;
  notice: string;
  automatic: boolean;
  action: string;
  title: string;
};
export type View = Context & {
  tasksOnly?: boolean;
  clients: Option[];
  deals: (Option & { clientId: string })[];
  docs: Option[];
  chats: (Option & { projectId: string | null })[];
  chatId: string;
  revision: number;
  input: string;
  items: Card[];
  turns: Turn[];
  results: Receipt[];
  automatic: boolean;
  counter: number;
};
const uid = z.string().min(1).max(128),
  id = z.uuid(),
  ids = z.array(id).max(200);
const dest = id.nullable(),
  text = z.string().max(80000);
export const projectInput = z.object({
  id: id.optional(),
  name: z.string().trim().min(1).max(100),
  goal: z.string().max(1000),
  aliases: z.array(z.string().trim().min(2).max(64)).max(25),
  members: z.record(uid, z.enum(["read", "edit"])),
  archived: z.boolean(),
  clientId: dest,
  dealId: dest,
});
const patch = z
  .object({
    title: z.string().trim().min(1).max(12000),
    kind: z.enum(["task", "decision", "fact", "agreement", "constraint", "idea", "note", "question"]),
    projectId: dest,
    personal: z.boolean(),
    assignee: uid.nullable(),
    date: z.union([z.iso.date(), z.literal("")]),
    time: z.union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.literal("")]),
    choice: z.enum(["update", "new"]).optional(),
  })
  .partial();
export const command = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("open"),
    chatId: id.optional(),
    projectId: dest.optional(),
    source: id.optional(),
    task: id.optional(),
  }),
  z.object({ op: z.literal("project"), value: projectInput }),
  z.object({ op: z.literal("new"), projectId: dest, id }),
  z.object({ op: z.literal("auto"), enabled: z.boolean() }),
  z.object({ op: z.literal("draft"), text }),
  z.object({
    op: z.literal("say"),
    text: text.min(1),
    agent: z.enum(AGENT_MODES).optional(),
    dictated: z.boolean().optional(),
    document: id.optional(),
    voice: z.boolean().optional(),
    session: id.optional(),
  }),
  z.object({
    op: z.literal("confirm"),
    ids: ids.min(1),
    voice: z.boolean().optional(),
    session: id.optional(),
    phrase: z.string().max(150).optional(),
  }),
  z.object({ op: z.literal("edit"), id, patch }),
  z.object({ op: z.literal("split"), id, parts: z.array(z.string().trim().min(1).max(500)).min(2).max(20) }),
  z.object({ op: z.literal("merge"), ids: ids.min(2) }),
  z.object({ op: z.literal("dismiss"), ids: ids.min(1) }),
  z.object({ op: z.literal("memory"), id, title: z.string().trim().min(1).max(8000).optional() }),
  z.object({
    op: z.literal("material"),
    title: z.string().trim().min(1).max(240),
    folder: z.string().max(120),
    body: text.optional(),
    link: z.url({ protocol: /^https?$/ }).optional(),
    document: id.optional(),
    task: id.optional(),
  }),
  z.object({ op: z.literal("save"), id, task: id.optional() }),
  z.object({
    op: z.literal("taskDraft"), id, title: z.string().trim().min(1).max(300),
    assignee: uid, date: z.union([z.iso.date(), z.literal("")]),
    time: z.union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.literal("")]),
  }),
  z.object({ op: z.enum(["undo", "retry", "remove", "extract"]), id }),
  z.object({ op: z.literal("clear") }),
]);
export const envelope = z.object({
  chatId: id.optional(),
  revision: z.number().int().nonnegative().optional(),
  requestId: id,
  cmd: command,
});
export type Command = z.infer<typeof command>;
export type RequestData = z.infer<typeof envelope>;
export const writable = (p: Project, me: string) => !p.archived && (p.createdBy === me || p.members[me] === "edit");
export const readable = (p: Project, me: string) => p.createdBy === me || Object.hasOwn(p.members, me);
export const voiceConfirm = /^(?:рюрик[, ]+)?подтверждаю(?: всё| все)?[.!]?$/i;
export const materialKinds = ["file", "work", "bookmark", "document", "text"];
export const shortDate = (s: string) =>
  s
    ? new Date(s + "T12:00:00+03:00").toLocaleDateString("ru-RU", {
        day: "numeric",
        month: "long",
        timeZone: "Europe/Moscow",
      })
    : "без срока";
export class DirectorError extends Error {}
