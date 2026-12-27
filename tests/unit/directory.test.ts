import { describe, expect, it } from "vitest";
import { countDirectory, directoryLink, directoryPage, directoryStatus } from "@/lib/crm/directory";

const rows: Parameters<typeof countDirectory>[0] = [
  {segment:"internal", status:"active", n:501},
  {segment:"external", status:"active", n:1},
  {segment:"external", status:"lead", n:5},
  {segment:"unassigned", status:"paused", n:2},
  {segment:"external", status:"cold", n:3},
  {segment:"unassigned", status:"cold", n:4},
  {segment:"internal", status:"archived", n:9},
];

describe("Справочник контрагентов", () => {
  it("считает все рабочие карточки за пределами первой страницы", () => {
    expect(countDirectory(rows, {segment:"external"})).toEqual({
      counts:{all:509, internal:501, external:6, unassigned:2, cold:7}, total:6,
    });
  });
  it("отделяет текущую выдачу лидов от числа записей во вкладках", () => {
    const result = countDirectory(rows, {segment:"external", status:"cold"});
    expect(result.total).toBe(3);
    expect(result.counts).toEqual(countDirectory(rows, {}).counts);
  });
  it("сохраняет выбранный статус в рабочих группах, включая архив", () => {
    expect(countDirectory(rows, {status:"active"}).counts.external).toBe(1);
    expect(countDirectory(rows, {status:"archived"})).toEqual({
      counts:{all:9, internal:9, external:0, unassigned:0, cold:7}, total:9,
    });
  });
  it("обрабатывает пустую выдачу и удаление последней строки страницы", () => {
    expect(directoryPage("11", 501)).toEqual({page:11, pages:11, offset:500, total:501});
    expect(directoryPage("11", 500).page).toBe(10);
    expect(directoryPage("2", 0)).toEqual({page:1, pages:1, offset:0, total:0});
  });
  it("отклоняет посторонние статусы и некорректные номера страниц", () => {
    for (const raw of ["", "0", "-1", "3.5", "1e2", "9999999999", undefined])
      expect(directoryPage(raw, 501).offset).toBe(0);
    for (const raw of ["toString", "__proto__", "unknown", undefined])
      expect(directoryStatus(raw)).toBeUndefined();
  });
  it("сбрасывает страницу при смене группы, сохраняет буквальный запрос и тег", () => {
    const href = directoryLink("/clients","page=3&status=cold&tag=A%2BB", {
      q:"ООО & 5%", status:undefined, segment:"external",
    });
    const url = new URL(href, "http://localhost");
    expect(Object.fromEntries(url.searchParams)).toEqual({q:"ООО & 5%", tag:"A+B", segment:"external"});
    expect(directoryLink("/clients","page=2",{page:"1"})).toBe("/clients");
  });
});
