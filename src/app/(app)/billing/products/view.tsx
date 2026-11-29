"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Archive, ArchiveRestore, Package, Plus, Trash2, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormDialog } from "@/components/crm/form-dialog";
import { SelectField, TextField } from "@/components/crm/fields";
import { formatRub, VAT_RATES, vatToValue, type VatRate } from "@/lib/billing/calc";
import { cn } from "@/lib/utils";
import { archiveProduct, deleteProduct, saveProduct } from "@/server/billing/actions";
import { SearchBox } from "../search-box";

type P = { id: string; name: string; sku: string | null; kind: "goods" | "service"; unit: string; price: string; vatRate: VatRate; description: string | null };

export function ProductsView({ rows, isAdmin, archived, q, defaultVat, servicesOnly }: { rows: P[]; isAdmin: boolean; archived: boolean; q: string; defaultVat: string; servicesOnly: boolean }) {
  const router = useRouter();
  const [edit, setEdit] = useState<P | "new" | null>(null);
  const [, start] = useTransition();
  const initial = edit === "new" ? null : edit;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => setEdit("new")}><Plus />{servicesOnly ? "Услуга" : "Товар или услуга"}</Button>
        <Link href={archived ? "/billing/products" : "/billing/products?archived=1"} className={cn("rounded-full border px-3 py-1 text-sm", archived ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")} aria-current={archived ? "true" : undefined}>
          Архив
        </Link>
        <SearchBox defaultValue={q} placeholder="Название или артикул" />
      </div>
      <Card className="py-0">
        <CardContent className="px-0">
          {rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">{archived ? "Архив пуст" : "Каталог пуст. Добавьте услуги — их можно будет выбирать в сделках и счетах."}</p>
          ) : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Каталог">
              <Table>
                <TableHeader><TableRow><TableHead>Наименование</TableHead><TableHead>Ед.</TableHead><TableHead className="text-right">Цена</TableHead><TableHead>НДС</TableHead><TableHead className="w-24" /></TableRow></TableHeader>
                <TableBody>
                  {rows.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>
                        <button type="button" className="flex items-center gap-2 text-left font-medium hover:underline" onClick={() => setEdit(p)}>
                          {p.kind === "goods" ? <Package className="size-4 text-muted-foreground" aria-label="Товар" /> : <Wrench className="size-4 text-muted-foreground" aria-label="Услуга" />}
                          {p.name}
                        </button>
                        {p.sku ? <span className="text-xs text-muted-foreground">арт. {p.sku}</span> : null}
                      </TableCell>
                      <TableCell>{p.unit}</TableCell>
                      <TableCell className="text-right tabular">{formatRub(Number(p.price))} ₽</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{VAT_RATES.find((r) => r.rate === p.vatRate)?.label}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="icon-sm" aria-label={archived ? "Вернуть из архива" : "В архив"} onClick={() => start(async () => { const r = await archiveProduct(p.id, archived); toast.success(r.message ?? ""); router.refresh(); })}>
                          {archived ? <ArchiveRestore /> : <Archive />}
                        </Button>
                        {isAdmin ? (
                          <Button variant="ghost" size="icon-sm" aria-label="Удалить" onClick={() => { if (confirm(`Удалить «${p.name}»?`)) start(async () => { await deleteProduct(p.id); router.refresh(); }); }}>
                            <Trash2 />
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <FormDialog
        open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={initial ? "Изменить" : servicesOnly ? "Новая услуга" : "Новый товар или услуга"}
        onSubmit={(fd) => saveProduct(initial?.id ?? null, fd)} onDone={() => router.refresh()}
      >
        {(e) => (
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <TextField className="sm:col-span-2" name="name" label="Наименование" defaultValue={initial?.name} error={e.name} required autoFocus />
            {servicesOnly ? <input type="hidden" name="kind" value={initial?.kind ?? "service"} /> : <SelectField name="kind" label="Тип" defaultValue={initial?.kind ?? "service"} options={[{ value: "service", label: "Услуга" }, { value: "goods", label: "Товар" }]} />}
            <TextField name="sku" label="Артикул" defaultValue={initial?.sku ?? ""} error={e.sku} />
            <TextField name="price" label="Цена, ₽ (с НДС)" inputMode="decimal" defaultValue={initial?.price ?? ""} error={e.price} required />
            <TextField name="unit" label="Единица" defaultValue={initial?.unit ?? (servicesOnly ? "усл." : "шт")} error={e.unit} required />
            <SelectField name="vatRate" label="НДС" defaultValue={initial ? vatToValue(initial.vatRate) : defaultVat} options={VAT_RATES.map((r) => ({ value: r.value, label: r.label }))} />
            <TextField className="sm:col-span-2" multiline name="description" label="Описание" defaultValue={initial?.description ?? ""} error={e.description} />
          </FieldGroup>
        )}
      </FormDialog>
    </div>
  );
}
