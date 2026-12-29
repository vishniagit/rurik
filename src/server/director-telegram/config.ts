import { randomBytes, randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, type Db } from "@/db";
import { appSetting, directorGroupMember, user } from "@/db/schema";
import { encryptSecret } from "@/lib/secrets";
import { checkBotIdentity, getSetting, linkedAccounts, lockBotSettings, MAX_BOT_ACCOUNTS, type SettingsMap } from "@/lib/settings/store";
import { httpFetch, networkErrorMessage } from "@/lib/integrations/http";

type Settings = SettingsMap["directorBot"];
type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
const tokenSyntax = z.string().trim().regex(/^\d{6,16}:[A-Za-z0-9_-]{30,100}$/);
const revision = z.uuid().nullable();
export const botCommand = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("connect"), token: tokenSyntax, revision }),
  z.strictObject({ op: z.literal("renew"), revision }),
  z.strictObject({ op: z.literal("test"), revision }),
  z.strictObject({ op: z.literal("unlink"), revision, account: z.string().min(1).max(36) }),
  z.strictObject({ op: z.literal("group"), revision, group: z.uuid(), read: z.boolean() }),
  z.strictObject({ op: z.literal("disconnect"), revision }),
]);
type Command = z.infer<typeof botCommand>;
const identity = z.object({
  is_bot: z.literal(true), id: z.number().int().positive(),
  username: z.string().regex(/^[A-Za-z0-9_]{3,32}$/),
});

export class BotSetupError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

// No token, remote exception, webhook URL or raw Telegram response crosses this boundary.
export async function inspectBot(token: string, proxyUrl?: string) {
  if (!tokenSyntax.safeParse(token).success) throw new BotSetupError("Проверьте токен из @BotFather.", 400);
  const call = async (method: "getMe" | "getWebhookInfo") => {
    try {
      const response = await httpFetch("https://api.telegram.org/bot" + token + "/" + method,
        { method: "POST", redirect: "error", cache: "no-store" }, { proxyUrl, timeoutMs: 9000 });
      if (response.status === 401 || response.status === 404)
        throw new BotSetupError("Telegram отклонил токен. Скопируйте его из @BotFather заново.", 400);
      if (response.status === 429) throw new BotSetupError("Telegram просит повторить проверку позже.", 429);
      const data = z.object({ok:z.literal(true),result:z.unknown()}).safeParse(await response.json());
      if (!response.ok || !data.success) throw new BotSetupError("Telegram не подтвердил данные бота.", 502);
      return data.data.result;
    } catch (e) {
      if (e instanceof BotSetupError) throw e;
      throw new BotSetupError(networkErrorMessage(e, "api.telegram.org"), 502);
    }
  };
  const bot = identity.safeParse(await call("getMe"));
  if (!bot.success || String(bot.data.id) !== token.split(":")[0])
    throw new BotSetupError("Проверьте имя и токен бота в @BotFather.", 400);
  const webhook = z.object({url:z.string()}).safeParse(await call("getWebhookInfo"));
  if (!webhook.success) throw new BotSetupError("Не удалось проверить подключение бота.", 502);
  if (webhook.data.url) throw new BotSetupError("Этот бот связан с другим сервисом через webhook. Создайте отдельного бота.");
  return {botId:String(bot.data.id), botUsername:bot.data.username};
}

async function admin(me: string, tx?: Transaction) {
  const query = (tx ?? db).select({role:user.role,banned:user.banned}).from(user).where(eq(user.id,me));
  const [actor] = tx ? await query.for("share") : await query;
  if (!actor || actor.banned || actor.role !== "admin") throw new BotSetupError("Нет доступа к настройке бота.", 403);
}

type GroupPerson = Pick<typeof directorGroupMember.$inferSelect,"groupKey"|"telegramId"|"name"|"username"|"bot"|"role">;
export function botState(me:string, settings: Settings["value"], heartbeat?:Record<string,unknown>, now = Date.now(), people: GroupPerson[] = []) {
  if (settings.enabled && settings.ownerId !== me)
    return {state:"other" as const, revision:null};
  const revision = settings.revision ?? null;
  if (!settings.enabled) return {state:"off" as const, revision};
  const fresh = !!revision && heartbeat?.revision === revision &&
    typeof heartbeat.at === "string" && Date.parse(heartbeat.at) >= now-90_000;
  const error = fresh && typeof heartbeat?.error === "string" && heartbeat.error
    ? "Бот не получает обновления. Проверьте подключение и убедитесь, что этот бот запущен только в одном месте."
    : undefined;
  const accounts = linkedAccounts(settings);
  const expires = settings.pairingExpiresAt;
  const inviting = Date.parse(expires ?? "") > now;
  return {
    revision, botUsername: settings.botUsername, online: fresh && !error, error,
    state: accounts.length ? "linked" as const : inviting ? "pending" as const : "expired" as const,
    pairingExpiresAt: inviting ? expires : undefined,
    accounts: accounts.map(a => ({key:a.key, name:a.name, suffix:a.telegramId.slice(-4), linkedAt:a.linkedAt})),
    full: accounts.length >= MAX_BOT_ACCOUNTS,
    groups: (settings.groups ?? []).map(g => ({key:g.key, title:g.title, state:g.state, admin:!!g.admin, left:!!g.left, size:g.size,
      // The owner asked for these IDs. Linked accounts above still show only the last digits.
      people: people.filter(p => p.groupKey === g.key).map(p => ({id:p.telegramId, name:p.name, username:p.username, bot:p.bot, role:p.role}))})),
  };
}

