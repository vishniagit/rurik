import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { RetryButton } from "./retry-button";

export const metadata: Metadata = { title: "Нет соединения" };

export default function OfflinePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 p-6 text-center">
      <LogoMark className="size-12" />
      <div className="flex flex-col items-center gap-2">
        <WifiOff className="size-6 text-muted-foreground" aria-hidden />
        <h1 className="text-xl font-semibold tracking-tight">Нет соединения</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          Рюрик доступен только через VPN. Проверьте, что подключение WireGuard включено, и попробуйте снова.
        </p>
      </div>
      <RetryButton />
    </main>
  );
}
