import { describe, expect, it } from "vitest";
import { matchClients, type KnownClient } from "@/server/documents/match";

const c = (id: string, over: Partial<KnownClient>): KnownClient => ({ id, names: [], inn: null, emails: [], domains: [], phones: [], ...over });
const vega = c("vega", { names: ["ООО «Вега»", "Вега Консалт"], inn: "7701234567", emails: ["ivan@vega.ru"], domains: ["vega.ru"], phones: ["+7 (900) 111-22-33"] });
const roma = c("roma", { names: ["ООО «Ромашка»"], inn: "7709876543" });
const all = [vega, roma];
const own = { inn: "7700000000", email: "info@firma.ru", phone: "+7 900 000-00-00", name: "ООО Фирма" };

describe("чей это файл", () => {
  it("ИНН, почта, телефон и название в имени файла — надёжные признаки", () => {
    expect(matchClients("Реквизиты: ИНН 7701234567", "scan.pdf", all, own).sure?.id).toBe("vega");
    expect(matchClients("Пишите на Ivan@Vega.ru", "scan.pdf", all, own).sure?.id).toBe("vega");
    expect(matchClients("тел. 8 900 111 22 33", "scan.pdf", all, own).sure?.id).toBe("vega");
    expect(matchClients("без реквизитов", "Договор_Ромашка.pdf", all, own).sure?.id).toBe("roma");
  });
  it("одно упоминание в тексте — только подсказка", () => {
    const r = matchClients("обсуждали опыт Ромашка и другие примеры", "notes.txt", all, own);
    expect(r.sure).toBeNull();
    expect(r.candidates[0].id).toBe("roma");
  });
  it("двое с надёжными признаками — решает человек", () => {
    const r = matchClients("ИНН 7701234567 и ИНН 7709876543", "акт.pdf", all, own);
    expect(r.sure).toBeNull();
    expect(r.candidates.map((x) => x.id).sort()).toEqual(["roma", "vega"]);
  });
  it("короткое или составное название не привязывает само", () => {
    const alfa = c("alfa", { names: ["Альфа"] });
    expect(matchClients("", "Альфа-Банк выписка.pdf", [alfa], own).candidates).toEqual([]);
    const r = matchClients("", "Альфа отчет.pdf", [alfa], own);
    expect(r.sure).toBeNull();
    expect(r.candidates[0].id).toBe("alfa");
  });
  it("свои реквизиты и части чисел не считаются", () => {
    expect(matchClients("ИНН 7700000000, info@firma.ru, +7 900 000-00-00", "a.pdf", all, own).candidates).toEqual([]);
    expect(matchClients("счёт 407028107701234567000", "a.pdf", all, own).candidates).toEqual([]);
    expect(matchClients("Ромашкавый чай", "a.pdf", all, own).candidates).toEqual([]);
  });
});
