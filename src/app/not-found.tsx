import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";

export default function NotFound() {
  return (
    <main className="flex min-h-[60dvh] flex-col items-center justify-center gap-4 p-6 text-center">
      <LogoMark className="size-10" />
      <h1 className="text-xl font-semibold tracking-tight">Не найдено</h1>
      <p className="max-w-sm text-sm text-muted-foreground">Такой страницы нет, или у вас нет к ней доступа.</p>
      <Link href="/dashboard" className="text-sm font-medium text-primary hover:underline">На главную</Link>
    </main>
  );
}
