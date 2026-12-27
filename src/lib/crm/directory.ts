import { CLIENT_STATUSES, type ClientStatus, type Segment } from "./constants";

export const DIRECTORY_SIZE = 50;

export function directoryStatus(value?: string): ClientStatus | undefined {
  return value && Object.hasOwn(CLIENT_STATUSES, value) ? value as ClientStatus : undefined;
}

export function directoryPage(raw: string | undefined, total: number) {
  const requested = raw && /^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : 1;
  const pages = Math.max(1, Math.ceil(total / DIRECTORY_SIZE));
  const page = Math.min(requested, pages);
  return { page, pages, total, offset: (page - 1) * DIRECTORY_SIZE };
}

export type DirectoryCounts = Record<Segment | "all" | "cold", number>;

/** Counts correspond to the destination of each tab, even from a filtered cold list. */
export function countDirectory(
  rows: {segment: Segment; status: ClientStatus; n: number}[],
  selected: {segment?: Segment; status?: string},
) {
  const counts: DirectoryCounts = { all:0, internal:0, external:0, unassigned:0, cold:0 };
  const status = directoryStatus(selected.status);
  let total = 0;
  for (const row of rows) {
    const working = row.status !== "archived" && row.status !== "cold";
    if (row.status === "cold") counts.cold += row.n;
    if (status && status !== "cold" ? row.status === status : working) {
      counts.all += row.n;
      counts[row.segment] += row.n;
    }
    if ((!selected.segment || selected.segment === row.segment) && (status ? row.status === status : working)) {
      total += row.n;
    }
  }
  return { counts, total };
}

export function directoryLink(path: string, search: string, changes: Record<string, string | undefined>) {
  const params = new URLSearchParams(search);
  params.delete("page");
  for (const [key, value] of Object.entries(changes)) {
    if (!value || (key === "page" && value === "1")) params.delete(key);
    else params.set(key, value);
  }
  return path + (params.size ? "?" + params.toString() : "");
}
