import { it, expect } from "vitest";
import { mkdtemp, writeFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import PizZip from "pizzip";
import { LOCAL_TEXT_BYTES, portableText } from "@/server/documents/local-text";

async function extract(filename:string, data:Buffer) {
  const dir = await mkdtemp(join(tmpdir(),"rurik-reader-"));
  const file = join(dir,"blob");
  await writeFile(file,data);
  try {
    return await portableText(file,{filename,size:data.length,mime:"application/octet-stream"});
  } finally {
    await unlink(file);
    await rmdir(dir);
  }
}

it("индексирует UTF-8 без нулевых символов и отвергает повреждённый текст", async () => {
  expect(await extract("Акт.TXT",Buffer.from("  Акт\0 № 7\n"))).toBe("Акт № 7");
  await expect(extract("Счёт.csv",Buffer.from([0xff,0xff]))).rejects.toThrow();
});

it("читает DOCX по имени исходного документа, даже если на диске нет расширения", async () => {
  const zip = new PizZip();
  zip.file("word/document.xml","<w:p><w:r><w:t>Дополнительное соглашение</w:t></w:r></w:p>");
  expect(await extract("Договор.docx",zip.generate({type:"nodebuffer",compression:"DEFLATE"}))).toBe("Дополнительное соглашение");
  await expect(extract("Договор.docx",Buffer.from("не документ"))).rejects.toThrow();
});

it("сохраняет ссылки на лист и ячейки XLSX", async () => {
  const zip = new PizZip();
  zip.file("xl/workbook.xml",'<sheets><sheet name="Акты" sheetId="1"/></sheets>');
  zip.file("xl/worksheets/sheet1.xml",'<row r="2"><c r="A2"><v>5</v></c><c r="B2"><v>4000</v></c></row>');
  expect(await extract("Сводка.xlsx",zip.generate({type:"nodebuffer"}))).toBe("[Акты!A2:B2] 5\t4000");
});

it("не пытается загрузить слишком большой файл и не считает скан распознанным", async () => {
  expect(await portableText("missing",{filename:"big.pdf",size:LOCAL_TEXT_BYTES+1,mime:"application/pdf"})).toBeNull();
  expect(await portableText("missing",{filename:"scan.jpg",size:100,mime:"image/jpeg"})).toBeNull();
});
