import type { LucideIcon } from "lucide-react";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { PageHeader } from "./page-header";

export function SectionPlaceholder({
  title, description, icon: Icon, emptyTitle, emptyText, stage,
}: {
  title: string; description: string; icon: LucideIcon; emptyTitle: string; emptyText: string; stage: string;
}) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6">
      <PageHeader title={title} description={description} />
      <Empty className="min-h-[50vh] border bg-card/50">
        <EmptyHeader>
          <EmptyMedia variant="icon" className="size-12 rounded-2xl bg-accent text-accent-foreground [&_svg]:size-6">
            <Icon />
          </EmptyMedia>
          <EmptyTitle className="text-base">{emptyTitle}</EmptyTitle>
          <EmptyDescription>{emptyText}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <span className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground">Появится на этапе {stage}</span>
        </EmptyContent>
      </Empty>
    </div>
  );
}
