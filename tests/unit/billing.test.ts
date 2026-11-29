import { describe, expect, it } from "vitest";
import { amountInWords, calcLine, calcTotals, invoiceState, numberInWords, paymentQrString, vatLine } from "@/lib/billing/calc";
import { decodeStatement, incoming, invoiceNumbersIn, parseStatement } from "@/lib/billing/bank1c";

describe("billing math", () => {
  it("extracts VAT included in the price and rounds to kopecks", () => {
    const l = calcLine({ name: "Услуга", unit: "ч", qty: 3, price: 1000, vatRate: 22 });
    expect(l.amount).toBe(3000);
    expect(l.vat).toBe(540.98);
    const t = calcTotals([
      { name: "a", unit: "шт", qty: 2, price: 99.99, vatRate: 22 },
      { name: "b", unit: "шт", qty: 1, price: 10, discountPct: 10, vatRate: 22 },
    ]);
    expect(t.total).toBe(208.98);
    expect(t.vat).toBe(37.68);
    expect(vatLine(t.rates, t.vat)).toBe("В том числе НДС 22%: 37,68");
    expect(vatLine([null], 0)).toBe("Без НДС");
  });

  it("writes amounts in words like an invoice", () => {
    expect(amountInWords(0)).toBe("Ноль рублей 00 копеек");
    expect(amountInWords(1)).toBe("Один рубль 00 копеек");
    expect(amountInWords(21.5)).toBe("Двадцать один рубль 50 копеек");
    expect(amountInWords(1234567.02)).toBe("Один миллион двести тридцать четыре тысячи пятьсот шестьдесят семь рублей 02 копейки");
    expect(numberInWords(2000)).toBe("две тысячи");
    expect(numberInWords(11_000)).toBe("одиннадцать тысяч");
    expect(amountInWords(112)).toBe("Сто двенадцать рублей 00 копеек");
  });

  it("builds the ГОСТ Р 56042 payment string and refuses incomplete requisites", () => {
    const payee = { name: "ООО «Рюрик»", account: "40702810900000000001", bankName: "АО «Банк»", bic: "044525225", corrAccount: "30101810400000000225", inn: "7700000000", kpp: "770001001" };
    const s = paymentQrString(payee, 1234.5, "Оплата по счёту № 7 | срочно");
    expect(s).toBe("ST00012|Name=ООО «Рюрик»|PersonalAcc=40702810900000000001|BankName=АО «Банк»|BIC=044525225|CorrespAcc=30101810400000000225|Sum=123450|Purpose=Оплата по счёту № 7 срочно|PayeeINN=7700000000|KPP=770001001");
    expect(paymentQrString({ ...payee, account: "123" }, 1, "x")).toBeNull();
  });

  it("derives «просрочен» from the due date", () => {
    expect(invoiceState({ kind: "invoice", status: "sent", dueDate: "2026-01-01", total: 10, paidTotal: 0 }, "2026-01-02")).toBe("overdue");
    expect(invoiceState({ kind: "invoice", status: "partial", dueDate: "2026-01-05", total: 10, paidTotal: 5 }, "2026-01-02")).toBe("partial");
    expect(invoiceState({ kind: "invoice", status: "paid", dueDate: "2026-01-01", total: 10, paidTotal: 10 }, "2026-02-01")).toBe("paid");
  });
});

const STATEMENT = `1CClientBankExchange
ВерсияФормата=1.03
Кодировка=Windows
ДатаНачала=01.12.2026
ДатаКонца=02.12.2026
РасчСчет=40702810900000000001
СекцияРасчСчет
РасчСчет=40702810900000000001
КонецРасчСчет
СекцияДокумент=Платежное поручение
Номер=512
Дата=01.12.2026
Сумма=15000.50
ПлательщикСчет=40702810100000000777
Плательщик1=ООО "Ромашка"
ПлательщикИНН=7701234567
ПолучательСчет=40702810900000000001
ПолучательИНН=7700000000
НазначениеПлатежа=Оплата по счету № 15 от 28.11.2026, в т.ч. НДС 22%
ДатаПоступило=01.12.2026
КонецДокумента
СекцияДокумент=Платежное поручение
Номер=88
Дата=02.12.2026
Сумма=999.00
ПлательщикСчет=40702810900000000001
ПолучательСчет=40702810500000000555
НазначениеПлатежа=Оплата аренды
КонецДокумента
КонецФайла
`;

describe("1C bank statement", () => {
  it("decodes windows-1251 and keeps only incoming payments", () => {
    const cp = new Uint8Array([...STATEMENT].map((ch) => {
      const c = ch.charCodeAt(0);
      if (c < 128) return c;
      if (c === 0x401) return 0xa8; if (c === 0x451) return 0xb8; if (c === 0x2116) return 0xb9;
      return c - 0x410 + 0xc0;
    }));
    const st = parseStatement(decodeStatement(cp));
    expect(st.accounts).toEqual(["40702810900000000001"]);
    expect(st.docs).toHaveLength(2);
    const inc = incoming(st, { accounts: [], inn: null });
    expect(inc).toHaveLength(1);
    expect(inc[0]).toMatchObject({ number: "512", date: "2026-12-01", amount: 15000.5, payerInn: "7701234567", payerName: 'ООО "Ромашка"' });
  });

  it("finds invoice numbers in payment purposes", () => {
    expect(invoiceNumbersIn("Оплата по счету № 15 от 28.11.2026")).toEqual(["15"]);
    expect(invoiceNumbersIn("опл. по сч.№КП-3 и сч 27")).toEqual(["КП-3", "27"]);
    expect(invoiceNumbersIn("Оплата аренды за ноябрь")).toEqual([]);
    expect(invoiceNumbersIn("Возврат, расчет 5, р/сч 40702810900000000001")).toEqual([]);
  });

  it("rejects files that aren't 1C statements", () => {
    expect(() => decodeStatement(new TextEncoder().encode("hello"))).toThrow(/1С/);
  });
});
