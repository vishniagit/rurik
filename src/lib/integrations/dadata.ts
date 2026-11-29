import "server-only";
import { PARTY_STATUS_LABELS } from "@/lib/crm/registry";
import { httpFetch, networkErrorMessage } from "./http";

const ROOT = () => process.env.DADATA_API_ROOT ?? "https://suggestions.dadata.ru/suggestions/api/4_1/rs";

export type PartyInfo = {
  kind: "company" | "person";
  name: string; legalName: string; inn: string; kpp: string | null; ogrn: string | null;
  address: string | null; director: string | null; directorPost: string | null; okved: string | null;
  status: string; statusLabel: string; active: boolean; liquidatedAt: string | null;
};
export type BankInfo = { name: string; bic: string; corrAccount: string | null };


type RawParty = {
  value: string;
  data: {
    type: "LEGAL" | "INDIVIDUAL"; inn: string; kpp?: string | null; ogrn?: string | null; okved?: string | null;
    name?: { short_with_opf?: string | null; full_with_opf?: string | null; short?: string | null };
    address?: { value?: string | null; unrestricted_value?: string | null } | null;
    management?: { name?: string | null; post?: string | null } | null;
    fio?: { surname?: string; name?: string; patronymic?: string } | null;
    state?: { status?: string; liquidation_date?: number | null } | null;
  };
};

async function call<T>(path: string, apiKey: string, body: object): Promise<T> {
  const res = await httpFetch(`${ROOT()}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", authorization: `Token ${apiKey}` },
    body: JSON.stringify(body),
  }, { timeoutMs: 6_000 });
  if (res.status === 401 || res.status === 403) throw new DadataError("DaData не принял ключ. Проверьте его в личном кабинете dadata.ru.");
  if (res.status === 429) throw new DadataError("Превышен дневной лимит DaData");
  if (!res.ok) throw new DadataError(`DaData ответил ошибкой ${res.status}`);
  return (await res.json()) as T;
}

export class DadataError extends Error {}

export function normalizeParty(p: RawParty): PartyInfo {
  const d = p.data;
  const person = d.type === "INDIVIDUAL";
  const status = d.state?.status ?? "ACTIVE";
  const fio = d.fio ? [d.fio.surname, d.fio.name, d.fio.patronymic].filter(Boolean).join(" ") : null;
  return {
    kind: "company",
    name: d.name?.short_with_opf || p.value,
    legalName: d.name?.full_with_opf || p.value,
    inn: d.inn, kpp: person ? null : d.kpp ?? null, ogrn: d.ogrn ?? null,
    address: d.address?.unrestricted_value || d.address?.value || null,
    director: person ? fio : d.management?.name ?? null,
    directorPost: person ? "Индивидуальный предприниматель" : d.management?.post ?? null,
    okved: d.okved ?? null,
    status, statusLabel: PARTY_STATUS_LABELS[status] ?? status, active: status === "ACTIVE",
    liquidatedAt: d.state?.liquidation_date ? new Date(d.state.liquidation_date).toISOString().slice(0, 10) : null,
  };
}

/** Company / sole trader by ИНН (or ОГРН). Head office first when there are branches. */
export async function findParty(query: string, apiKey: string): Promise<PartyInfo | null> {
  const r = await call<{ suggestions: RawParty[] }>("/findById/party", apiKey, { query, count: 5, branch_type: "MAIN" });
  const s = r.suggestions[0];
  return s ? normalizeParty(s) : null;
}

export async function findBank(bic: string, apiKey: string): Promise<BankInfo | null> {
  const r = await call<{ suggestions: { value: string; data: { bic: string; correspondent_account?: string | null; name?: { payment?: string | null } } }[] }>(
    "/findById/bank", apiKey, { query: bic },
  );
  const s = r.suggestions[0];
  return s ? { name: s.data.name?.payment || s.value, bic: s.data.bic, corrAccount: s.data.correspondent_account ?? null } : null;
}

export async function checkDadata(apiKey: string) {
  try {
    const p = await findParty("7707083893", apiKey);
    return p ? { ok: true, message: `Ключ работает: найдено «${p.name}»` } : { ok: false, message: "DaData не вернул данные" };
  } catch (e) {
    if (e instanceof DadataError) return { ok: false, message: e.message };
    return { ok: false, message: networkErrorMessage(e, "dadata.ru") };
  }
}
