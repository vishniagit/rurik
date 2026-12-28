import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { observedOwners } from "@/server/director/observe";
import { dayKey } from "../dates";
import { Observer } from "../director/observer";

export const metadata: Metadata = { title: "Просмотр кабинета" };

export default async function ObservePage() {
  const me = await requireUser();
  const owners = me.role === "admin" ? await observedOwners(me.id) : [];
  if (!owners.length) redirect("/m");
  return <main className="dm-day-workspace" id="main"><Observer owners={owners} today={dayKey(new Date())} /></main>;
}
