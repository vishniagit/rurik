import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "@playwright/test";

// Only called from portable-portals --verify, against its in-memory database.
// The administrator from the previous scenarios owns unrelated projects.
async function seed(tx) {
  await tx.exec(`
    insert into "user" (id,name,email,role) values
      ('qa-alex','Алексей','alex@rurik.test','admin'),
      ('qa-admin','Проверяющий','admin@rurik.test','admin');
    insert into account (id,account_id,provider_id,user_id,password,updated_at)
      select u.id || '-login',u.id,'credential',u.id,a.password,now()
      from "user" u cross join account a
      where u.id in ('qa-alex','qa-admin') and a.id='local-login';
    insert into director_project (created_by,name) values
      ('qa-admin','Старый проект проверяющего'), ('local-director','Проект третьего');
  `);
  const id = async (sql, args = []) => (await tx.query(sql + " returning id", args)).rows[0].id;
  const project = await id(`insert into director_project (created_by,name,goal)
    values ('qa-alex','Сверка расходов','Проверить бюджет')`);
  const chat = await id(`insert into director_chat (created_by,name,project_id,input)
    values ('qa-alex','Чат владельца',$1,'ЛИЧНЫЙ-ЧЕРНОВИК')`, [project]);
  const source = await id(`insert into director_turn (created_by,chat_id,request_id,op,revision,query,finished)
    values ('qa-alex',$1,gen_random_uuid(),'say',0,'ЛИЧНОЕ-СООБЩЕНИЕ',true)`, [chat]);
  await tx.query(`insert into director_record (created_by,project_id,kind,title,status) values
    ('qa-alex',$1,'fact','Расходы 29 декабря — 20 000 рублей','confirmed'),
    ('qa-alex',$1,'fact','СТАРЫЙ-ФАКТ','replaced'),
    ('qa-alex',null,'fact','ЛИЧНЫЙ-ФАКТ','confirmed')`, [project]);
  for (const personal of [false, true]) {
    const task = await id(`insert into task (title,created_by,assignee_id,is_private)
      values ($1,'qa-alex','qa-alex',$2)`, [personal ? "ЛИЧНАЯ-ЗАДАЧА" : "Сверить расходы", personal]);
    await tx.query(`insert into director_receipt (created_by,item_id,turn_id,source_id,project_id,task_id,action)
      values ('qa-alex',gen_random_uuid(),$1,$1,$2,$3,'Задача создана')`, [source, project, task]);
    if (personal) {
      const derived = await id(`insert into director_record (created_by,project_id,kind,title,task_id)
        values ('qa-alex',$1,'fact','Факт из личной задачи',$2)`, [project, task]);
      await tx.query(`insert into director_record (created_by,project_id,kind,title,dependencies)
        values ('qa-alex',$1,'fact','Пересказ личного факта',$2::jsonb)`,
      [project, JSON.stringify([{ id: derived, version: 1, projectId: project }])]);
    }
  }
  return {project, chat};
}

async function counts(tx) {
  return (await tx.query(`select
    (select count(*) from director_project) as projects,
    (select count(*) from director_chat) as chats,
    (select count(*) from director_turn) as turns,
    (select count(*) from director_record) as records,
    (select count(*) from task) as tasks`)).rows[0];
}

