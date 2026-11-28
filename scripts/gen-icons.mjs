// Generates PWA PNG icons from the brand monogram. Run: pnpm icons
import sharp from "sharp";
import { mkdirSync } from "node:fs";

const ACCENT = "#3f3fb0";
const FG = "#fbfbff";
const glyph = (scale = 1) => {
  // Glyph drawn in a 32-unit box; scale < 1 shrinks it toward the centre (maskable safe zone).
  const t = (1 - scale) * 16;
  return `<g transform="translate(${t} ${t}) scale(${scale})"><path d="M12.5 24V8h5.25a5 5 0 0 1 0 10H12.5" fill="none" stroke="${FG}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></g>`;
};
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${ACCENT}"/>${glyph()}</svg>`;
const full = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="${ACCENT}"/>${glyph(scale)}</svg>`;

mkdirSync("public/icons", { recursive: true });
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
