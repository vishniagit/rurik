import { cookies } from "next/headers";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app/app-sidebar";
import { Topbar } from "@/components/app/topbar";
import { MobileNav } from "@/components/app/mobile-nav";
import { ForbiddenNotice } from "@/components/app/forbidden-notice";
import { VersionWatch } from "@/components/app/version-watch";
import { PromptHost } from "@/components/app/prompt-host";
import { buildId } from "@/lib/build-id";
import { OfflineBanner } from "@/components/app/offline-banner";
import { requireUser } from "@/lib/auth/session";
import { navCounts } from "@/server/dashboard";
import { aiReady } from "@/server/ai/ready";
import { AiProvider } from "@/components/app/ai-context";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const sidebarOpen = (await cookies()).get("sidebar_state")?.value !== "false";
  const [counts, ai] = await Promise.all([navCounts(user.id, user.role), aiReady()]);
  // Sections that make no sense while AI is off are not shown at all.
  const hidden = ai.assistant ? [] : ["/assistant"];

  return (
    <AiProvider on={ai.on}>
    <SidebarProvider defaultOpen={sidebarOpen}>
      <AppSidebar user={user} counts={counts} hidden={hidden} />
      <SidebarInset className="min-w-0">
        <OfflineBanner />
        <Topbar user={user} hidden={hidden} />
        <main id="main" className="flex flex-1 flex-col px-4 pt-5 pb-28 sm:px-6 lg:px-8 lg:pb-10">
          {children}
        </main>
      </SidebarInset>
      <MobileNav counts={counts} hidden={hidden} />
      <ForbiddenNotice />
      <VersionWatch build={buildId()} />
      <PromptHost />
    </SidebarProvider>
    </AiProvider>
  );
}
