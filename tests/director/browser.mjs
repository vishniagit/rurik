import { control } from "./control.mjs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
process.env.RURIK_LOCAL_LLM = "0";
import { boot } from "./fixture.mjs";
const esbuild = require("esbuild"),
  fs = require("fs"),
  { chromium } = require("@playwright/test"),
  assert = require("node:assert/strict");
(async () => {
  const { pg, handle, upload, extract } = await boot();
  const me = { id: "me", name: "Денис" };
  for (const name of ["Новый склад", "Сайт"])
    await handle(me, {
      requestId: crypto.randomUUID(),
      cmd: {
        op: "project",
        value: { name, goal: "", aliases: [], members: {}, clientId: null, dealId: null, archived: false },
      },
    });

  const output = await esbuild.build({
    stdin: {
      contents: `
import {createRoot} from "react-dom/client";
import {Director} from "./src/app/m/director/director";
import {LogoMark} from "./src/components/brand/logo";
import {IconDashboard,IconTasks} from "./src/components/icons/ryurik-icons";
createRoot(document.getElementById("root")).render(<div className="dm-app"><main className="dm-day-workspace"><Director plan={{today:"2026-12-23",tasks:[],meetings:[],finished:[]}} voiceReady={true}/></main><button aria-label="Добавить задачу" className="dm-fab">+</button><nav className="dm-nav"><p className="dm-nav-brand"><LogoMark className="size-10"/><span>Рюрик<small>Руководитель</small></span></p><div className="dm-nav-in" data-focus="true"><a aria-current="page" href="/m"><IconDashboard/>Диалоги</a><a href="/m/tasks"><IconTasks/>Все задачи</a></div><div id="director-sidebar"/></nav></div>);`,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    define: { "process.env.NODE_ENV": '"production"' },
    bundle: true,
    jsx: "automatic",
    platform: "browser",
    outfile: ".preview/ui.js",
    write: false,
  });
  const js = output.outputFiles.find((f) => f.path.endsWith(".js")).text;
  const globals = fs.readFileSync("src/app/globals.css", "utf8");
  const css =
    globals.slice(globals.indexOf(":root {"), globals.indexOf("/* Accent palettes")) +
    fs.readFileSync("src/app/m/leader.css", "utf8") +
    fs.readFileSync("src/app/m/director/director.css", "utf8");
  const html = `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>Рюрик</title><style>@font-face{font-family:Inter;src:url(/font);font-weight:100 900}*{box-sizing:border-box}body,p{margin:0}body{--font-sans:Inter,Arial,sans-serif}.fill-primary{fill:var(--primary)}.stroke-primary-foreground{stroke:var(--primary-foreground)}.size-10{width:40px;height:40px}button{border:none;background:none}svg{display:block}${css}</style></head><body><div id="root"></div><script src="/ui.js"></script></body></html>`;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    viewport: { width: 1440, height: 950 },
  });
  page.setDefaultTimeout(7500);
  page.setDefaultNavigationTimeout(30000);
  page.on("pageerror", (err) => console.log("JS ERR", err));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log(msg.text());
  });
  await page.route("**/*", async (route) => {
    const r = route.request(),
      u = new URL(r.url());
    if (u.pathname === "/ui.js") return route.fulfill({ body: js, contentType: "application/javascript" });
    if (u.pathname === "/font")
      return route.fulfill({ path: require.resolve("@fontsource-variable/inter/files/inter-cyrillic-wght-normal.woff2") });
    if (u.pathname === "/api/director" && u.searchParams.has("status")) return route.fulfill({json:{model:null,enabled:false,speech:false,tts:false,standalone:true}});
    if (u.pathname === "/api/director") {
      try {
        const input = r.postDataJSON();
        if (input.op === "tts") return route.fulfill({ status: 503, json: { error: "Тест синтеза" } });
        const output = await handle(me, input);
        return route.fulfill({ json: output });
      } catch (e) {
        console.error(e.message.slice(0, 200), e.cause?.message);
        return route.fulfill({ status: 409, json: { error: e.message.slice(0, 150) } });
      }
    }
    return route.fulfill({ body: html, contentType: "text/html; charset=utf-8" });
  });
  await page.goto("http://127.0.0.1:3911/m");
  await control(page, pg);
  const sample = await browser.newPage();
  await sample.setContent(
    "<html lang='ru'><body><h1>Зона 1</h1><p>Договор на поставку</p><p style='break-before:page'>Согласование условий</p></body></html>",
  );
  const pdf = await sample.pdf();
  const id = crypto.randomUUID();
  const previous = await handle(me, { cmd: { op: "open" }, requestId: crypto.randomUUID() });
  await upload(me.id, previous.chatId, id, "Проверка.pdf", "", new Blob([pdf]).stream());
  await extract(id);
  const [file] = (await pg.query("select status,body from director_record where id=$1", [id])).rows;
  assert.equal(file.status, "confirmed");
  assert.match(file.body, /Договор на поставку/);
  assert.match(file.body, /\f/);
  const note = crypto.randomUUID();
  await upload(me.id, previous.chatId, note, "Текст.txt", "", new Blob(["Условие проверено"]).stream());
  await extract(note);
  assert.equal(
    (await pg.query("select body from director_record where id=$1", [note])).rows[0].body,
    "Условие проверено",
  );
  console.log("PDF and TXT PASS");
  console.log("UI PASS");
  await browser.close();
  await pg.close();
})().catch((err) => {
  console.error(err.message, err.stack?.slice(-350));
  process.exit(1);
});
