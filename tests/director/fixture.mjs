import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
process.env.RURIK_LOCAL_LLM = "0";
const { PGlite } = require("@electric-sql/pglite");
const { pg_trgm } = require("@electric-sql/pglite/contrib/pg_trgm");
const fs = require("fs");
async function database() {
  const pg = new PGlite({ extensions: { pg_trgm } });
  const files = fs
    .readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const f of files) {
    if (f.startsWith("0028")) {
      await pg.exec(`insert into "user"(id,name,email,role) values ('me','Денис','director@test.invalid','admin'), ('iv','Иван Петров','iv@test.invalid','manager'),('alt','Анна','alt@test.invalid','admin');
insert into task (title,assignee_id,created_by) values('Задача до миграции','me','me');
insert into document(title,mime,size,created_by) values('Старый договор','text/plain',20,'me');`);
    }
    try {
      await pg.exec(fs.readFileSync("drizzle/" + f, "utf8"));
    } catch (e) {
      console.error(f, e.message);
      throw e;
    }
  }
  console.log(
    "Migrations",
    files.length,
    (await pg.query("select version(), (select count(*) from task) as tasks, (select count(*) from document) as docs"))
      .rows,
  );
  return pg;
}
const esbuild = require("esbuild");
export async function boot() {
  const pg = await database();
  process.env.FILES_DIR = require("node:path").resolve(".preview/fixture-files");
  const { drizzle } = require("drizzle-orm/pglite");
  global.__ephemeral = new Map();
  global.__db = drizzle(pg, { casing: "snake_case" });
  await esbuild.build({
    stdin: {
      contents:
        'export {ackTask,submitTask,returnTask,acceptTask} from "./src/server/task-flow";export {searchTopics} from "./src/server/director/topics";export {observe,observedRecord,observedOwners} from "./src/server/director/observe";export {handle,sessionKey} from "./src/server/director/service";export {upload,extract} from "./src/server/director/files";export {envelope} from "./src/lib/director/types";',
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    packages: "external",
    outfile: ".preview/run.cjs",
    plugins: [
      {
        name: "test-db",
        setup(b) {
          b.onResolve({ filter: /^@\/lib\/redis$/ }, (a) => ({ path: a.path, namespace: "test-session" }));
          b.onLoad({ filter: /.*/, namespace: "test-session" }, () => ({
            contents: "export const redis=()=>global.__ephemeral",
          }));
          b.onResolve({ filter: /^@\/lib\/queue$/ }, (a) => ({ path: a.path, namespace: "jobs" }));
          b.onLoad({ filter: /.*/, namespace: "jobs" }, () => ({
            contents: "export const enqueue = async()=>{}; export const redisConnection=()=>({});",
          }));
          b.onResolve({ filter: /^(@\/db|server-only)$/ }, (a) => ({ path: a.path, namespace: "test" }));
          b.onLoad({ filter: /.*/, namespace: "test" }, (a) => ({
            contents: a.path === "server-only" ? "" : "export const db=global.__db",
          }));
        },
      },
    ],
  });
  const { handle: service, envelope, upload, extract } = require("../../.preview/run.cjs");
  const handle = (actor, data) => service(actor, envelope.parse(data));
  await pg.exec(
    "create sequence test_clock; alter table director_turn alter column created_at set default ('2026-12-23 10:00:00+03'::timestamptz + (clock_timestamp() - now()) + (nextval('test_clock') * interval '1 minute'))",
  );
  return { pg, handle, upload, extract, api: require("../../.preview/run.cjs"), ephemeral: global.__ephemeral };
}
