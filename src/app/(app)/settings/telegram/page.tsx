import { activeUsers } from "@/server/crm";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { telegramAccount, user } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { whisperStatus } from "@/server/telegram/transcribe";
import { TelegramSettingsForm } from "./form";

export const metadata: Metadata = { title: "Настройки Telegram" };

export default async function TelegramSettingsPage() {
  await requireRole("admin");
  const [tg, linked] = await Promise.all([
    getSetting("telegram"),
    db.select({ name: user.name, username: telegramAccount.username, linkedAt: telegramAccount.linkedAt }).from(telegramAccount).innerJoin(user, eq(user.id, telegramAccount.userId)),
  ]);
  const models = (["base", "small", "medium"] as const).map((m) => ({ id: m, installed: whisperStatus(m).model }));
  return (
    <TelegramSettingsForm
      people={await activeUsers()}
      settings={{ manualGroupIds: tg.value.manualGroupIds, groupReaders:tg.value.groupReaders, groupVoice:tg.value.groupVoice, intakeEnabled: tg.value.intakeEnabled, intakeGroupIds: tg.value.intakeGroupIds, transcribeVoice: tg.value.transcribeVoice, voiceCommands: tg.value.voiceCommands, webLogin: tg.value.webLogin, whisperModel: tg.value.whisperModel, whisperDevice: tg.value.whisperDevice }}
      gpuAvailable={whisperStatus("small").gpuBinary}
      bot={tg.secret.token ? tg.value.botUsername ?? null : null}
      whisperBinary={whisperStatus("small").binary}
      models={models}
      linked={linked.map((l) => ({ ...l, linkedAt: l.linkedAt.toISOString() }))}
    />
  );
}
