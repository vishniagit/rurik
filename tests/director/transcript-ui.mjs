// Real dialog in Chrome. The microphone, speech server and save operation are local doubles.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const origin = "http://127.0.0.1:3911";
const output = await require("esbuild").build({
  stdin: {
    contents: `
      import {createRoot} from "react-dom/client";
      import {useState} from "react";
      import {Transcript} from "./src/app/m/director/transcript";
      const view = {chatId:"chat",projectId:"one",me:"me",projects:[{id:"one",name:"Продажи",createdBy:"me"}]};
      window.saved=[];
      window.released=0;
      window.MediaRecorder=class {
        static isTypeSupported(s){ return s==="audio/webm;codecs=opus"; }
        state="inactive";
        mimeType="audio/webm;codecs=opus";
        start(){this.state="recording";}
        stop(){
          this.state="inactive";
          setTimeout(()=>{
            this.ondataavailable({data:new Blob(["voice"])});
            this.onstop();
          },5);
        }
      };
      Object.defineProperty(navigator,"mediaDevices",{value:{
        getUserMedia:async()=>({getTracks:()=>[{stop(){window.released++}}]})
      }});
      const h={view,online:true,secure:true,serverSpeech:!location.search,stop(){},
        async change(cmd) {
          if (window.refuse) return;
          window.saved.push(cmd);
          return view;
        }};
      function App(){
        const [open,setOpen]=useState(true);
        return <section className="dh">{open && <Transcript h={h} close={()=>setOpen(false)}/>}</section>;
      }
      createRoot(document.querySelector("main")).render(<App/>);
    `, loader:"tsx", resolveDir:process.cwd(),
  },
  define:{"process.env.NODE_ENV":'"production"'}, bundle:true, jsx:"automatic",
  platform:"browser", mainFields:["browser","main","module"], outfile:".preview/transcript-ui.js", write:false,
});
const globals=readFileSync("src/app/globals.css","utf8");
const css=globals.slice(globals.indexOf(":root {"),globals.indexOf("/* Accent palettes"))+
  readFileSync("src/app/m/leader.css","utf8")+readFileSync("src/app/m/director/director.css","utf8")+
  output.outputFiles.find(f=>f.path.endsWith(".css")).text;
const html=`<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>Расшифровка</title>
  <style>*{box-sizing:border-box}body{margin:0;--font-sans:Arial}button{border:none;background:none}${css}</style></head>
  <body><main class="dm-app"></main><script src="/ui.js"></script></body></html>`;
const browser=await require("@playwright/test").chromium.launch({channel:"chrome",headless:true,timeout:120000});
try {
  const page=await browser.newPage({locale:"ru-RU",timezoneId:"Europe/Moscow",viewport:{width:360,height:800}});
  const errors=[];
  const uploads=[];
  const button = name => page.getByRole("button",{name,exact:true});
  const text = page.getByLabel("Текст встречи");
  const save = button("Сохранить в материалы");
  const check=async()=>{
    assert.ok(await page.locator("dialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.addScriptTag({content:readFileSync(require.resolve("axe-core/axe.min.js"),"utf8")});
    assert.deepEqual(await page.evaluate(async()=>(await axe.run()).violations
      .filter(v=>["serious","critical"].includes(v.impact)).map(v=>[v.id,v.nodes[0].target])),[]);
  };
  page.setDefaultTimeout(45000);
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",route=>{
    const r=route.request(), url=new URL(r.url());
    if(url.origin!==origin) return route.abort();
    if(url.pathname==="/m") return route.fulfill({body:html,contentType:"text/html; charset=utf-8"});
    if(url.pathname==="/ui.js")
      return route.fulfill({body:output.outputFiles.find(f=>f.path.endsWith(".js")).text,contentType:"application/javascript"});
    if(url.pathname==="/api/director/transcript" && r.method()==="POST"){
      uploads.push([r.headers()["content-type"],r.postDataBuffer()?.toString()]);
      if(uploads.length===1)return route.fulfill({status:422,json:{error:"Не разобрал речь."}});
      return route.fulfill({json:{text:"План продаж на январь."}});
    }
    return route.abort();
  });
  await page.goto(origin+"/m");
  await button("Выбрать файл").waitFor();
  await check();
  assert.ok(await save.isDisabled());
  await text.fill("Итоги года.");
  await page.getByLabel("Темы").fill("Продажи, #январь #Продажи");
  await page.locator('input[type="file"]').setInputFiles({name:"Встреча.m4a",mimeType:"video/mp4",buffer:Buffer.from("audio")});
  assert.equal(uploads.length,0);
  await button("Распознать и добавить").click();
  await page.getByText("Не разобрал речь.").waitFor();
  assert.equal(await text.inputValue(),"Итоги года.");
  await button("Распознать и добавить").click();
  await page.getByText(/Текст готов/).waitFor();
  assert.equal(await text.inputValue(),"Итоги года.\n\nПлан продаж на январь.");
  assert.deepEqual(uploads,[["audio/mp4","audio"],["audio/mp4","audio"]]);
  page.once("dialog",d=>d.dismiss());
  await page.keyboard.press("Escape");
  assert.ok(await page.locator("dialog").isVisible());
  await button("Записать").click();
  await button("Отменить запись").click();
  await button("Записать").click();
  await button("Остановить").click();
  await button("Распознать и добавить").click();
  await page.getByText(/Текст готов/).waitFor();
  assert.deepEqual(uploads.at(-1),["audio/webm","voice"]);
  assert.ok(await page.evaluate(()=>window.released>=2));
  assert.deepEqual(await page.evaluate(()=>window.saved),[]);
  await text.fill("На январь утвердили план.");
  await page.evaluate(()=>window.refuse=true);
  await save.click();
  await page.getByText(/Сохранение не подтверждено/).waitFor();
  assert.equal(await text.inputValue(),"На январь утвердили план.");
  await page.evaluate(()=>window.refuse=false);
  await save.click();
  await page.locator("dialog").waitFor({state:"hidden"});
  assert.deepEqual(await page.evaluate(()=>window.saved),[{
    op:"material",title:"Встреча",folder:"Расшифровки",body:"#продажи #январь\n\nНа январь утвердили план.",
  }]);
  await page.setViewportSize({width:1280,height:800});
  await page.goto(origin+"/m?manual=1");
  await page.getByText(/Распознавание недоступно/).waitFor();
  await check();
  await text.fill("Ручная расшифровка");
  await save.click();
  await page.locator("dialog").waitFor({state:"hidden"});
  assert.equal(await page.evaluate(()=>window.saved[0].body),"Ручная расшифровка");
  assert.equal(uploads.length,3);
  assert.deepEqual(errors,[]);
  console.log("PASS Transcript UI, 360/1280, axe, upload and retry, simulated microphone, cancel, edit, topics, save and manual mode");
} finally {
  await browser.close();
}
