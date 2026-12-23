import type { Metadata } from "next";
import { DayWorkspace } from "./workspace";

export const metadata: Metadata = { title: "Мой день" };

export default function DayPage() {
  return <DayWorkspace />;
}
