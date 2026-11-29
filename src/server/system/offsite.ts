import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, link, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { checkStatus, getSetting, setSetting, type SettingsMap } from "@/lib/settings/store";
import { filesDir, storageAvailable } from "@/server/documents/storage";

const run = promisify(execFile);
export const KEYS_DIR = process.env.KEYS_DIR ?? "/srv/ryurik/keys";
const RESTIC = process.env.RESTIC_BIN ?? (existsSync("/srv/ryurik/bin/restic") ? "/srv/ryurik/bin/restic" : "restic");
const SSH_KEY = join(KEYS_DIR, "backup_ed25519");
const TAG = "ryurik";

type Offsite = SettingsMap["offsite"]["value"];
type OffsiteSecret = SettingsMap["offsite"]["secret"];

/** restic repository string for the configured target. */
export function repoString(v: Offsite) {
  if (v.type === "sftp") return `sftp:${v.user}@${v.host}:${v.path}`;
  if (v.type === "s3") return `s3:${v.s3Endpoint.replace(/\/$/, "")}/${v.s3Bucket}${v.s3Prefix ? `/${v.s3Prefix.replace(/^\/|\/$/g, "")}` : ""}`;
  return v.localPath;
}

const HOST_RE = /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;
const USER_RE = /^[a-z_][a-z0-9._-]{0,31}$/i;
const PATH_RE = /^\/[A-Za-z0-9._/-]{0,250}$/;

/** Also the guard against argument injection: host/user/path end up in an ssh command line. */
export function validateTarget(v: Offsite, s: OffsiteSecret): string | null {
  if (!s.resticPassword) return "Задайте пароль копий";
  if (v.type === "sftp") {
    if (!HOST_RE.test(v.host)) return "Сервер — имя или IP-адрес (буквы, цифры, точки, дефисы)";
    if (!USER_RE.test(v.user)) return "Недопустимое имя пользователя";
    if (!PATH_RE.test(v.path) || v.path.includes("..")) return "Папка — абсолютный путь из латиницы, цифр, «.», «_», «-» и «/»";
    if (!Number.isInteger(v.port) || v.port < 1 || v.port > 65535) return "Неверный порт";
    if (v.jump?.trim() && !parseJump(v.jump)) return "Промежуточный сервер — в виде пользователь@адрес или пользователь@адрес:порт";
  }
  if (v.type === "s3" && (!/^https?:\/\//.test(v.s3Endpoint) || !v.s3Bucket || !s.s3AccessKey || !s.s3SecretKey)) return "Укажите адрес S3, бакет и ключи доступа";
  if (v.type === "local" && (!PATH_RE.test(v.localPath) || v.localPath.includes(".."))) return "Папка — абсолютный путь из латиницы, цифр, «.», «_», «-» и «/»";
  if (v.type === "s3" && (/\s/.test(v.s3Bucket) || /\s/.test(v.s3Prefix))) return "Бакет и папка — без пробелов";
  return null;
}

/** SSH key the backup uses to reach the SFTP server; created on first request. */
export async function backupPublicKey() {
  if (!existsSync(SSH_KEY)) {
    await mkdir(KEYS_DIR, { recursive: true, mode: 0o700 });
    await run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "ryurik-backup", "-f", SSH_KEY], { timeout: 30_000 });
  }
  return (await readFile(`${SSH_KEY}.pub`, "utf8")).trim();
}

function sshConfig(v: Offsite) {
  const common = [
    `  IdentityFile ${SSH_KEY}`, "  IdentitiesOnly yes", "  BatchMode yes", "  ConnectTimeout 15", "  ServerAliveInterval 30",
    "  StrictHostKeyChecking accept-new", `  UserKnownHostsFile ${join(KEYS_DIR, "known_hosts")}`,
  ];
  const jump = parseJump(v.jump);
  return [
    "Host ryurik-backup-target", `  HostName ${v.host}`, `  User ${v.user}`, `  Port ${v.port || 22}`, ...common,
    ...(jump ? ["  ProxyJump ryurik-backup-jump", "", "Host ryurik-backup-jump", `  HostName ${jump.host}`, `  User ${jump.user}`, `  Port ${jump.port}`, ...common] : []),
    "",
  ].join("\n");
}

