/**
 * Single-series bar charts (one hue = accent). Thin bars with rounded data ends anchored to the
 * baseline, 2px gaps, recessive grid, per-bar hover tooltip, and a table view for accessibility.
 */
type Datum = { label: string; value: number | null; display: string; hint?: string };

export function ColumnChart({ title, data, unit }: { title: string; data: Datum[]; unit?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value ?? 0));
  return (
    <figure className="grid gap-3">
      <div className="relative h-44" role="img" aria-label={`${title}: ${data.map((d) => `${d.label} — ${d.display}`).join("; ")}`}>
        <div aria-hidden className="absolute inset-0 grid grid-rows-4">
          {[0, 1, 2, 3].map((i) => <div key={i} className="border-t border-border/50" />)}
        </div>
        <div className="absolute inset-0 flex items-end gap-[2px] border-b border-border px-1">
          {data.map((d) => (
            <div key={d.label} className="group relative flex h-full flex-1 items-end justify-center">
              {d.value === null ? <span className="mb-1 text-[10px] text-muted-foreground">—</span> : d.value === 0 ? (
                <span className="absolute inset-0" aria-hidden />
              ) : (
                <div className="w-full max-w-10 rounded-t-[4px] bg-primary transition-opacity group-hover:opacity-80" style={{ height: `${Math.max(3, (d.value / max) * 100)}%` }} />
              )}
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md border bg-popover px-2 py-1 text-xs whitespace-nowrap text-popover-foreground shadow-md group-hover:block">
                <div className="font-medium">{d.label}</div>
                <div className="tabular">{d.display}{unit ? ` ${unit}` : ""}</div>
                {d.hint ? <div className="text-muted-foreground">{d.hint}</div> : null}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="flex gap-[2px] px-1 text-[11px] text-muted-foreground">
        {data.map((d) => <div key={d.label} className="flex-1 truncate text-center">{d.label}</div>)}
      </div>
      <TableView data={data} title={title} />
    </figure>
  );
}

export function BarList({ title, data }: { title: string; data: Datum[] }) {
  const max = Math.max(1, ...data.map((d) => d.value ?? 0));
  if (!data.length) return <p className="text-sm text-muted-foreground">Нет данных за период</p>;
  return (
    <figure className="grid gap-2" aria-label={title}>
      {data.map((d) => (
        <div key={d.label} className="group grid grid-cols-[minmax(6rem,10rem)_1fr_auto] items-center gap-3 text-sm" title={`${d.label}: ${d.display}`}>
          <span className="truncate">{d.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary group-hover:opacity-80" style={{ width: `${((d.value ?? 0) / max) * 100}%` }} /></span>
          <span className="text-right text-xs text-muted-foreground tabular">{d.display}</span>
        </div>
      ))}
    </figure>
  );
}

function TableView({ data, title }: { data: Datum[]; title: string }) {
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground">Таблица</summary>
      <table className="mt-2 w-full">
        <caption className="sr-only">{title}</caption>
        <tbody>{data.map((d) => <tr key={d.label} className="border-b last:border-0"><td className="py-1">{d.label}</td><td className="py-1 text-right tabular">{d.display}</td>{d.hint ? <td className="py-1 pl-3 text-right text-muted-foreground">{d.hint}</td> : null}</tr>)}</tbody>
      </table>
    </details>
  );
}
