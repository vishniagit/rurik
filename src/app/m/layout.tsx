import {directorOnly} from "@/lib/portal.mjs";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { buildId } from "@/lib/build-id";
import { activeUsers, clientOptions } from "@/server/crm";
import { VersionWatch } from "@/components/app/version-watch";
import { CaptureProvider } from "./capture";
import { Shell } from "./shell";
import { TelegramBridge } from "./telegram-bridge";
import { MPromptHost } from "./prompt-host";
import "./leader.css";

export const metadata: Metadata = {
  title: { default: "Руководитель", template: "%s · Руководитель" },
  // «На главный экран» from here installs the leader app (opens on «Сегодня»), not the full Рюрик.
  manifest: "/leader.webmanifest",
  appleWebApp: { capable: true, title: "Руководитель", statusBarStyle: "default" },
};

/**
 * «Рюрик · Руководитель»: the head of the firm's phone app on the same data as Рюрик (no copy, no sync to break).
 * Administrators only for now. Every read goes through the usual scoped queries.
 */
export default async function LeaderLayout({ children }: LayoutProps<"/m">) {
  const me = await requireUser();
  if (me.role !== "admin") redirect("/dashboard");
  if (me.directorViewer) return <div className="dm-app">{children}<VersionWatch build={buildId()} /></div>;
  const [users, clients] = await Promise.all([activeUsers(), directorOnly()?[]:clientOptions()]);
  return (
    <div className="dm-app">
      <CaptureProvider meId={me.id} users={users.map(({id,name})=>({id,name}))} clients={clients}>
        {children}
      </CaptureProvider>
      <Shell separate={directorOnly()} meId={me.id} users={users.map((u) => ({ id: u.id, name: u.name }))} clients={clients} canEdit />
      <VersionWatch build={buildId()} />
      {!directorOnly() && <TelegramBridge />}
      <MPromptHost />
    </div>
  );
}