/** «user@host[:port]» of an intermediate SSH server, or null. */
export function parseJump(s: string | undefined) {
  const m = /^([a-z_][a-z0-9._-]{0,31})@([A-Za-z0-9][A-Za-z0-9.-]{0,252})(?::(\d{1,5}))?$/i.exec((s ?? "").trim());
  return m ? { user: m[1], host: m[2], port: Number(m[3] ?? 22) } : null;
}

async function restic(v: Offsite, s: OffsiteSecret, args: string[], timeout = 600_000) {
  const extra: string[] = [];
  if (v.type === "sftp") {
    // All connection details go into an ssh config file (validated values only), so nothing user-typed lands on a command line.
    const config = join(KEYS_DIR, "ssh_config");
    await writeFile(config, sshConfig(v), { mode: 0o600 });
    extra.push("-o", `sftp.command=ssh -F ${config} ryurik-backup-target -s sftp`);
  }
  const env: Record<string, string | undefined> = {
    PATH: process.env.PATH, HOME: process.env.HOME,
    RESTIC_REPOSITORY: repoString(v), RESTIC_PASSWORD: s.resticPassword,
    RESTIC_CACHE_DIR: process.env.RESTIC_CACHE_DIR ?? join(KEYS_DIR, "..", "restic-cache"),
    ...(v.type === "s3" ? { AWS_ACCESS_KEY_ID: s.s3AccessKey, AWS_SECRET_ACCESS_KEY: s.s3SecretKey } : {}),
  };
  try {
    const { stdout } = await run(RESTIC, [...extra, ...args], { env: env as NodeJS.ProcessEnv, timeout, maxBuffer: 32 * 1024 * 1024 });
    return stdout;
  } catch (e) {
    const err = e as { stderr?: string; code?: number | string; message: string };
    const text = (err.stderr || err.message).split("\n").filter((l) => l.trim() && !/^\s*at /.test(l)).slice(-3).join(" ").slice(0, 400);
    throw Object.assign(new Error(humanize(text)), { exitCode: err.code });
  }
}

