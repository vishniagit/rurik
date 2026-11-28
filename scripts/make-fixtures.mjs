// Generates e2e fixtures: a text PDF (via LibreOffice) and a PNG "scan" with Russian text (for OCR).
import sharp from "sharp";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fx-"));
writeFileSync(join(dir, "dogovor.txt"), "Договор поставки № 17\nПоставщик обязуется передать товар — сыр пармезан, 120 кг.\nСрок поставки: 15 декабря 2026 года.\n");
execFileSync("soffice", [`-env:UserInstallation=file://${dir}/lo`, "--headless", "--convert-to", "pdf", "--outdir", dir, join(dir, "dogovor.txt")], { env: { ...process.env, HOME: dir } });
copyFileSync(join(dir, "dogovor.pdf"), "tests/fixtures/dogovor.pdf");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="500"><rect width="100%" height="100%" fill="white"/>
<text x="60" y="160" font-family="DejaVu Sans" font-size="64" fill="black">СЧЁТ НА ОПЛАТУ № 4521</text>
<text x="60" y="300" font-family="DejaVu Sans" font-size="56" fill="black">Итого к оплате: 98 400 рублей</text></svg>`;
await sharp(Buffer.from(svg)).png().toFile("tests/fixtures/schet-scan.png");
console.log("fixtures written");
