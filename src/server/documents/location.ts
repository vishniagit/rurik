/** Moving the storage to another folder or a mounted disk: copy, check every file, then switch. */
import { execFile } from "node:child_process";
import { mkdir, readdir, rename, stat, statfs, writeFile, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { db } from "@/db";
import { documentVersion } from "@/db/schema";
import { getSetting, setSetting } from "@/lib/settings/store";
import { DEFAULT_FILES_DIR, filesDir, forgetFilesDir, LOCATION_FILE, MARKER, storageAvailable } from "./storage";

const run = promisify(execFile);
const ALLOWED = () => ["/srv/", "/mnt/", "/media/", `${homedir()}/`];

async function size(dir: string) {
  const { stdout } = await run("du", ["-sb", dir], { timeout: 600_000 });
  return Number(stdout.split("\t")[0]);
}

/** Why files cannot move there, or null. Creates the folder. */
export async function targetProblem(path: string) {
  const from = filesDir();
  const to = resolve(/* turbopackIgnore: true */ path.trim());
  if (!path.trim().startsWith("/")) return "Укажите полный путь, например /mnt/disk/ryurik";
  if (!ALLOWED().some((a) => to.startsWith(a))) return "Папка должна быть в /srv, /mnt, /media или в домашней папке";
  if (to === from) return "Файлы уже там";
  if (to.startsWith(`${from}/`) || from.startsWith(`${to}/`)) return "Новая папка не может быть внутри старой, и наоборот";
  if (/\/\.[^/]*(\/|$)/.test(to)) return "Скрытые папки не подходят";
  try {
    await mkdir(to, { recursive: true });
    const probe = join(to, ".ryurik-probe");
    await writeFile(probe, "ok");
    await rm(probe);
  } catch {
    return "В эту папку нельзя записать. Проверьте, что диск подключён и у пользователя sadmin есть права.";
  }
  const list = await readdir(to);
  // Going back to the original folder is allowed although the old copy is still in it.
  if (list.length && !list.includes(MARKER) && to !== DEFAULT_FILES_DIR) return "Папка не пуста. Выберите пустую.";
  const fs = await statfs(to);
  const need = (await size(from).catch(() => 0)) * 1.1 + 1024 ** 3;
  if (Number(fs.bavail) * Number(fs.bsize) < need) return `Мало места: нужно не меньше ${(need / 1e9).toFixed(1)} ГБ`;
  return null;
}

const report = (state: "running" | "done" | "failed", target: string, message: string) =>
  setSetting("storageMove", { state, target, message, at: new Date().toISOString() }, {}, null);

export async function moveStorage(target: string) {
  const from = filesDir();
  const to = resolve(/* turbopackIgnore: true */ target);
  try {
    if (!storageAvailable()) throw new Error("Нынешнее хранилище недоступно — переносить нечего. Подключите диск.");
    const problem = await targetProblem(to);
    if (problem) throw new Error(problem);
    await report("running", to, "Копирую файлы…");
    await writeFile(join(to, MARKER), "Рюрик: хранилище файлов\n");
    const copy = () => run("rsync", ["-a", "--exclude=*.part", `${from}/`, `${to}/`], { timeout: 12 * 3_600_000, maxBuffer: 16 * 1024 * 1024 });
    await copy();
    // Every file is compared byte for byte; files that arrived meanwhile are copied and compared again.
    let differ: string[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      await report("running", to, "Проверяю копию…");
      const { stdout } = await run("rsync", ["-rcn", "--exclude=*.part", "--out-format=%n", `${from}/`, `${to}/`], { timeout: 12 * 3_600_000, maxBuffer: 16 * 1024 * 1024 });
      differ = stdout.split("\n").filter((l) => l && !l.endsWith("/"));
      if (!differ.length) break;
      await copy();
    }
    const versions = await db.select({ key: documentVersion.storageKey }).from(documentVersion);
    let missing = 0;
    for (const v of versions) {
      if ((await stat(join(from, v.key)).catch(() => null)) && !(await stat(join(to, v.key)).catch(() => null))) missing++;
    }
    if (missing || differ.length) throw new Error(`Копия не совпала (файлов: ${Math.max(missing, differ.length)}). Всё остаётся на прежнем месте — повторите, когда никто не загружает файлы.`);
    await writeFile(`${LOCATION_FILE}.new`, `${to}\n`);
    await rename(`${LOCATION_FILE}.new`, LOCATION_FILE);
    forgetFilesDir();
    // Uploads that began before the switch still finish in the old folder: wait for them, then bring them over.
    const unfinished = async () => (await run("find", [from, "-name", "*.part", "-newermt", "-12 hours"], { timeout: 600_000 })).stdout.trim() !== "";
    for (let i = 0; i < 720 && (await unfinished()); i++) await new Promise((r) => setTimeout(r, 5000));
    for (let pass = 0; pass < 2; pass++) {
      await new Promise((r) => setTimeout(r, 3000));
      await run("rsync", ["-a", "--ignore-existing", "--exclude=*.part", `${from}/`, `${to}/`], { timeout: 3_600_000, maxBuffer: 16 * 1024 * 1024 });
    }
    let lost = 0;
    for (const v of await db.select({ key: documentVersion.storageKey }).from(documentVersion)) {
      if ((await stat(join(from, v.key)).catch(() => null)) && !(await stat(join(to, v.key)).catch(() => null))) lost++;
    }
    if (lost) throw new Error(`Перенос прошёл, но ${lost} файлов остались только в ${from}. Не удаляйте старую папку и повторите перенос.`);
    await report("done", to, `Файлы перенесены. Старая копия осталась в ${from} — удалите её сами, когда убедитесь, что всё на месте.`);
    return { ok: true };
  } catch (e) {
    await report("failed", to, (e as Error).message.slice(0, 400));
    return { ok: false };
  }
}

/** The worker restarted: a move that was running is over, whatever the stored state says. */
export async function forgetInterruptedMove() {
  const m = (await getSetting("storageMove")).value;
  if (m.state === "running") await report("failed", m.target ?? "", "Перенос прерван перезапуском — запустите ещё раз.");
}
