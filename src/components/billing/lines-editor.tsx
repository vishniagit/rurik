"use client";

import { useId } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { calcTotals, formatRub, VAT_RATES, vatFromValue, vatLine, vatToValue, type VatRate } from "@/lib/billing/calc";

export type EditLine = { key: string; productId: string | null; name: string; unit: string; qty: string; price: string; discountPct: string; vatRate: VatRate };
export type ProductOption = { id: string; name: string; unit: string; price: string; vatRate: VatRate };

const num = (s: string) => Number(String(s).replace(/\s/g, "").replace(",", ".")) || 0;
export const newLine = (vatRate: VatRate): EditLine => ({ key: crypto.randomUUID(), productId: null, name: "", unit: "шт", qty: "1", price: "", discountPct: "0", vatRate });
export const toPayload = (lines: EditLine[]) =>
  lines.filter((l) => l.name.trim()).map((l) => ({ productId: l.productId, name: l.name.trim(), unit: l.unit.trim() || "шт", qty: num(l.qty) || 1, price: num(l.price), discountPct: num(l.discountPct), vatRate: vatToValue(l.vatRate) }));

/** Editable list of goods/services with live totals («в т. ч. НДС»). */
export function LinesEditor({ lines, onChange, products, defaultVat }: { lines: EditLine[]; onChange: (l: EditLine[]) => void; products: ProductOption[]; defaultVat: VatRate }) {
  const listId = useId();
  const set = (key: string, patch: Partial<EditLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const totals = calcTotals(lines.filter((l) => l.name.trim()).map((l) => ({ name: l.name, unit: l.unit, qty: num(l.qty), price: num(l.price), discountPct: num(l.discountPct), vatRate: l.vatRate })));
  return (
    <div className="grid gap-2">
      <datalist id={listId}>{products.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      <div className="hidden grid-cols-[1fr_5rem_4.5rem_7rem_4.5rem_7rem_2rem] gap-2 px-1 text-xs text-muted-foreground md:grid" aria-hidden>
        <span>Наименование</span><span>Кол-во</span><span>Ед.</span><span>Цена, ₽</span><span>Скидка %</span><span>НДС</span><span />
      </div>
      {lines.map((l, i) => (
        <div key={l.key} className="grid grid-cols-2 gap-2 rounded-lg border p-2 md:grid-cols-[1fr_5rem_4.5rem_7rem_4.5rem_7rem_2rem] md:border-0 md:p-0" data-testid="line-row">
          <Input
            className="col-span-2 md:col-span-1" list={listId} value={l.name} placeholder="Товар или услуга" aria-label={`Позиция ${i + 1}: наименование`}
            onChange={(e) => {
              const p = products.find((x) => x.name === e.target.value);
              set(l.key, p ? { name: p.name, productId: p.id, unit: p.unit, price: p.price, vatRate: p.vatRate } : { name: e.target.value, productId: null });
            }}
          />
          <Input inputMode="decimal" value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })} aria-label={`Позиция ${i + 1}: количество`} />
          <Input value={l.unit} onChange={(e) => set(l.key, { unit: e.target.value })} aria-label={`Позиция ${i + 1}: единица`} />
          <Input inputMode="decimal" value={l.price} onChange={(e) => set(l.key, { price: e.target.value })} aria-label={`Позиция ${i + 1}: цена`} className="tabular" />
          <Input inputMode="decimal" value={l.discountPct} onChange={(e) => set(l.key, { discountPct: e.target.value })} aria-label={`Позиция ${i + 1}: скидка, %`} />
          <select
            className="h-9 rounded-md border bg-transparent px-2 text-sm dark:bg-input/30" value={vatToValue(l.vatRate)} aria-label={`Позиция ${i + 1}: НДС`}
            onChange={(e) => set(l.key, { vatRate: vatFromValue(e.target.value) })}
          >
            {VAT_RATES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          <Button type="button" variant="ghost" size="icon" aria-label={`Удалить позицию ${i + 1}`} onClick={() => onChange(lines.filter((x) => x.key !== l.key))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-start justify-between gap-3 pt-1">
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...lines, newLine(defaultVat)])}><Plus />Позиция</Button>
        <div className="text-right text-sm tabular" data-testid="lines-total">
          <div className="font-semibold">Итого: {formatRub(totals.total)} ₽</div>
          <div className="text-xs text-muted-foreground">{vatLine(totals.rates, totals.vat)}{totals.vat ? " ₽" : ""}</div>
        </div>
      </div>
    </div>
  );
}
