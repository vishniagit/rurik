import { DirectorError } from "@/lib/director/types";

// One director process hosts both the request and its Stop action. Keep only
// live controllers here. The database, not this map, guards against late writes.
const active = new Map<string, Set<AbortController>>();
const key = (me: string, chatId: string, requestId: string) => JSON.stringify([me, chatId, requestId]);

export async function runAnswer<T>(
  me: string,
  chatId: string,
  requestId: string,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const id = key(me, chatId, requestId);
  const controller = new AbortController();
  const group = active.get(id) ?? new Set<AbortController>();
  active.set(id, group);
  group.add(controller);
  try {
    return await run(controller.signal);
  } catch (error) {
    if (controller.signal.aborted) throw new DirectorError("Запрос остановлен.");
    throw error;
  } finally {
    group.delete(controller);
    if (!group.size) active.delete(id);
  }
}

export function abortAnswer(me: string, chatId: string, requestId: string) {
  // A retry after lost connectivity can still overlap the first attempt.
  active.get(key(me, chatId, requestId))?.forEach(controller => controller.abort());
}
