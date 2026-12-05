// Generates PWA icons and favicon from the brand mark (src/components/brand/logo.tsx). Run: pnpm icons
import sharp from "sharp";
import { mkdirSync, writeFileSync } from "node:fs";

const ACCENT = "#22479b";
const FG = "#fbfcff";
const GOLD = "#e0aa3e";
const glyph = (scale = 1) => {
  // Mark drawn in a 32-unit box; scale < 1 shrinks it toward the centre (maskable safe zone).
  const t = (1 - scale) * 16;
  return `<g transform="translate(${t} ${t}) scale(${scale})">`
    + `<path d="M11.5 24V8h6.25a5.25 5.25 0 0 1 0 10.5H11.5" fill="none" stroke="${FG}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<circle cx="22.6" cy="23.4" r="2" fill="${GOLD}"/></g>`;
};
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${ACCENT}"/>${glyph()}</svg>`;
const full = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="${ACCENT}"/>${glyph(scale)}</svg>`;

mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/icon.svg", rounded);
const jobs = [
  ["public/icons/icon-192.png", rounded, 192],
  ["public/icons/icon-512.png", rounded, 512],
  ["public/icons/icon-maskable-512.png", full(0.72), 512],
  ["public/icons/apple-touch-icon.png", full(0.8), 180],
];
for (const [file, svg, size] of jobs) {
  await sharp(Buffer.from(svg), { density: 512 }).resize(size, size).png().toFile(file);
  console.log("wrote", file);
}

// favicon.ico with PNG frames (16, 32, 48): ICONDIR + ICONDIRENTRY[] + PNG data.
const sizes = [16, 32, 48];
const pngs = await Promise.all(sizes.map((s) => sharp(Buffer.from(rounded), { density: 512 }).resize(s, s).png().toBuffer()));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  head.writeUInt8(s, e); head.writeUInt8(s, e + 1); head.writeUInt8(0, e + 2); head.writeUInt8(0, e + 3);
  head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(pngs[i].length, e + 8); head.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
writeFileSync("src/app/favicon.ico", Buffer.concat([head, ...pngs]));
console.log("wrote src/app/favicon.ico");
