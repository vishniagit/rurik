import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { appSetting, directorProject, user } from "@/db/schema";
import type { ReviewData, ReviewSettings } from "@/lib/director/review";
import { check, context, live, type Tx } from "./access";
import { reviewKey as key } from "./review-filter";

const uid = z.string().min(1).max(128).refine((id) => id.trim() === id);
const pair = z.strictObject({ ownerId: uid, viewerId: uid }).refine((p) => p.ownerId !== p.viewerId);
const missing = "Просмотр проектов недоступен.";
type Role = ReviewSettings["role"];
async function binding(source: Tx | typeof db, lock?: "update") {
  const q = source
    .select({ value: appSetting.value, updatedBy: appSetting.updatedBy })
    .from(appSetting)
    .where(eq(appSetting.key, key));
  const [row] = lock ? await q.for(lock) : await q;
  if (!row) return null;
  const parsed = pair.safeParse(row.value);
  // A deleted owner leaves updatedBy null. Keep the restriction on the
  // viewer, but never treat an unattributed setting as a grant.
  return {
    viewerId: row.value?.viewerId,
    grant: parsed.success && parsed.data.ownerId === row.updatedBy ? parsed.data : null,
  };
}

function roleOf(me: string, setting: Awaited<ReturnType<typeof binding>>): Role {
  if (!setting) return "none";
  if (setting.viewerId === me) return "viewer";
  return setting.grant?.ownerId === me ? "owner" : "other";
}

export async function reviewRole(me: string): Promise<Role> {
  return roleOf(me, await binding(db));
}

async function admins(tx: Tx, ids: string[], lock = false) {
  const q = tx
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(and(inArray(user.id, ids), eq(user.role, "admin"), or(eq(user.banned, false), isNull(user.banned))))
    .orderBy(user.id);
  const people = lock ? await q.for("update") : await q;
  return new Map(people.map((p) => [p.id, p.name]));
}

async function settings(tx: Tx, me: string): Promise<ReviewSettings> {
  const setting = await binding(tx);
  const role = roleOf(me, setting);
  if (!setting?.grant || role === "other") return { role };
  const { ownerId, viewerId } = setting.grant;
  const names = await admins(tx, [ownerId, viewerId]);
  if (!names.has(me) || !names.has(ownerId)) return { role };
  return {
    role,
    ownerName: names.get(ownerId),
    viewerName: names.get(viewerId),
    ...(role === "owner" ? { viewerId } : {}),
  };
}

const snapshot = { isolationLevel: "repeatable read", accessMode: "read only" } as const;
export function reviewSettings(me: string): Promise<ReviewSettings> {
  return db.transaction((tx) => settings(tx, me), snapshot);
}

export async function configureReview(me: string, viewerId: string | null): Promise<void> {
  check(uid.safeParse(me).success && (viewerId === null || pair.safeParse({ ownerId: me, viewerId }).success),
    "Выберите другого руководителя для проверки.");
  await db.transaction(async (tx) => {
    const ids = viewerId === null ? [me] : [me, viewerId];
    check((await admins(tx, ids, true)).size === ids.length, missing);
    // The primary key also serializes first use by unrelated pairs. Never
    // overwrite a grant, even if its owner or reviewer was later disabled.
    if (viewerId !== null) {
      await tx.insert(appSetting).values({ key, value: { ownerId: me, viewerId }, updatedBy: me }).onConflictDoNothing();
    }
    const current = await binding(tx, "update");
    if (!current && viewerId === null) return;
    check(current?.grant?.ownerId === me, "Доступом управляет только владелец проектов.");
    if (viewerId === null) {
      await tx.delete(appSetting).where(and(eq(appSetting.key, key), eq(appSetting.updatedBy, me)));
    } else {
      check(current.grant.viewerId === viewerId, "Сначала отключите прежний доступ для проверки.");
    }
  });
}

export async function projectReview(me: string, preview = false): Promise<ReviewData> {
  return db.transaction(async (tx) => {
    const setting = await binding(tx);
    check(setting?.grant && (preview ? setting.grant.ownerId : setting.grant.viewerId) === me, missing);
    const { ownerId, viewerId } = setting.grant;
    const names = await admins(tx, [ownerId, viewerId]);
    const ownerName = names.get(ownerId);
    const viewerName = names.get(viewerId);
    check(ownerName !== undefined && viewerName !== undefined, missing);
    const projects = await tx.select().from(directorProject)
      .where(and(eq(directorProject.createdBy, ownerId), isNull(directorProject.deletedAt)))
      .orderBy(directorProject.archived, directorProject.name, directorProject.id);
    // The owner's preview uses exactly the viewer's projection. Never open a chat.
    const c = await context(tx, viewerId, projects, null, null);
    return {
      ownerName,
      viewerName,
      projects: projects.map((project) => {
        const { id, name, goal, archived } = project;
        const tasks = c.tasks.filter((t) => t.projectId === id && !t.personal);
        const taskIds = new Set(tasks.map((t) => t.id));
        let records = c.records.filter((r) =>
          r.projectId === id && r.status === "confirmed" && !r.documentId && r.kind !== "document" &&
          (!r.taskId || taskIds.has(r.taskId)));
        // Recheck the full dependency chain against this narrower view.
        // A hidden dependency must also hide derived material.
        for (;;) {
          const scope = { projects: [project], tasks, records };
          const next = records.filter((r) => r.dependencies.every((s) => s.projectId === id && live(s, scope)));
          if (next.length === records.length) break;
          records = next;
        }
        return {
          id, name, goal, archived,
          records: records.map(({ id, kind, title, body, folder, createdAt, file }) =>
            ({ id, kind, title, body, folder, createdAt, file })),
          tasks: tasks.map(({ id, title, date, time, status }) => ({ id, title, date, time, status })),
        };
      }),
    };
  }, snapshot);
}
