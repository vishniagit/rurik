import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { cookies } from "next/headers";
import { Providers } from "@/components/app/providers";
import { APPEARANCE_COOKIE, parseAppearance } from "@/lib/appearance";

export const metadata: Metadata = {
  title: { default: "Рюрик", template: "%s · Рюрик" },
  description: "Клиенты, почта, документы и календарь команды в одном месте",
  applicationName: "Рюрик",
  appleWebApp: { capable: true, title: "Рюрик", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/icons/icon.svg", type: "image/svg+xml" }, { url: "/favicon.ico" }],
    apple: "/icons/apple-touch-icon.png",
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f9fb" },
    { media: "(prefers-color-scheme: dark)", color: "#111319" },
  ],
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const look = parseAppearance((await cookies()).get(APPEARANCE_COOKIE)?.value);
  return (
    <html
      lang="ru"
      suppressHydrationWarning
      className="h-full antialiased"
      data-accent={look.accent}
      data-radius={look.radius}
      data-density={look.density}
    >
      <body className="min-h-full">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
