import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Called only by portable-portals --verify with a new in-memory database.
export async function verify(crm, director, email, password) {
  const browser = await chromium.launch({channel: "chrome", headless: true});
  try {
    const ctx = await browser.newContext({locale: "ru-RU", timezoneId: "Europe/Moscow", serviceWorkers: "block"});
    ctx.setDefaultTimeout(15000);
    const get = (url) => ctx.request.get(url, {maxRedirects: 0});
    const login = (origin, user) => ctx.request.post(origin + "/api/auth/sign-in/email", {
      headers: {Origin: origin}, data: {email: user, password}, maxRedirects: 0,
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message.slice(0,120)));
    page.on("response", r => {
      if (r.status()>=400) console.log(r.status(), new URL(r.url()).pathname);
    });
    const jump = await get(crm + "/m/tasks");
    assert.equal(jump.status(),307);
    assert.equal(jump.headers().location,director + "/m/tasks");
    assert.equal((await get(crm + "/api/director")).status(),404);
    assert.equal((await get(crm + "/api/director/telegram")).status(),404);
    const anon=await get(director+"/api/director/telegram");
    assert.ok([403,307].includes(anon.status()));
    if(anon.status()===307)assert.equal(new URL(anon.headers().location,director).pathname,"/login");
    assert.equal((await login(crm,email)).status(),200);
    assert.equal((await get(director + "/m")).status(),307);
    assert.ok([401,403].includes((await login(director,"staff@rurik.test")).status()),"staff must not sign in");
    assert.equal((await get(director + "/m")).status(),307);
    console.log("Separate session, CRM redirect and manager denial OK");
    await page.goto(director + "/login");
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill(password);
    await page.locator('button[type=submit]').click();
    await page.locator("#director-input").waitFor();
    const status = await get(director + "/api/director?status=1");
    assert.equal(status.status(),200);
    const info = await status.json();
    assert.equal(info.standalone,true);
    assert.equal(info.enabled,false);
    assert.equal(info.model,null);
    if (info.tts) {
      const audio=await ctx.request.post(director+"/api/director",{
        headers:{Origin:director},data:{op:"tts",text:"Задача на сегодня. Сверить смету в десять утра."}
      });
      assert.equal(audio.status(),200);
      const wav=await audio.body();
      assert.equal(wav.toString("ascii",0,4),"RIFF");
      assert.ok(wav.length>10000 && wav.subarray(200).some(b=>b!==0));
      console.log("Russian speech via authenticated director, WAV bytes", wav.length);
    }
    await page.setViewportSize({width:390,height:844});
    await page.getByText("Автономная база",{exact:true}).waitFor();
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=390));
    await page.screenshot({path:process.env.RURIK_QA_SHOTS?".preview/quality27-director.png":"docs/reports/director-local-phone.png"});
    await page.setViewportSize({width:1440,height:950});
    await page.getByRole("button",{name:"План дня",exact:true}).click();
    await page.getByRole("dialog",{name:"План на день"}).waitFor();
    await page.getByRole("button",{name:"Закрыть",exact:true}).click();
    await page.locator(".dh-status").click();
    await page.getByText(/Автономная база на этом компьютере/).waitFor();
    await page.getByRole("button",{name:"Подключить Telegram"}).click();
    const secret=page.locator('input[name="botToken"]');
    assert.equal(await secret.getAttribute("type"),"password");
    assert.equal(await secret.inputValue(),"");
    await page.setViewportSize({width:360,height:800});
    assert.ok(await page.locator("dialog").evaluate(d=>d.scrollWidth<=d.clientWidth+1));
    await page.getByRole("button",{name:"Отмена",exact:true}).click();
    await page.setViewportSize({width:1440,height:950});
    const rejected=await ctx.request.post(director+"/api/director/telegram",{
      headers:{Origin:crm},data:{op:"connect",token:"not-a-token",revision:null}
    });
    assert.equal(rejected.status(),403);
    const view=await get(director+"/api/director/telegram");
    assert.equal(view.status(),200);
    assert.doesNotMatch(await view.text(),/["'](?:token|secret|pairingHash)["']\s*:/i);
    console.log("Telegram form, mobile layout and separate session OK");
    await page.getByRole("button",{name:"Закрыть",exact:true}).click();
    assert.equal(await page.locator('a[href="/day"]').count(),0);
    for (const route of ["/dashboard","/clients","/deals","/calendar","/documents","/m/clients","/m/calendar","/settings","/api/documents"])
      assert.equal((await get(director + route)).status(),404,route);
    const state = await ctx.request.post(director + "/api/director", {
      headers: {Origin: director}, data: {cmd:{op:"open"}, requestId:randomUUID()},
    });
    assert.equal(state.status(),200);
    const body = await state.json();
    assert.equal(body.tasksOnly,true);
    for (const key of ["docs","clients","deals"]) assert.deepEqual(body[key],[]);
    assert.ok(!JSON.stringify(body).includes("CRM-ONLY-TEST"));
    console.log("Director login and data isolation OK");
    // Test the microphone UI deterministically without recording the operator.
    // The local model and API confirmation are covered separately.
    await page.addInitScript(()=>{
      class LocalRecognizer {
        static async available({langs,processLocally}){
          return processLocally && langs[0]==="ru-RU" ? "available" : "unavailable";
        }
        get processLocally(){return this.local}
        set processLocally(value){this.local=value}
        start(){
          if(!this.local || this.lang!=="ru-RU")throw Error("Expected local Russian input");
        }
        stop(){
          this.onresult({results:[[{transcript:"Поставь мне проверить сметы"}]]});
          this.onend();
        }
        abort(){}
      }
      Object.defineProperty(window,"SpeechRecognition",{value:LocalRecognizer});
    });
    await page.reload();
    await page.locator(".dh-status").click();
    await page.getByRole("button",{name:"Проверить микрофон",exact:true}).click();
    await page.getByRole("button",{name:"Готово",exact:true}).click();
    await page.getByText(/Распознано «Поставь мне проверить сметы»/).waitFor();
    await page.getByRole("button",{name:"Закрыть",exact:true}).click();
    assert.equal(await page.locator("#director-input").inputValue(),"");
    await page.getByRole("button",{name:"Диктовка",exact:true}).click();
    await page.getByRole("button",{name:"Завершить диктовку",exact:true}).click();
    await page.waitForFunction(()=>document.querySelector("#director-input")?.value==="Поставь мне проверить сметы");
    assert.equal(await page.locator(".dh-review footer .dh-primary").count(),0);
    console.log("Simulated local dictation to editable text OK");
    await page.getByRole("button",{name:"Отправить",exact:true}).click();
    await page.getByText("Подтвердить · 1").click();
    await page.getByText(/Задача создана/).first().waitFor();
    await page.goto(crm + "/tasks?view=all");
    await page.getByText("Проверить сметы",{exact:true}).first().waitFor();
    console.log("Director to CRM OK");
    const quick = page.getByLabel("Быстрая задача",{exact:true});
    await quick.fill("Проверить срок договора");
    await quick.press("Enter");
    await page.getByText("Проверить срок договора",{exact:true}).first().waitFor();
    await page.setViewportSize({width:390,height:844});
    await page.goto(director + "/m/tasks");
    await page.getByTestId("m-task-Проверить сметы").waitFor();
    const done = page.getByRole("button",{name:"Выполнить: Проверить срок договора",exact:true});
    await done.waitFor();
    const update = page.waitForResponse(r=>r.request().method()==="POST" && r.url().startsWith(director + "/m/tasks"));
    await done.click();
    assert.equal((await update).status(),200);
    await page.goto(crm + "/tasks?view=done");
    await page.getByText("Проверить срок договора",{exact:true}).first().waitFor();
    console.log("CRM to director, mobile completion and CRM status OK");
    const command = async (cmd, v) => {
      const r = await ctx.request.post(director + "/api/director", {
        headers: {Origin:director},data:{cmd,requestId:randomUUID(),chatId:v?.chatId,revision:v?.revision},
      });
      assert.equal(r.status(),200,cmd.op);
      return r.json();
    };
    let v = await command({op:"project",value:{
      name:"Закрытый проект",goal:"",aliases:[],members:{},clientId:null,dealId:null,archived:false,
    }});
    v = await command({op:"material",title:"Внутренняя записка",folder:"",body:"DIRECTOR-PRIVATE-TEST"},v);
    assert.ok(v.records.some(r=>r.body==="DIRECTOR-PRIVATE-TEST"));
    v = await command({op:"say",text:"Пусть Иван Петров к пятнице пришлёт макет."},v);
    assert.equal(v.items.length,1);
    assert.equal(v.items[0].assignee,"staff");
    v = await command({op:"confirm",ids:[v.items[0].id]},v);
    assert.ok(v.tasks.some(t=>t.assignee==="staff" && t.title==="Прислать макет"));
    const staff = await browser.newContext({serviceWorkers:"block"});
    try {
      const auth = await staff.request.post(crm + "/api/auth/sign-in/email",{
        headers:{Origin:crm},data:{email:"staff@rurik.test",password},
      });
      assert.equal(auth.status(),200);
      const tasks = await staff.request.get(crm + "/tasks?view=all");
      assert.equal(tasks.status(),200);
      const html = await tasks.text();
      assert.ok(html.includes("Прислать макет"));
      assert.doesNotMatch(html,/DIRECTOR-PRIVATE-TEST|Закрытый проект|Внутренняя записка/);
    } finally { await staff.close(); }
    console.log("Employee received the task without the private project or material OK");
    const signOut = await ctx.request.post(director + "/api/auth/sign-out", {headers:{Origin:director},data:{}});
    assert.ok(signOut.ok());
    assert.equal((await get(director + "/m")).status(),307);
    assert.equal((await get(crm + "/tasks")).status(),200);
    assert.deepEqual(errors,[]);
    console.log("Independent sign-out OK");
  } finally {
    await browser.close();
  }
}
