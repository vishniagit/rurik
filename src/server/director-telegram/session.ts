import { randomUUID, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, type Db } from "@/db";
import { appSetting, user } from "@/db/schema";
import { encryptSecret } from "@/lib/secrets";
import { checkBotIdentity, getSetting, lockBotSettings } from "@/lib/settings/store";
import { TELEGRAM_TOKEN_RE_SOURCE } from "@/lib/validation/patterns";
import type { Actor } from "@/server/director/access";

export type Connection = {actor:Actor; revision:string; botId:string; token:string; proxyUrl?:string; telegramId?:string; linkedAt?:string};
export type Position = {chatId?:string; document?:string; action?:{key:string; expires:number}};
export type Cursor = Position & {
  revision:string;
  offset:number;
  at?:string;
  error?:string;
  pending?:{update:number; requestId:string};
};

const runtime="directorBotRuntime";
type Read = Pick<Db,"select">;
async function activeAdmin(conn:Read,id:string):Promise<Actor|null>{
  const [u]=await conn.select({name:user.name,role:user.role,banned:user.banned,twoFactorEnabled:user.twoFactorEnabled})
    .from(user).where(eq(user.id,id));
  if(!u || u.banned || u.role!=="admin")return null;
  if(!u.twoFactorEnabled && (await getSetting("security",conn)).value.require2fa)return null;
  return {id,name:u.name};
}

export async function connect():Promise<Connection|null>{
  const {value:v,secret:s}=await getSetting("directorBot");
  if(!v.enabled || !v.ownerId || !v.revision || !v.botId || !s.token ||
    !new RegExp(TELEGRAM_TOKEN_RE_SOURCE).test(s.token) || s.token.split(":")[0]!==v.botId)return null;
  if(!v.telegramId && !(s.pairingCode && Date.parse(v.pairingExpiresAt||"")>Date.now()))return null;
  const actor=await activeAdmin(db,v.ownerId);
  if(!actor)return null;
  const telegram=await getSetting("telegram");
  if([telegram.secret,(await getSetting("clientBot")).secret].some(x=>x.token?.split(":")[0]===v.botId))return null;
  return {actor,revision:v.revision,botId:v.botId,token:s.token,proxyUrl:telegram.value.proxyUrl,
    telegramId:v.telegramId,linkedAt:v.linkedAt};
}

export async function authorize(c:Connection,telegramId:string){
  const {value:v}=await getSetting("directorBot");
  return v.enabled && v.revision===c.revision && v.ownerId===c.actor.id && v.botId===c.botId &&
    v.telegramId===telegramId && !!(await activeAdmin(db,c.actor.id));
}

export async function linkBot(c:Connection,code:string,telegramId:string){
  if(!/^[A-Za-z0-9_-]{20,64}$/.test(code) || !/^[1-9]\d{0,15}$/.test(telegramId))return false;
  return db.transaction(async tx=>{
    await lockBotSettings(tx);
    const {value:v,secret:s}=await getSetting("directorBot",tx);
    if(!v.enabled || v.revision!==c.revision || v.ownerId!==c.actor.id || v.botId!==c.botId ||
      v.telegramId || s.token!==c.token || !s.pairingCode || !(Date.parse(v.pairingExpiresAt||"")>Date.now()))return false;
    const a=Buffer.from(s.pairingCode), b=Buffer.from(code);
    if(a.length!==b.length || !timingSafeEqual(a,b))return false;
    if(!await activeAdmin(tx,c.actor.id))return false;
    await checkBotIdentity(tx,"directorBot",c.token);
    await tx.update(appSetting).set({
      value:{...v,telegramId,linkedAt:new Date().toISOString(),pairingExpiresAt:undefined},
      secret:encryptSecret(JSON.stringify({token:c.token})),updatedBy:c.actor.id,updatedAt:new Date(),
    }).where(eq(appSetting.key,"directorBot"));
    return true;
  });
}

// Persist only internal IDs. The message and the one-time pairing secret never enter the cursor.
// Save requestId before calling the director so a crash/retry reuses the service idempotency key.
export async function readCursor(c:Connection):Promise<Cursor>{
  const [row]=await db.select({value:appSetting.value}).from(appSetting).where(eq(appSetting.key,runtime));
  const value=row?.value as Cursor|undefined;
  return value?.revision===c.revision ? value : {revision:c.revision,offset:0};
}

async function changeCursor(c:Connection,transform:(current:Cursor)=>Cursor|null){
  return db.transaction(async tx=>{
    await lockBotSettings(tx);
    const {value}=await getSetting("directorBot",tx);
    if(!value.enabled || value.revision!==c.revision || value.ownerId!==c.actor.id || value.botId!==c.botId)return null;
    const [row]=await tx.select({value:appSetting.value}).from(appSetting).where(eq(appSetting.key,runtime));
    const previous=row?.value as Cursor|undefined;
    const next=transform(previous?.revision===c.revision ? previous : {revision:c.revision,offset:0});
    if(!next)return null;
    const record = {value:{...next,at:new Date().toISOString()},updatedAt:new Date()};
    await tx.insert(appSetting).values({key:runtime,...record}).onConflictDoUpdate({target:appSetting.key,set:record});
    return next;
  });
}
export async function begin(c:Connection,update:number){
  return changeCursor(c,cur=>{
    if(cur.offset>update)return null;
    if(cur.pending?.update===update)return cur;
    return {...cur,pending:{update,requestId:randomUUID()}};
  });
}
export async function finish(c:Connection,update:number,position:Position,error?:string){
  return changeCursor(c,cur=>cur.pending?.update!==update ? null : {
    revision:c.revision,offset:update+1,chatId:position.chatId,document:position.document,action:position.action,error
  });
}
export const heartbeat=(c:Connection,error?:string)=>changeCursor(c,cur=>({...cur,error}));
