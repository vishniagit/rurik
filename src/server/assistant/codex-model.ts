import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { directorOnly } from "@/lib/portal.mjs";
import { createMasker, unmaskDeep } from "@/lib/ai/mask";

/** Codex CLI signed in on the server. Only the director's process can use it, and only when asked to. */
export const codexEnabled = () => directorOnly() && process.env.RURIK_DIRECTOR_MODEL === "codex";
export class CodexError extends Error {}

// The prompt carries untrusted documents, so Codex must not run commands, read files or reach the network.
// An unknown feature name makes the CLI fail, which is what we want after an incompatible update.
const OFF = [
  "shell_tool", "unified_exec", "code_mode_host", "apps", "plugins", "remote_plugin", "browser_use",
  "browser_use_external", "in_app_browser", "computer_use", "image_generation", "multi_agent", "view_image",
  "skill_search", "hooks", "goals", "sleep_tool", "tool_suggest",
];
export function codexArgs(dir: string) {
  const model = process.env.RURIK_CODEX_MODEL?.trim();
  return [
    "exec", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check", "--strict-config",
    "-s", "read-only", "--color", "never", "-C", dir,
    ...OFF.flatMap((name) => ["--disable", name]),
    "-c", 'web_search="disabled"', "-c", 'model_reasoning_effort="low"', "-c", "project_doc_max_bytes=0",
    ...(model ? ["-m", model] : []),
    "--output-schema", path.join(dir, "schema.json"), "-",
  ];
}

const text = { type: "string" }, optional = { type: ["string", "null"] };
const item = {
  quote: text,
  kind: { type: "string", enum: ["task", "fact", "idea", "decision", "note", "question", "agreement", "constraint"] },
  title: text, project: optional, assignee: optional, reason: text, missing: { type: "array", items: text },
};
const object = (properties: Record<string, unknown>) =>
  ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const items = { type: "array", items: object(item) };
const schemas = {
  full: object({ answer: text, items }),
  answer: object({ answer: text }),
  classify: object({ items }),
  group: object({
    messages: { type: "array", items: object({ n: { type: "integer" }, project: optional }) },
    items: { type: "array", items: object({
      n: { type: "integer" }, kind: { type: "string", enum: ["task", "decision", "agreement", "fact", "constraint", "idea", "question"] },
      title: text, project: optional, assignee: optional, date: optional, time: optional,
    }) },
  }),
};

function run(dir: string, input: string, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    // On CompDeb the CLI can be a launcher with a native child. Isolate its
    // process group so cancellation also stops that child, never another turn.
    const group = process.platform === "linux";
    // The child gets no application secrets from the environment.
    const child = spawn(process.env.RURIK_CODEX_BIN?.trim() || "codex", codexArgs(dir), {
      cwd: dir, signal, killSignal: "SIGKILL", detached: group, stdio: ["pipe", "pipe", "ignore"], windowsHide: true,
      env: { NODE_ENV: process.env.NODE_ENV, HOME: process.env.HOME, PATH: "/usr/local/bin:/usr/bin:/bin" },
    });
    const pid = child.pid;
    if (group && pid) {
      const stopGroup = () => {
        try { process.kill(-pid, "SIGKILL"); } catch { /* group already exited */ }
      };
      signal.addEventListener("abort", stopGroup, { once: true });
      child.once("close", () => signal.removeEventListener("abort", stopGroup));
    }
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (part: string) => {
      out += part;
      if (out.length > 200000) child.kill("SIGKILL");
    });
    child.on("error", () => reject(new CodexError(signal.aborted ? "Codex не ответил вовремя." : "Не удалось запустить Codex на сервере.")));
    child.on("close", (code) => code === 0 && out.trim()
      ? resolve(out)
      : reject(new CodexError("Codex не ответил. Проверьте вход в Codex и доступ к OpenAI на сервере.")));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

let active = 0;
const waiting = new Set<() => void>();
// A two-project comparison can occupy both slots. Allow a short, bounded
// handoff to the next question without spawning more provider processes.
async function acquire(timeout: number, cancel?: AbortSignal) {
  cancel?.throwIfAborted();
  if (active < 2) {
    active++;
    return;
  }
  if (waiting.size >= 2) throw new CodexError("Codex занят. Повторите запрос через минуту.");
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      cancel?.removeEventListener("abort", aborted);
      waiting.delete(ready);
    };
    const ready = () => { cleanup(); resolve(); };
    const aborted = () => { cleanup(); reject(cancel?.reason); };
    const timer = setTimeout(() => {
      cleanup();
      reject(new CodexError("Codex занят. Повторите запрос через минуту."));
    }, Math.min(timeout, 10000));
    waiting.add(ready);
    cancel?.addEventListener("abort", aborted, { once: true });
  });
}
function release() {
  const first = waiting.values().next().value;
  if (!first) { active--; return; }
  first();
}
/** Phones, passports, cards and СНИЛС are masked before the text leaves the server. */
export async function codexChat(prompt: string, payload: string, timeout = 45000, mode: keyof typeof schemas = "full", cancel?: AbortSignal): Promise<unknown> {
  if (!codexEnabled()) throw new CodexError("Codex отключён.");
  const deadline = AbortSignal.timeout(timeout);
  const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
  await acquire(timeout, cancel);
  let dir = "";
  try {
    cancel?.throwIfAborted();
    dir = await mkdtemp(path.join(tmpdir(), "rurik-codex-"));
    await writeFile(path.join(dir, "schema.json"), JSON.stringify(schemas[mode]));
    const masker = createMasker();
    if (signal.aborted) throw new CodexError("Codex не ответил вовремя.");
    const out = await run(dir, prompt + "\n\nЗапрос в JSON:\n" + masker.mask(payload), signal);
    cancel?.throwIfAborted();
    try { return unmaskDeep(JSON.parse(out), masker); }
    catch { throw new CodexError("Codex вернул ответ в неверном формате."); }
  } catch (e) {
    cancel?.throwIfAborted();
    throw e;
  } finally {
    release();
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function testCodex() {
  const start = Date.now();
  const result = await codexChat(
    "В поле answer верни только название предмета.",
    JSON.stringify({ input: "На столе лежит карандаш. Какой предмет лежит на столе?" }), 30000, "answer",
  ) as { answer?: unknown };
  if (typeof result?.answer !== "string" || !/^карандаш[.!]?$/i.test(result.answer.trim()))
    throw new CodexError("Codex ответил, но не выполнил проверочный запрос.");
  return { model: "Codex", ms: Date.now() - start };
}
