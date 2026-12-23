import { LEADER_FOCUS } from "../mode";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireRole } from "@/lib/auth/session";
import { registerData } from "@/server/documents/register";
import { Register } from "@/components/documents/register";
import { Screen } from "../ui";

export const metadata={title:"Документы"};
export default async function Page({searchParams}:PageProps<"/m/documents">) {
  if (LEADER_FOCUS) redirect("/m");
  const me=await requireRole("admin");
  const data=await registerData(me,await searchParams);
  return <Screen title="Документы" top={<Link href="/m" className="inline-flex items-center gap-1"><ChevronLeft size={18}/>Сегодня</Link>}>
    <Register data={data} role={me.role} leader/>
  </Screen>;
}
