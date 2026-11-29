import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { maskSecret } from "@/lib/secrets";
import { AI_MODELS } from "@/lib/integrations/anthropic";
import { AiCard, ClientBotCard, DadataCard, DomainCard, TelegramCard } from "./integration-cards";

export const metadata: Metadata = { title: "Подключения" };

export default async function IntegrationsPage() {
  await requireRole("admin");
  const [ai, tg, domain, dd, cb] = await Promise.all([getSetting("ai"), getSetting("telegram"), getSetting("domain"), getSetting("dadata"), getSetting("clientBot")]);
  const appUrl = process.env.APP_URL ?? "";

  return (
    <div className="grid gap-4">
      <AiCard
        models={AI_MODELS.map((m) => ({ id: m.id, label: m.label }))}
        model={ai.value.model}
        proxyUrl={ai.value.proxyUrl ?? ""}
        maskedKey={maskSecret(ai.secret.apiKey)}
        status={ai.value.lastCheck}
      />
      <TelegramCard
        proxyUrl={tg.value.proxyUrl ?? ""}
        maskedToken={maskSecret(tg.secret.token)}
        botUsername={tg.value.botUsername ?? null}
        status={tg.value.lastCheck}
      />
      <ClientBotCard maskedToken={maskSecret(cb.secret.token)} botUsername={cb.value.botUsername ?? null} status={cb.value.lastCheck}
        value={{ enabled: cb.value.enabled, askPhone: cb.value.askPhone, greeting: cb.value.greeting, offHoursReply: cb.value.offHoursReply }} />
      <DadataCard maskedKey={maskSecret(dd.secret.apiKey)} autoEnrich={dd.value.autoEnrich} status={dd.value.lastCheck} />
      <DomainCard
        domain={domain.value.domain ?? ""}
        targetIp={domain.value.targetIp ?? "10.77.0.14"}
        maskedToken={maskSecret(domain.secret.cloudflareToken)}
        status={domain.value.lastCheck}
        applied={!!domain.value.appliedAt}
        httpsActive={!!domain.value.domain && appUrl === `https://${domain.value.domain}`}
      />
    </div>
  );
}
