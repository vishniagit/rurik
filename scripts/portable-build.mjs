import {execFileSync} from "node:child_process";
import {existsSync, readFileSync, statSync, writeFileSync} from "node:fs";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const slots = [".next-a", ".next-b"];
const marker = "RURIK_PORTALS_VERIFIED";

function build(dir) {
  const file = join(dir,"BUILD_ID");
  if (!existsSync(file) || existsSync(join(dir,"lock")) || !existsSync(join(dir,"routes-manifest.json"))) return null;
  return {id:readFileSync(file,"utf8").trim(), time:statSync(file).mtimeMs};
}

// Keep the regular build path unless a newer portable build passed both checks.
export function portableBuild(root = ".") {
  let selected = existsSync(join(root,".next-portals/BUILD_ID")) ? ".next-portals" : ".next";
  let time = build(join(root,selected))?.time ?? 0;
  for (const slot of slots) {
    const dir = join(root,slot);
    try {
      const current = build(dir);
      if (!current?.id || current.time <= time || readFileSync(join(dir,marker),"utf8").trim() !== current.id) continue;
      selected = slot;
      time = current.time;
    } catch { /* A missing stamp or a concurrent rebuild cannot activate a slot. */ }
  }
  return selected;
}

// Both checks use ephemeral logins, separate memory databases and free loopback ports.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.chdir(fileURLToPath(new URL("../",import.meta.url)));
  const dir = process.argv[2];
  if (!slots.includes(dir)) throw Error("Выберите .next-a или .next-b");
  const id = build(dir)?.id;
  if (!id) throw Error("Сборка ещё не готова");
  for (const check of ["--verify-crm","--verify"]) {
    execFileSync(process.execPath, ["scripts/portable-portals.mjs",check], {
      stdio:"inherit", windowsHide:true, env:{...process.env,NEXT_DIST_DIR:dir,RURIK_QA_SHOTS:"1"},
    });
  }
  if (build(dir)?.id !== id) throw Error("Сборка изменилась во время проверки");
  writeFileSync(join(dir,marker),id+"\n");
  console.log("Проверено",dir,"· при следующем запуске",portableBuild());
}