function humanize(t: string) {
  if (/wrong password|no key found/i.test(t)) return "Неверный пароль копий для этого хранилища";
  if (/Permission denied \(publickey/i.test(t)) return "Сервер не принял ключ: добавьте открытый ключ на сервер копий";
  if (/Connection refused|timed out|No route to host|Could not resolve/i.test(t)) return `Сервер копий недоступен: ${t}`;
  if (/AccessDenied|InvalidAccessKeyId|SignatureDoesNotMatch/i.test(t)) return "S3 не принял ключи доступа";
  if (/no space left|quota/i.test(t)) return "На сервере копий закончилось место";
  return t || "Ошибка restic";
}

async function ensureRepo(v: Offsite, s: OffsiteSecret) {
  try {
    await restic(v, s, ["cat", "config"], 120_000);
  } catch (e) {
    const code = (e as { exitCode?: number }).exitCode;
    // restic ≥0.17: exit code 10 = repository does not exist.
    if (code === 10 || /does not exist|Is there a repository/i.test((e as Error).message)) {
      if (v.type === "local") await mkdir(v.localPath, { recursive: true, mode: 0o700 });
      await restic(v, s, ["init"], 120_000);
      await setSetting("offsite", { initializedRepo: repoString(v) }, {}, null);
      return true;
    }
    throw e;
  }
  if ((await getSetting("offsite")).value.initializedRepo !== repoString(v)) await setSetting("offsite", { initializedRepo: repoString(v) }, {}, null);
  return false;
}

type Snap = { id: string; short_id: string; time: string; paths: string[] };

async function stats(v: Offsite, s: OffsiteSecret) {
  const snaps = JSON.parse(await restic(v, s, ["snapshots", "--json", "--tag", TAG], 120_000) || "[]") as Snap[];
  const raw = JSON.parse(await restic(v, s, ["stats", "--json", "--mode", "raw-data"], 300_000).catch(() => "{}") || "{}") as { total_size?: number };
  return { snapshots: snaps.length, repoSize: raw.total_size ?? 0, latest: snaps.at(-1)?.time ?? null };
}

/**
 * Send the given local backup to the off-site repository (encrypted, deduplicated by restic).
 * Paths are stable between runs (`offsite/` staging + FILES_DIR) so restic finds its parent snapshot.
 */
export async function offsiteBackup(localDir: string, backupDir: string, includeFiles: boolean) {
  const cfg = await getSetting("offsite");
  const v = cfg.value;
  if (!v.enabled) return { skipped: "disabled" };
  const invalid = validateTarget(v, cfg.secret);
  if (invalid) {
    await setSetting("offsite", { lastRun: checkStatus(false, invalid) }, {}, null);
    throw new Error(invalid);
  }
  const stage = join(backupDir, "offsite");
  const lock = join(backupDir, ".offsite.lock");
  try {
    await mkdir(lock);
  } catch {
    // A lock left by a crashed run is ignored after 8 hours.
    const age = Date.now() - (await stat(lock).then((x) => x.mtimeMs).catch(() => Date.now()));
    if (age < 8 * 3_600_000) throw new Error("Отправка копии уже выполняется");
  }
  try {
    await rm(stage, { recursive: true, force: true });
    await mkdir(stage, { recursive: true, mode: 0o700 });
    await link(join(localDir, "db.dump"), join(stage, "db.dump")).catch(() => copyFile(join(localDir, "db.dump"), join(stage, "db.dump")));
    const env = join(backupDir, "keys", "env.backup");
    if (existsSync(env)) await copyFile(env, join(stage, "env.backup"));
    if (includeFiles && !storageAvailable()) throw new Error("Хранилище файлов недоступно — копия вне ноутбука не отправлена, старые снимки сохранены");
    await ensureRepo(v, cfg.secret);
    const paths = [stage, ...(includeFiles && existsSync(filesDir()) ? [filesDir()] : [])];
    await restic(v, cfg.secret, ["backup", "--tag", TAG, "--host", "ryurik", "--json", "--quiet", ...paths], 6 * 3_600_000);
    await restic(v, cfg.secret, [
      "forget", "--tag", TAG, "--keep-daily", String(v.keepDaily), "--keep-weekly", String(v.keepWeekly), "--keep-monthly", String(v.keepMonthly), "--prune",
    ], 3_600_000);
    const st = await stats(v, cfg.secret);
    await setSetting("offsite", { lastRun: checkStatus(true, `Копия отправлена, снимков в хранилище: ${st.snapshots}`), snapshots: st.snapshots, repoSize: st.repoSize }, {}, null);
    return st;
  } catch (e) {
    await setSetting("offsite", { lastRun: checkStatus(false, (e as Error).message) }, {}, null);
    throw e;
  } finally {
    await rm(stage, { recursive: true, force: true }).catch(() => undefined);
    await rm(lock, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** «Проверить»: reach the repository (creating it if empty), verify its structure, read stats. */
export async function checkOffsite() {
  const cfg = await getSetting("offsite");
  const invalid = validateTarget(cfg.value, cfg.secret);
  if (invalid) return { ok: false, message: invalid };
  try {
    const created = await ensureRepo(cfg.value, cfg.secret);
    await restic(cfg.value, cfg.secret, ["check"], 1_800_000);
    const st = await stats(cfg.value, cfg.secret);
    const message = created
      ? "Хранилище создано и готово к работе"
      : `Хранилище в порядке: снимков ${st.snapshots}${st.latest ? `, последний ${new Date(st.latest).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}` : ""}`;
    await setSetting("offsite", { lastCheck: checkStatus(true, message), snapshots: st.snapshots, repoSize: st.repoSize }, {}, null);
    return { ok: true, message };
  } catch (e) {
    const message = (e as Error).message;
    await setSetting("offsite", { lastCheck: checkStatus(false, message) }, {}, null);
    return { ok: false, message };
  }
}

/** Extract the database dump of the latest off-site snapshot (used by the restore check and tests). */
export async function offsiteDumpLatest(target: string) {
  const cfg = await getSetting("offsite");
  await mkdir(target, { recursive: true });
  await restic(cfg.value, cfg.secret, ["restore", "latest", "--tag", TAG, "--target", target, "--include", "**/offsite/db.dump"], 1_800_000);
  return target;
}