async function peopleOf(me: string, value: Settings["value"], tx?: Transaction): Promise<GroupPerson[]> {
  const keys = value.enabled && value.ownerId === me ? (value.groups ?? []).map(g => g.key) : [];
  if (!keys.length) return [];
  return (tx ?? db).select().from(directorGroupMember)
    .where(and(eq(directorGroupMember.createdBy,me),inArray(directorGroupMember.groupKey,keys)))
    .orderBy(asc(directorGroupMember.name)).limit(1000);
}

export async function readBotState(me: string) {
  await admin(me);
  const read = async (key: string) => {
    const [row] = await db.select({value:appSetting.value}).from(appSetting).where(eq(appSetting.key,key));
    return row?.value;
  };
  const [settings, heartbeat] = await Promise.all([read("directorBot"),read("directorBotRuntime")]);
  const value:Settings["value"] = {enabled:false,...settings};
  return botState(me,value,heartbeat,Date.now(),await peopleOf(me,value));
}

export function authorizeCommand(me: string, current: Settings["value"], cmd: Command) {
  if (current.enabled && current.ownerId !== me) throw new BotSetupError("Бот привязан к другому руководителю.", 403);
  if ((current.revision ?? null) !== cmd.revision || (cmd.op === "connect") === current.enabled)
    throw new BotSetupError("Настройки изменились. Обновите состояние бота.");
  if (cmd.op === "renew" && linkedAccounts(current).length >= MAX_BOT_ACCOUNTS)
    throw new BotSetupError("Подключено "+MAX_BOT_ACCOUNTS+" аккаунтов. Отключите лишний, чтобы добавить новый.");
  if (cmd.op === "unlink" && !linkedAccounts(current).some(a => a.key === cmd.account))
    throw new BotSetupError("Этот аккаунт уже отключён. Обновите состояние бота.");
  if (cmd.op === "group" && !current.groups?.some(g => g.key === cmd.group))
    throw new BotSetupError("Группа не найдена. Обновите состояние бота.");
}

export function pairing(me: string, bot: {botId:string;botUsername:string}, now = Date.now()) {
  return {
    value: {
      enabled:true, ownerId:me, ...bot,
      revision:randomUUID(), pairingExpiresAt:new Date(now+600_000).toISOString(),
    },
    code:randomBytes(24).toString("hex"),
  };
}

export async function configureBot(me:string, cmd:Command) {
  await admin(me);
  const current = await getSetting("directorBot");
  authorizeCommand(me, current.value, cmd);
  const token = cmd.op === "connect" ? cmd.token : current.secret.token;
  // Never hold a database lock while waiting for Telegram. A disconnect works offline.
  const bot = ["disconnect","unlink","group"].includes(cmd.op) ? null : await inspectBot(token ?? "",(await getSetting("telegram")).value.proxyUrl);
  return db.transaction(async tx => {
    await admin(me,tx);
    await lockBotSettings(tx);
    const latest = await getSetting("directorBot",tx);
    authorizeCommand(me,latest.value,cmd);
    if (cmd.op === "test") return {verified:true};
    const save = async (value:Settings["value"], secret:string|null) => {
      await tx.update(appSetting).set({value,secret,updatedBy:me,updatedAt:new Date()}).where(eq(appSetting.key,"directorBot"));
    };
    if (cmd.op === "disconnect") {
      const disabled = {enabled:false,revision:randomUUID()};
      await save(disabled,null);
      return {bot:botState(me,disabled)};
    }
    if (cmd.op === "group") {
      // Reading starts now. Messages sent before the owner's permission are not collected.
      const groups = latest.value.groups!.map(g => g.key !== cmd.group ? g : cmd.read
        ? {...g, state:"on" as const, since:g.state === "on" ? g.since : new Date().toISOString()} : {...g, state:"off" as const});
      const value = {...latest.value, groups};
      await tx.update(appSetting).set({value,updatedBy:me,updatedAt:new Date()}).where(eq(appSetting.key,"directorBot"));
      return {bot:botState(me,value,undefined,Date.now(),await peopleOf(me,value,tx))};
    }
    if (cmd.op === "unlink") {
      // The other accounts keep their revision, chats and update position. authorize() reads this list for every message.
      const value = {...latest.value, accounts:linkedAccounts(latest.value).filter(a => a.key !== cmd.account),
        telegramId:undefined, linkedAt:undefined};
      await tx.update(appSetting).set({value,updatedBy:me,updatedAt:new Date()}).where(eq(appSetting.key,"directorBot"));
      return {bot:botState(me,value,undefined,Date.now(),await peopleOf(me,value,tx))};
    }
    if (!bot || !token) throw new BotSetupError("Проверьте токен.");
    await checkBotIdentity(tx,"directorBot",token);
    const fresh = pairing(me,bot), code = fresh.code;
    // Adding an account must not interrupt the linked ones, so the running connection keeps its revision.
    const value = cmd.op === "renew" && linkedAccounts(latest.value).length
      ? {...latest.value, pairingExpiresAt:fresh.value.pairingExpiresAt}
      : cmd.op === "renew" ? {...fresh.value, groups:latest.value.groups} : fresh.value;
    await save(value,encryptSecret(JSON.stringify({token,pairingCode:code})));
    // Exactly one issuance. GET never returns an existing pairing code.
    return {bot:botState(me,value,undefined,Date.now(),await peopleOf(me,value,tx)),code};
  });
}
