import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Only called from portable-portals --verify-crm with an empty in-memory database.
export async function verifyDirectory(crm, email, password, db) {
  assert.equal((await db.query("select count(*)::int as n from client")).rows[0].n, 0);
  await db.exec(`
    insert into app_setting(key,value) values ('security','{"ownClientsOnly":true}')
      on conflict (key) do update set value=excluded.value;
    insert into client(name,segment,owner_id,tags)
      select 'Компания '||lpad(n::text,3,'0'), 'internal', 'local-director', array['ADMIN-TAG-ONLY']
      from generate_series(1,501) n;
    insert into client(name,segment,owner_id,tags) values
      ('Партнёр менеджера','external','staff',array['STAFF-TAG']);
    insert into contact(client_id,name,phone)
      select id,'Иван Тестов','+7 (900) 235-67-89' from client where name='Компания 501';
  `);
  const browser = await chromium.launch({channel:"chrome", headless:true});
  const errors = [];
  async function login(user) {
    const ctx = await browser.newContext({locale:"ru-RU", timezoneId:"Europe/Moscow", serviceWorkers:"block"});
    ctx.setDefaultTimeout(15000);
    const r = await ctx.request.post(crm+"/api/auth/sign-in/email", {
      headers:{Origin:crm}, data:{email:user, password}, maxRedirects:0,
    });
    assert.equal(r.status(),200);
    const page = await ctx.newPage();
    page.on("pageerror", e => errors.push(e.message.slice(0,120)));
    page.on("response", r => { if(r.status()>=500) errors.push(r.status()+" "+new URL(r.url()).pathname); });
    return page;
  }
  const visible = locator => expect(locator).toBeVisible({timeout:15000});
  const fits = async page => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, "Горизонтальная прокрутка "+overflow+" px");
  };
  try {
    const page = await login(email);
    const groups = page.getByRole("navigation", {name:"Группы контрагентов"});
    const pages = page.getByRole("navigation", {name:"Страницы контрагентов"}).first();
    const ready = () => expect(page.getByRole("checkbox",{name:"Выбрать все на странице"})).toBeEnabled({timeout:15000});
    await page.goto(crm+"/clients?segment=internal&sort=name&page=10");
    await ready();
    await visible(page.getByText("Показаны 451–500 из 501 по фильтру"));
    if (process.env.RURIK_QA_SHOTS) await page.screenshot({path:".preview/quality27-desktop.png"});
    await visible(groups.getByRole("link",{name:/Внешние\s*1/}));
    await page.getByRole("checkbox", {name:"Выбрать все на странице"}).check();
    await visible(page.getByText("Выбрано — 50"));
    await pages.getByRole("link",{name:"Далее"}).click();
    await visible(page.getByText("Показаны 501–501 из 501 по фильтру"));
    await visible(page.getByRole("link",{name:"Компания 501",exact:true}));
    await expect(page.getByRole("checkbox", {name:"Выбрать все на странице"})).not.toBeChecked();
    await pages.getByRole("link",{name:"Первая страница"}).click();
    await visible(page.getByText("Показаны 1–50 из 501 по фильтру"));
    const input = page.getByRole("textbox",{name:"Поиск клиентов"});
    await input.fill("9002356789");
    await visible(page.getByText("1 контрагент по фильтру", {exact:true}));
    await visible(page.getByRole("link",{name:"Компания 501",exact:true}));
    await groups.getByRole("link",{name:/Внешние/}).click();
    await visible(page.getByText("Никого не нашли"));
    await page.getByRole("button",{name:"Сбросить фильтры"}).click();
    await visible(page.getByText("Показаны 1–50 из 502"));
    assert.equal(new URL(page.url()).search,"");
    await expect(input).toHaveValue("");
    console.log("CRM pagination, group counts, selection, contact phone and reset OK");

    await page.setViewportSize({width:360,height:800});
    await fits(page);
    const toggle = page.getByRole("button",{name:"Фильтры",exact:true});
    await toggle.click();
    await visible(page.getByRole("combobox",{name:"Статус",exact:true}));
    await fits(page);
    await toggle.click();
    await pages.getByRole("link",{name:"Последняя страница"}).click();
    await visible(page.getByText("Показаны 501–502 из 502"));
    await fits(page);
    if (process.env.RURIK_QA_SHOTS) await page.screenshot({path:".preview/quality27-mobile.png"});
    await groups.getByRole("link",{name:/Холодные лиды/}).click();
    await page.getByRole("button",{name:"Холодный лид",exact:true}).click();
    const form = page.getByRole("dialog");
    const name = "Юридическая компания Альфа";
    await form.getByLabel("Название",{exact:true}).fill(name);
    await fits(page);
    await form.getByRole("button",{name:"Создать"}).click();
    await visible(page.getByRole("heading",{name,exact:true}));
    const card = page.url();
    for (const dest of ["internal","external"]) {
      await page.goto(crm+"/clients?status=cold&q="+encodeURIComponent(name));
      await ready();
      await page.getByRole("checkbox",{name:"Выбрать "+name,exact:true}).check();
      await page.getByRole("combobox",{name:"Новая группа"}).selectOption(dest);
      const activate = page.getByRole("checkbox",{name:"Взять в работу"});
      await expect(activate).not.toBeChecked();
      if (dest==="external") await activate.check();
      await fits(page);
      await page.getByRole("button",{name:"Применить",exact:true}).click();
      await visible(page.getByText("Обновлено карточек — 1").first());
      const row = (await db.query("select id,segment,status from client where name=$1",[name])).rows[0];
      assert.equal(row.segment,dest);
      assert.equal(row.status,dest==="external"?"lead":"cold");
      assert.equal(crm+"/clients/"+row.id,card);
    }
    console.log("CRM 360px, cold lead, internal transfer, explicit activation as external OK");

    const party = new URL(card).pathname.split("/").pop();
    const upload = (p, target, text) => p.request.post(crm+"/api/documents/upload?filename=act.txt&"+target, {
      data:Buffer.from(text), headers:{"Content-Type":"text/plain", Origin:crm},
    });
    const first = await upload(page,"clientId="+party,"Акт первой редакции");
    assert.equal(first.status(),200);
    const {id} = await first.json();
    assert.ok(id);
    const stored = async () => (await db.query("select version,filing,client_id,text_status,text_content from document where id=$1",[id])).rows[0];
    assert.equal((await stored()).text_content,"Акт первой редакции");
    await page.goto(crm+"/documents/register?client="+party+"&view=inbox");
    await visible(page.getByRole("link",{name:/act\.txt/}).first());
    await fits(page);
    // Fixture representing a previously approved version on the isolated test stand.
    await db.query("update document set filing=$1::jsonb where id=$2", [JSON.stringify({
      type:"act", stage:"approved", revision:5, cycle:"once", due:"2027-01-15",
      amount:"5000", note:"", anchor:0, receipts:[],
    }),id]);
    const replacement = await upload(page,"documentId="+id,"Изменённый акт");
    assert.equal(replacement.status(),200);
    assert.equal((await replacement.json()).id,id);
    const updated = await stored();
    assert.equal(updated.text_status,"done");
    assert.equal(updated.text_content,"Изменённый акт");
    assert.equal(updated.version,2);
    assert.equal(updated.client_id,party);
    assert.equal(updated.filing.stage,"review");
    assert.equal(updated.filing.revision,6);
    assert.equal(updated.filing.due,"2027-01-15");
    await page.goto(crm+"/documents/register?client="+party+"&view=review");
    await visible(page.getByRole("link",{name:/act\.txt/}).first());
    assert.equal((await upload(page,"folderId=invalid","Ошибка папки")).status(),400);
    await page.goto(crm+"/documents/register?client="+party+"&folder=invalid");
    await visible(page.getByText(/Контрагент или папка недоступны/));
    await expect(page.getByTestId("file-input")).toHaveCount(0);
    console.log("CRM inbox, resubmission for approval and invalid folder handling OK");
    if (process.env.RURIK_PDF_PYTHON) {
      const pdf = await page.request.post(crm+"/api/documents/upload?filename=dogovor.pdf&clientId="+party,{
        data:await readFile("tests/fixtures/dogovor.pdf"), headers:{"Content-Type":"application/pdf",Origin:crm},
        timeout:55000,
      });
      assert.equal(pdf.status(),200);
      const record = (await db.query("select text_content from document where id=$1",[(await pdf.json()).id])).rows[0];
      assert.match(record.text_content,/пармезан/i);
      console.log("CRM searchable PDF with local text layer OK");
    }

    const staff = await login("staff@rurik.test");
    const html = await (await staff.goto(crm+"/clients")).text();
    assert.ok(html.includes("STAFF-TAG"));
    assert.ok(!html.includes("ADMIN-TAG-ONLY") && !html.includes("Компания 501"));
    await visible(staff.getByRole("link",{name:"Партнёр менеджера",exact:true}));
    await staff.goto(crm+"/clients?q=9002356789");
    await visible(staff.getByText("Никого не нашли"));
    assert.equal((await upload(staff,"documentId="+id,"Недоступная версия")).status(),403);
    assert.deepEqual(errors,[]);
    console.log("CRM manager ownership, hidden tags and scoped phone search OK");
  } finally {
    await browser.close();
  }
}
