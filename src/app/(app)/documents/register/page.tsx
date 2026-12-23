import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { registerData } from "@/server/documents/register";
import { Register } from "@/components/documents/register";
import { PageHeader } from "@/components/app/page-header";

export const metadata={title:"Документы и оплаты"};

export default async function Page({searchParams}:PageProps<"/documents/register">) {
  const me=await requireUser();
  const data=await registerData(me,await searchParams);
  return <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
    <PageHeader title="Документы и оплаты" description="Входящие контрагентов, согласование и график платежей"
      actions={<Link href="/documents" className="text-sm font-medium text-primary">Файловый архив →</Link>}/>
    <Register data={data} role={me.role}/>
  </div>;
}