export async function verifyProjectReview(crm, director, otherEmail, password, fixture) {
  const {project, chat} = await fixture(seed);
  const before = await fixture(counts);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const login = async (ctx, origin, email) => {
      const r = await ctx.request.post(origin + "/api/auth/sign-in/email", {
        headers: { Origin: origin }, data: { email, password }, maxRedirects: 0,
      });
      assert.equal(r.status(), 200, "Review fixture sign-in");
    };
    const session = async (email) => {
      const ctx = await browser.newContext({ locale: "ru-RU", serviceWorkers: "block" });
      await login(ctx, director, email);
      return ctx;
    };
    const owner = await session("alex@rurik.test");
    const viewer = await session("admin@rurik.test");
    const other = await session(otherEmail);
    await login(viewer, crm, "admin@rurik.test");
    const get = (ctx, mode) => ctx.request.get(director + "/api/director?review=" + mode, { maxRedirects: 0 });
    const post = (ctx, data) => ctx.request.post(director + "/api/director", {
      headers: { Origin: director }, data, maxRedirects: 0,
    });
    async function read(response) {
      const r = await response;
      assert.equal(r.status(), 200, "Expected review response");
      return r.json();
    }
    async function denied(response, description) {
      const r = await response;
      assert.ok([403, 404, 409].includes(r.status()), description + " returned " + r.status());
    }
    const configure = (ctx, viewerId) => post(ctx, { op: "configure-review", viewerId });
    assert.equal((await read(get(owner, "settings"))).role, "none");
    await denied(get(viewer, "projects"), "No grant yet");
    const setup = await owner.newPage();
    setup.setDefaultTimeout(15000);
    await setup.setViewportSize({ width: 360, height: 800 });
    await setup.goto(director + "/m?chat=" + chat);
    await setup.getByRole("button", {name: "История и настройки", exact: true}).click();
    await setup.getByText("Доступ для проверки", {exact: true}).click();
    await setup.getByRole("combobox", {name: "Кто сможет просматривать проекты"}).selectOption("qa-admin");
    await setup.getByRole("button", {name: "Разрешить только чтение"}).click();
    await setup.getByText("Доступ включён. Проекты открываются только для чтения.").waitFor();
    await setup.getByRole("button", {name: "Что видит проверяющий"}).click();
    await setup.getByRole("heading", {name: "Сверка расходов", exact: true}).waitFor();
    await setup.getByRole("button", {name: "Закрыть просмотр"}).click();
    await setup.getByRole("button", {name:"Закрыть", exact: true}).click();
    assert.equal(await setup.locator("#director-input").inputValue(), "ЛИЧНЫЙ-ЧЕРНОВИК");
    await setup.close();
    assert.equal((await read(configure(owner, "qa-admin"))).ok, true);
    assert.equal((await read(get(owner, "settings"))).role, "owner");
    assert.equal((await read(get(viewer, "settings"))).role, "viewer");
    assert.equal((await read(get(other, "settings"))).role, "other");
    await denied(get(other, "projects"), "Unrelated administrator");
    await denied(configure(other, "qa-admin"), "Unrelated administrator replacing owner");
    await denied(configure(viewer, null), "Viewer revoking owner's grant");
    await denied(post(viewer, { requestId: randomUUID(), cmd: { op: "project", value: {
      name: "Лишний проект", goal: "", aliases: [], members: {}, clientId: null, dealId: null, archived: false,
    } } }), "Read-only actor creating a project");
    const result = await read(get(viewer, "projects"));
    assert.deepEqual(await read(get(owner, "preview")), result);
    await denied(get(other, "preview"), "Another user previewing projects");
    await denied(get(viewer, "preview"), "Reviewer opening owner controls");
    assert.equal(result.ownerName, "Алексей");
    assert.equal(result.viewerName, "Проверяющий");
    assert.deepEqual(result.projects.map(p => p.id), [project]);
    const [p] = result.projects;
    assert.equal(p.name, "Сверка расходов");
    assert.deepEqual(p.records.map(r => [r.kind, r.title]), [["fact", "Расходы 29 декабря — 20 000 рублей"]]);
    assert.deepEqual(p.tasks.map(t => t.title), ["Сверить расходы"]);
    const hidden = /ЛИЧНЫЙ-ЧЕРНОВИК|ЛИЧНОЕ-СООБЩЕНИЕ|ЛИЧНАЯ-ЗАДАЧА|ЛИЧНЫЙ-ФАКТ|СТАРЫЙ-ФАКТ|Старый проект проверяющего|Проект третьего/;
    assert.doesNotMatch(JSON.stringify(result), hidden);
    const page = await viewer.newPage();
    page.setDefaultTimeout(10000);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(director + "/m");
    await page.getByText("Только чтение", { exact: true }).waitFor();
    const projectHeading = page.getByRole("heading", { name: p.name, exact: true });
    await projectHeading.waitFor();
    await page.getByRole("heading", { name: p.records[0].title, exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.RURIK_QA_SHOTS === "1") await page.screenshot({path:".preview/review-mobile.png"});
    await page.getByRole("button", { name: "Задачи", exact: true }).click();
    await page.getByRole("heading", { name: p.tasks[0].title, exact: true }).waitFor();
    assert.equal(await page.locator("#director-input").count(), 0);
    assert.doesNotMatch(await page.locator("body").innerText(), hidden);
    await page.reload();
    await projectHeading.waitFor();
    assert.equal(await page.getByRole("button", { name: p.name, exact: true }).count(), 1);
    await page.goto(director + "/m/tasks");
    await page.waitForURL(director + "/m");
    await projectHeading.waitFor();
    assert.equal(await page.getByRole("button", { name: "Новая задача" }).count(), 0);
    assert.deepEqual(await fixture(counts), before, "Review must not produce another workspace or duplicate data");
    const crmGet = path => viewer.request.get(crm + path, { maxRedirects: 0 });
    assert.equal((await crmGet("/tasks")).status(), 200);
    assert.equal((await crmGet("/api/director?review=projects")).status(), 404);
    assert.equal((await read(configure(owner, null))).ok, true);
    await denied(get(viewer, "projects"), "Revocation must affect an existing session");
    await page.getByRole("button", { name: "Обновить", exact: true }).click();
    await page.getByRole("main").getByRole("alert").waitFor();
    assert.equal(await projectHeading.count(), 0);
    assert.equal((await read(get(owner, "settings"))).role, "none");
    assert.equal((await crmGet("/tasks")).status(), 200);
    assert.deepEqual(await fixture(counts), before);
    console.log("Read-only project review, privacy, no duplicate chat, CRM isolation and revocation OK");
  } finally {
    await browser.close();
  }
}
