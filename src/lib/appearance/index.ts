export const ACCENTS = [
  { id: "indigo", label: "Деловой синий", swatch: "oklch(0.42 0.13 262)" },
  { id: "ocean", label: "Океан", swatch: "oklch(0.5 0.15 235)" },
  { id: "emerald", label: "Изумруд", swatch: "oklch(0.5 0.12 160)" },
  { id: "amber", label: "Янтарь", swatch: "oklch(0.62 0.15 65)" },
  { id: "garnet", label: "Гранат", swatch: "oklch(0.5 0.18 18)" },
  { id: "violet", label: "Фиалка", swatch: "oklch(0.5 0.18 300)" },
  { id: "graphite", label: "Графит", swatch: "oklch(0.3 0.02 265)" },
] as const;
export const RADII = [
  { id: "sharp", label: "Строгие" },
  { id: "normal", label: "Обычные" },
  { id: "round", label: "Мягкие" },
] as const;
export const DENSITIES = [
  { id: "compact", label: "Плотно" },
  { id: "comfortable", label: "Просторно" },
] as const;

export type Accent = (typeof ACCENTS)[number]["id"];
export type Radius = (typeof RADII)[number]["id"];
export type Density = (typeof DENSITIES)[number]["id"];
export type Appearance = { accent: Accent; radius: Radius; density: Density };

export const APPEARANCE_COOKIE = "ryurik-appearance";
export const DEFAULT_APPEARANCE: Appearance = { accent: "indigo", radius: "normal", density: "compact" };

export function parseAppearance(raw: string | undefined | null): Appearance {
  const out = { ...DEFAULT_APPEARANCE };
  if (!raw) return out;
  for (const part of raw.split(".")) {
    if (ACCENTS.some((a) => a.id === part)) out.accent = part as Accent;
    else if (RADII.some((r) => r.id === part)) out.radius = part as Radius;
    else if (DENSITIES.some((d) => d.id === part)) out.density = part as Density;
  }
  return out;
}

export function serializeAppearance(a: Appearance): string {
  return `${a.accent}.${a.radius}.${a.density}`;
}

export function applyAppearance(a: Appearance) {
  const el = document.documentElement;
  el.dataset.accent = a.accent;
  el.dataset.radius = a.radius;
  el.dataset.density = a.density;
  document.cookie = `${APPEARANCE_COOKIE}=${serializeAppearance(a)}; path=/; max-age=31536000; samesite=lax`;
}
