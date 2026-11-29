import { requireUser } from "@/lib/auth/session";
import { BillingTabs } from "./tabs";

export default async function BillingLayout({ children }: LayoutProps<"/billing">) {
  await requireUser();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <BillingTabs />
      {children}
    </div>
  );
}
