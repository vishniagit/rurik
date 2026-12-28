import { z } from "zod";
import type { Entry, Project, Receipt, Turn, View, WorkTask } from "./types";

/** What an observer sees of another cabinet: no unsent text, no settings, no CRM lists, no file links. */
export type Observed = {
  owner: { id: string; name: string };
  people: View["people"];
  projects: Pick<Project, "id" | "name" | "goal" | "archived">[];
  chats: View["chats"];
  chatId: string | null;
  projectId: string | null;
  turns: Pick<Turn, "id" | "query" | "answer" | "createdAt">[];
  results: Pick<Receipt, "id" | "turnId" | "title">[];
  drafts: { id: string; n: number; title: string }[];
  tasks: Omit<WorkTask, "source" | "personal">[];
  records: Pick<Entry, "id" | "kind" | "projectId" | "title" | "body" | "status" | "folder" | "link" | "version" | "createdAt">[];
};
export const observeQuery = z.strictObject({
  owner: z.string().min(1).max(128),
  chat: z.uuid().optional(),
  record: z.uuid().optional(),
});

/** Build the reply field by field, so that a new field in View stays private until someone adds it here. */
export function observedView(v: View): Observed {
  // «Личная» promises that no other administrator sees the task. The observer view keeps that promise.
  const personal = new Set(v.tasks.filter((t) => t.personal).map((t) => t.id));
  return {
    owner: { id: v.me, name: v.people.find((p) => p.id === v.me)?.name ?? "" },
    people: v.people.map(({ id, name }) => ({ id, name })),
    projects: v.projects.map(({ id, name, goal, archived }) => ({ id, name, goal, archived })),
    chats: v.chats.map(({ id, name, projectId }) => ({ id, name, projectId })),
    chatId: v.chats.some((c) => c.id === v.chatId) ? v.chatId : null,
    projectId: v.projectId,
    turns: v.turns.map(({ id, query, answer, createdAt }) => ({ id, query, answer, createdAt })),
    results: v.results
      .filter((r) => !r.taskId || !personal.has(r.taskId))
      .map(({ id, turnId, title }) => ({ id, turnId, title })),
    drafts: v.items.filter((i) => !i.personal).map(({ id, n, title }) => ({ id, n, title })),
    tasks: v.tasks
      .filter((t) => !t.personal)
      .map(({ id, title, assignee, projectId, date, time, status, overdue, reviewer }) => ({
        id, title, assignee, projectId, date, time, status, overdue, reviewer,
      })),
    records: v.records.map(({ id, kind, projectId, title, body, status, folder, link, version, createdAt }) => ({
      id, kind, projectId, title, body: body.slice(0, 220), status, folder, link, version, createdAt,
    })),
  };
}
