import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { describeCustom } from "@/server/custom-fields";

/** Card with the filled admin-defined fields; renders nothing when there are none. */
export async function CustomValues({ entity, values }: { entity: "client" | "deal"; values: Record<string, string> }) {
  const rows = await describeCustom(entity, values);
  if (!rows.length) return null;
  return (
    <Card className="gap-3" data-testid="custom-values">
      <CardHeader><CardTitle className="text-sm">Дополнительно</CardTitle></CardHeader>
      <CardContent>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          {rows.map((r) => <div key={r.label} className="contents"><dt className="text-muted-foreground">{r.label}</dt><dd className="break-words">{r.value}</dd></div>)}
        </dl>
      </CardContent>
    </Card>
  );
}
