// WCAG 2.2 contrast ratio of two #rrggbb colors.
export const contrastRatio = (a: string, b: string): number => ratioOf(luminance(...rgbOf(a)), luminance(...rgbOf(b)));

// The same for two relative luminances.
export const ratioOf = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

// The least contrast WCAG 2.2 AA asks of text.
export const READABLE = 4.5;

export type Rgb = [red: number, green: number, blue: number];

// Whether darker words are easier to read on `ground` than lighter ones.
export function darkReadsBetter(ground: string): boolean {
  const l = luminance(...rgbOf(ground));
  return ratioOf(l, 0) > ratioOf(l, 1);
}

// A typed color as #rrggbb: «#2B2F2E», «2b2f2e» or the short «#abc»; null for anything else.
export function readHex(typed: string): string | null {
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(typed.trim())?.[1]?.toLowerCase();
  if (!digits) return null;
  return `#${digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits}`;
}

export function rgbOf(hex: string): Rgb {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`CONTRAST_HEX_INVALID: ${hex}`);
  return m.slice(1).map((h) => parseInt(h, 16)) as Rgb;
}

// Relative luminance of a color with channels from 0 to 255.
export function luminance(red: number, green: number, blue: number): number {
  const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}
