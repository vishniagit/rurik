import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { boot } from "./fixture.mjs";

const {pg,handle,api}=await boot();
const call=(cmd,v)=>handle({id:"me",name:"Денис"},{
  cmd,requestId:randomUUID(),chatId:v?.chatId,revision:v?.revision,
});
const find=(id,section,query,extra={})=>api.searchTopics(id,{op:"topics",query,section,offset:0,...extra});
try{
  let v=await call({op:"project",value:{
    name:"Оперативная группа",goal:"",aliases:[],members:{alt:"read"},clientId:null,dealId:null,archived:false,
  }});
  const projectId=v.projectId;
  assert.ok(projectId);
  v=await call({op:"material",title:"Итоги",folder:"Расшифровки",body:"#склады\n#склад\nПеренос инвентаризации"},v);
  const p=await find("alt","transcript","#склад");
  assert.equal(p.total,1);
  assert.equal(p.hits[0].line,2);
  assert.equal(p.hits[0].projectId,projectId);
  await assert.rejects(find("iv","all","склад"));
  v=await call({op:"say",text:"Обсуждаем маркировку"},v);
  const turn=v.turns.at(-1).id;
  v=await call({op:"say",text:"Есть еще предложения?"},v);
  const mine=await find("me","message","маркировку");
  assert.deepEqual(mine.hits.map(h=>h.id),[turn]);
  assert.equal((await find("alt","message","маркировку")).total,0);
  await pg.query("update director_project set members='{}'::jsonb where id=$1",[projectId]);
  assert.equal((await find("alt","all","склад")).total,0);
  await assert.rejects(find("alt","all","склад",{projectId}));
  assert.equal((await find("me","transcript","#склад")).total,1);
  console.log("TOPICS PASS · exact tags, private turns, manager denial, membership revocation");
}finally{
  await pg.close();
}
