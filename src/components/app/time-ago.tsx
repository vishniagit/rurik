"use client";

import { formatAgo, formatDateTime } from "@/lib/format";

/** Relative time that tolerates the server/client clock gap (no hydration error). */
export function TimeAgo({ date, className }: { date: string | Date; className?: string }) {
  return (
    <time dateTime={new Date(date).toISOString()} title={formatDateTime(date)} className={className} suppressHydrationWarning>
      {formatAgo(date)}
    </time>
  );
}
