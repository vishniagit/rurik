/**
 * Builds the default DOCX templates for billing documents (quote, invoice, act, contract):
 *   pnpm tsx scripts/build-doc-templates.ts
 * Output: assets/doc-templates/*.docx — committed; owners can download one, edit it in Word and upload their own.
 * Fields use {{…}} tags; table rows repeat with {{#позиции}} … {{/позиции}}.
 * Pictures are replaced by alt-text name: logo, qr, stamp, sign.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import {
  AlignmentType, BorderStyle, Document, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType,
  type IBorderOptions, type ParagraphChild,
} from "docx";

const OUT = join(process.cwd(), "assets", "doc-templates");
const FONT = "Arial";
const NONE: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const LINE: IBorderOptions = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
const noBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE };
const allBorders = { top: LINE, bottom: LINE, left: LINE, right: LINE };

let placeholder: Buffer;

const t = (text: string, o: { bold?: boolean; size?: number; italics?: boolean } = {}) =>
  new TextRun({ text, bold: o.bold, italics: o.italics, size: o.size ?? 18, font: FONT });
const p = (children: ParagraphChild[] | string, o: { align?: (typeof AlignmentType)[keyof typeof AlignmentType]; after?: number; before?: number; bold?: boolean; size?: number } = {}) =>
  new Paragraph({
    children: typeof children === "string" ? [t(children, { bold: o.bold, size: o.size })] : children,
    alignment: o.align, spacing: { after: o.after ?? 60, before: o.before ?? 0 },
  });
const img = (name: "logo" | "qr" | "stamp" | "sign", w: number, h: number) =>
  new ImageRun({ type: "png", data: placeholder, transformation: { width: w, height: h }, altText: { name, description: name, title: name } });
const cell = (children: Paragraph[] | string, o: { width?: number; borders?: typeof allBorders; span?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; bold?: boolean; vAlign?: (typeof VerticalAlign)[keyof typeof VerticalAlign] } = {}) =>
  new TableCell({
    children: typeof children === "string" ? [p(children, { align: o.align, after: 0, bold: o.bold })] : children,
    width: o.width ? { size: o.width, type: WidthType.PERCENTAGE } : undefined,
    borders: o.borders ?? allBorders, columnSpan: o.span, verticalAlign: o.vAlign as never,
    margins: { top: 40, bottom: 40, left: 80, right: 80 },
  });
const table = (rows: TableRow[], widths?: number[]) =>
  new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: widths });

function itemsTable(withVat = true) {
  const head = ["№", "Наименование услуг", "Кол-во", "Ед.", "Цена", "Сумма"];
  const widths = [5, 49, 10, 8, 14, 14];
  return table([
    new TableRow({ tableHeader: true, children: head.map((h, i) => cell(h, { width: widths[i], bold: true, align: AlignmentType.CENTER })) }),
    new TableRow({
      children: [
        cell("{{#позиции}}{{№}}", { align: AlignmentType.CENTER }), cell("{{наименование}}"), cell("{{кол_во}}", { align: AlignmentType.RIGHT }),
        cell("{{ед}}", { align: AlignmentType.CENTER }), cell("{{цена}}", { align: AlignmentType.RIGHT }), cell("{{сумма}}{{/позиции}}", { align: AlignmentType.RIGHT }),
      ],
    }),
    ...(withVat ? [] : []),
  ]);
}

function totalsBlock(label = "Всего к оплате:") {
  const row = (a: string, b: string) => new TableRow({ children: [cell(a, { borders: noBorders, align: AlignmentType.RIGHT, bold: true, width: 80 }), cell(b, { borders: noBorders, align: AlignmentType.RIGHT, bold: true, width: 20 })] });
  return table([row("Итого:", "{{итого}}"), row("{{ндс_строка}}", ""), row(label, "{{всего}}")]);
}

function partiesBlock(supplierLabel: string, buyerLabel: string) {
  return table([
    new TableRow({ children: [cell(supplierLabel, { borders: noBorders, width: 18 }), cell([p([t("{{поставщик.полное_название}}, ИНН {{поставщик.инн}}{{#поставщик.кпп}}, КПП {{поставщик.кпп}}{{/поставщик.кпп}}, {{поставщик.адрес}}", { bold: true })], { after: 0 })], { borders: noBorders, width: 82 })] }),
    new TableRow({ children: [cell(buyerLabel, { borders: noBorders, width: 18 }), cell([p([t("{{клиент.полное_название}}{{#клиент.инн}}, ИНН {{клиент.инн}}{{/клиент.инн}}{{#клиент.кпп}}, КПП {{клиент.кпп}}{{/клиент.кпп}}{{#клиент.адрес}}, {{клиент.адрес}}{{/клиент.адрес}}", { bold: true })], { after: 0 })], { borders: noBorders, width: 82 })] }),
  ]);
}

function header() {
  return table([
    new TableRow({
      children: [
        cell([p([img("logo", 150, 50)], { after: 0 })], { borders: noBorders, width: 40 }),
        cell([p([t("{{поставщик.название}}", { bold: true })], { align: AlignmentType.RIGHT, after: 0 }), p("{{поставщик.телефон}} {{поставщик.email}} {{поставщик.сайт}}", { align: AlignmentType.RIGHT, after: 0 })], { borders: noBorders, width: 60 }),
      ],
    }),
  ]);
}

function signatures(left: string, right: string | null) {
  const sign = (role: string, name: string, withImages: boolean) => [
    p([t(`${role} `), ...(withImages ? [img("sign", 100, 45)] : []), t(` ____________ / ${name} /`)], { after: 0 }),
  ];
  return table([
    new TableRow({
      children: [
        cell([...sign(left, "{{поставщик.директор}}", true), p([img("stamp", 120, 120)], { after: 0 })], { borders: noBorders, width: 50 }),
        cell(right ? sign(right, "{{клиент.директор}}", false) : [p("")], { borders: noBorders, width: 50 }),
      ],
    }),
  ]);
}

function invoice() {
  const bank = table([
    new TableRow({ children: [cell("{{поставщик.банк}}", { width: 55, span: 2 }), cell("БИК", { width: 10 }), cell("{{поставщик.бик}}", { width: 35 })] }),
    new TableRow({ children: [cell("Банк получателя", { span: 2 }), cell("Сч. №"), cell("{{поставщик.корсчет}}")] }),
    new TableRow({ children: [cell("ИНН {{поставщик.инн}}", { width: 27 }), cell("КПП {{поставщик.кпп}}", { width: 28 }), cell("Сч. №", { vAlign: VerticalAlign.TOP }), cell("{{поставщик.счет}}")] }),
    new TableRow({ children: [cell("{{поставщик.полное_название}}", { span: 2 }), cell(""), cell("")] }),
    new TableRow({ children: [cell("Получатель", { span: 2 }), cell(""), cell("")] }),
  ]);
  return [
    header(),
    p(""),
    table([new TableRow({ children: [cell([bank as unknown as Paragraph], { borders: noBorders, width: 78 }), cell([p([img("qr", 120, 120)], { align: AlignmentType.CENTER, after: 0 })], { borders: noBorders, width: 22, vAlign: VerticalAlign.CENTER })] })]),
    p([t("Счёт на оплату № {{номер}} от {{дата_текстом}}", { bold: true, size: 28 })], { before: 240, after: 120 }),
    partiesBlock("Поставщик (Исполнитель):", "Покупатель (Заказчик):"),
    p("{{#сделка}}Основание: {{сделка}}{{/сделка}}", { before: 60 }),
    p(""),
    itemsTable(),
    totalsBlock(),
    p("Всего наименований {{количество_позиций}}, на сумму {{всего}} руб.", { before: 120, after: 0 }),
    p([t("{{сумма_прописью}}", { bold: true })], { after: 120 }),
    p("{{#срок_оплаты}}Оплатить не позднее {{срок_оплаты}}.{{/срок_оплаты}} {{примечание}}", { after: 240 }),
    signatures("Руководитель", null),
    p("Бухгалтер ____________ / {{поставщик.бухгалтер}} /"),
  ];
}

function quote() {
  return [
    header(),
    p([t("Коммерческое предложение № {{номер}}", { bold: true, size: 28 })], { before: 360, after: 60 }),
    p("от {{дата_текстом}}", { after: 240 }),
    p([t("Кому: "), t("{{клиент.название}}", { bold: true }), t("{{#контакт.имя}}, {{контакт.имя}}{{/контакт.имя}}")]),
    p("{{#сделка}}Тема: {{сделка}}{{/сделка}}", { after: 200 }),
    p("Благодарим за интерес к нашим товарам и услугам. Предлагаем:", { after: 120 }),
    itemsTable(),
    totalsBlock("Итого по предложению:"),
    p("{{сумма_прописью}}", { before: 120 }),
    p("{{#действует_до}}Предложение действует до {{действует_до}}.{{/действует_до}} {{примечание}}", { before: 120, after: 240 }),
    p("С уважением,", { after: 0 }),
    signatures("{{поставщик.должность_директора}}", null),
  ];
}

function act() {
  return [
    header(),
    p([t("Акт № {{номер}} от {{дата_текстом}}", { bold: true, size: 28 })], { before: 240, after: 120 }),
    partiesBlock("Исполнитель:", "Заказчик:"),
    p("{{#основание}}Основание: {{основание}}{{/основание}}", { before: 60, after: 120 }),
    itemsTable(),
    totalsBlock("Всего:"),
    p("Всего оказано услуг {{количество_позиций}}, на сумму {{всего}} руб.", { before: 120, after: 0 }),
    p([t("{{сумма_прописью}}", { bold: true })], { after: 120 }),
    p("Вышеперечисленные услуги выполнены полностью и в срок. Заказчик претензий по объёму, качеству и срокам оказания услуг не имеет.", { after: 360 }),
    signatures("Исполнитель", "Заказчик"),
  ];
}

function contract() {
  const h = (s: string) => p([t(s, { bold: true })], { before: 200, after: 80 });
  const req = (who: "поставщик" | "клиент") => [
    p([t(`{{${who}.полное_название}}`, { bold: true })], { after: 0 }),
    p(`ИНН {{${who}.инн}}{{#${who}.кпп}}, КПП {{${who}.кпп}}{{/${who}.кпп}}`, { after: 0 }),
    p(`{{#${who}.огрн}}ОГРН {{${who}.огрн}}{{/${who}.огрн}}`, { after: 0 }),
    p(`{{${who}.адрес}}`, { after: 0 }),
    ...(who === "поставщик" ? [p("Р/с {{поставщик.счет}} в {{поставщик.банк}}", { after: 0 }), p("БИК {{поставщик.бик}}, к/с {{поставщик.корсчет}}", { after: 0 })] : []),
    p(`{{${who}.телефон}} {{${who}.email}}`, { after: 120 }),
  ];
  return [
    p([t("ДОГОВОР № {{номер}}", { bold: true, size: 28 })], { align: AlignmentType.CENTER, after: 40 }),
    p([t("возмездного оказания консультационных услуг", { bold: true })], { align: AlignmentType.CENTER, after: 120 }),
    table([new TableRow({ children: [cell("г. ____________", { borders: noBorders, width: 50 }), cell("{{дата_текстом}}", { borders: noBorders, width: 50, align: AlignmentType.RIGHT })] })]),
    p(""),
    p("{{поставщик.полное_название}}, именуемое в дальнейшем «Исполнитель», в лице {{поставщик.должность_директора}} {{поставщик.директор}}, действующего на основании Устава, с одной стороны, и {{клиент.полное_название}}, именуемое в дальнейшем «Заказчик», в лице {{клиент.должность_директора}} {{клиент.директор}}, с другой стороны, заключили настоящий договор о нижеследующем:", { after: 120 }),
    h("1. Предмет договора"),
    p("1.1. Исполнитель обязуется оказать Заказчику консультационные услуги, перечисленные ниже, а Заказчик — принять и оплатить их."),
    itemsTable(),
    totalsBlock("Цена договора:"),
    p("{{сумма_прописью}}", { before: 60 }),
    h("2. Порядок расчётов"),
    p("2.1. Оплата производится на основании счёта Исполнителя путём перечисления денежных средств на его расчётный счёт{{#срок_оплаты}} не позднее {{срок_оплаты}}{{/срок_оплаты}}."),
    p("2.2. Датой оплаты считается дата поступления денежных средств на расчётный счёт Исполнителя."),
    h("3. Сроки и порядок исполнения"),
    p("3.1. Консультации проводятся в согласованное сторонами время, очно или дистанционно. Об отмене или переносе сторона сообщает не позднее чем за 24 часа."),
    p("3.2. Факт оказания услуг подтверждается актом. Если в течение 5 рабочих дней после получения акта Заказчик не направил мотивированных возражений, услуги считаются принятыми."),
    h("4. Ответственность сторон"),
    p("4.1. За неисполнение или ненадлежащее исполнение обязательств стороны несут ответственность в соответствии с законодательством Российской Федерации."),
    p("4.2. Споры разрешаются путём переговоров, а при недостижении согласия — в арбитражном суде по месту нахождения Исполнителя."),
    h("5. Прочие условия"),
    p("5.1. Договор вступает в силу с момента подписания и действует до полного исполнения сторонами своих обязательств."),
    p("5.2. Стороны обязуются не разглашать сведения, полученные при оказании услуг, без письменного согласия другой стороны."),
    p("5.3. Договор составлен в двух экземплярах, имеющих одинаковую юридическую силу, по одному для каждой стороны. Скан-копии подписанного договора имеют силу до обмена оригиналами."),
    p("{{примечание}}"),
    h("6. Реквизиты и подписи сторон"),
    table([new TableRow({ children: [cell([p([t("Исполнитель", { bold: true })]), ...req("поставщик")], { borders: noBorders, width: 50 }), cell([p([t("Заказчик", { bold: true })]), ...req("клиент")], { borders: noBorders, width: 50 })] })]),
    signatures("Исполнитель", "Заказчик"),
  ];
}

async function build(name: string, children: (Paragraph | Table)[]) {
  const doc = new Document({
    creator: "Рюрик", title: name,
    styles: { default: { document: { run: { font: FONT, size: 18 } } } },
    sections: [{ properties: { page: { margin: { top: 850, bottom: 850, left: 1134, right: 850 } } }, children }],
  });
  const buf = await Packer.toBuffer(doc);
  await writeFile(join(OUT, `${name}.docx`), buf);
  console.log(`${name}.docx`, buf.length);
}

async function main() {
  placeholder = await sharp({ create: { width: 4, height: 4, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } } }).png().toBuffer();
  await mkdir(OUT, { recursive: true });
  await build("invoice", invoice());
  await build("quote", quote());
  await build("act", act());
  await build("contract", contract());
}

void main();
