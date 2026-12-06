import { execFile } from "node:child_process";
import { copyFile, mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { createWriteStream, existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { spawn } from "node:child_process";
import { checkStatus, getSetting, setSetting } from "@/lib/settings/store";
import { filesDir, storageAvailable } from "@/server/documents/storage";

const run = promisify(execFile);
export const BACKUP_DIR = process.env.BACKUP_DIR ?? "/srv/ryurik/backups";
const PG_CONTAINER = process.env.BACKUP_PG_CONTAINER ?? "ryurik-dev-postgres-1";
const STAMP_RE = /^\d{4}-\d{2}-\d{2}_\d{4}$/;

function stamp() {
  const p = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date());
  return p.replace(" ", "_").replace(":", "");
}

async function dirSize(path: string): Promise<number> {
  try {
    const { stdout } = await run("du", ["-sb", path], { timeout: 60_000 });
    return Number(stdout.split("\t")[0]) || 0;
  } catch {
    return 0;
  }
}

export async function listBackups() {
  if (!existsSync(/* turbopackIgnore: true */ BACKUP_DIR)) return [];
  const names = (await readdir(/* turbopackIgnore: true */ BACKUP_DIR)).filter((n) => STAMP_RE.test(n)).sort().reverse();
  return Promise.all(names.map(async (n) => {
    const p = join(/* turbopackIgnore: true */ BACKUP_DIR, n);
    const dbSize = await stat(join(p, "db.dump")).then((s) => s.size).catch(() => 0);
    return { name: n, dbSize, hasFiles: existsSync(join(p, "files")), complete: existsSync(join(p, "COMPLETE")) };
  }));
}

const LOCK = () => join(/* turbopackIgnore: true */ BACKUP_DIR, ".running");
const STALE_LOCK_MS = 4 * 3_600_000;

/** One backup at a time (the nightly one and «Создать копию сейчас» may meet): an atomic mkdir lock, stale after 4 h. */
async function takeLock() {
  await mkdir(/* turbopackIgnore: true */ BACKUP_DIR, { recursive: true, mode: 0o750 });
  try {
    await mkdir(LOCK());
    return true;
  } catch {
    const age = await stat(LOCK()).then((s) => Date.now() - s.mtimeMs).catch(() => 0);
    if (age < STALE_LOCK_MS) return false;
    await rm(LOCK(), { recursive: true, force: true });
    return mkdir(LOCK()).then(() => true, () => false);
  }
}

/**
 * pg_dump (custom format) + hard-linked rsync snapshot of files + .env, then prune by age. The copy is built in a
 * temporary folder and gets its real name only when complete, so a half-made copy never looks like a finished one.
 */
export async function runBackup() {
  if (!(await takeLock())) throw new Error("Копия уже создаётся — дождитесь её окончания");
  try {
    return await runBackupLocked();
  } finally {
    await rm(LOCK(), { recursive: true, force: true }).catch(() => undefined);
  }
}

async function runBackupLocked() {
  const cfg = (await getSetting("backup")).value;
  const name = stamp();
  const final = join(/* turbopackIgnore: true */ BACKUP_DIR, name);
  if (existsSync(join(final, "COMPLETE"))) return { name, size: await dirSize(final), offsite: null, skipped: "копия этой минуты уже есть" };
  // Leftovers of a run that was killed half-way.
  for (const n of await readdir(/* turbopackIgnore: true */ BACKUP_DIR)) if (/\.tmp-\d+$/.test(n)) await rm(join(/* turbopackIgnore: true */ BACKUP_DIR, n), { recursive: true, force: true });
  const dir = join(/* turbopackIgnore: true */ BACKUP_DIR, `${name}.tmp-${process.pid}`);
  await mkdir(dir, { recursive: true, mode: 0o750 });
  try {
    const dbName = new URL(process.env.DATABASE_URL!).pathname.slice(1);
    await new Promise<void>((resolve, reject) => {
      const p = spawn("docker", ["exec", PG_CONTAINER, "pg_dump", "-U", "ryurik", "-Fc", dbName], { stdio: ["ignore", "pipe", "pipe"] });
      const out = createWriteStream(join(dir, "db.dump"), { mode: 0o600 });
      let err = "";
      p.stdout.pipe(out);
      p.stderr.on("data", (c) => (err += c));
      p.on("error", (e) => reject(new Error(`pg_dump: ${e.message}`)));
      p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`pg_dump: ${err.slice(0, 300) || code}`))));
    });
    // An unmounted disk would give an empty copy that then pushes the good ones out.
    if (cfg.includeFiles && !storageAvailable()) throw new Error("Хранилище файлов недоступно (диск не подключён?) — копия не сделана, старые копии сохранены");
    if (cfg.includeFiles && existsSync(filesDir())) {
      const prev = (await listBackups()).find((b) => b.name !== name && b.hasFiles && b.complete);
      await run("rsync", ["-a", "--delete", ...(prev ? [`--link-dest=${join(BACKUP_DIR, prev.name, "files")}`] : []), `${filesDir()}/`, join(dir, "files") + "/"], { timeout: 3_600_000 });
    }
    // Keys live in ONE separate file next to the backups (not inside each copy), so a copied backup folder alone can't decrypt secrets.
    if (existsSync(join(process.cwd(), ".env"))) {
      await mkdir(join(BACKUP_DIR, "keys"), { recursive: true, mode: 0o700 });
      await copyFile(join(process.cwd(), ".env"), join(BACKUP_DIR, "keys", "env.backup"));
    }
    await writeFile(join(dir, "COMPLETE"), new Date().toISOString());
    await rm(final, { recursive: true, force: true }); // an incomplete folder of this minute from an older version
    await rename(dir, final);
    // Retention.
    const cutoff = Date.now() - cfg.keepDays * 86_400_000;
    for (const b of await listBackups()) {
      const [d, t] = b.name.split("_");
      const at = new Date(`${d}T${t.slice(0, 2)}:${t.slice(2)}:00+03:00`).getTime();
      if (b.name !== name && at < cutoff) await rm(join(/* turbopackIgnore: true */ BACKUP_DIR, b.name), { recursive: true, force: true });
    }
    const size = await dirSize(final);
    await setSetting("backup", { lastRun: checkStatus(true, `Копия ${name} создана`) }, {}, null);
    // Off-site copy: its own status, so a remote failure never marks the local backup as failed.
    const { offsiteBackup } = await import("./offsite");
    const offsite = await offsiteBackup(final, BACKUP_DIR, cfg.includeFiles).catch((e: Error) => ({ error: e.message }));
    return { name, size, offsite };
  } catch (e) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    await setSetting("backup", { lastRun: checkStatus(false, (e as Error).message.slice(0, 300)) }, {}, null);
    throw e;
  }
}
