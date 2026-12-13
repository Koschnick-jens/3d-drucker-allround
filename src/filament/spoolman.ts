import db from './spoolman.json';

/** Ein Filament-Produkt aus der SpoolmanDB (github.com/Donkie/SpoolmanDB, MIT). */
export interface Product { b: string; n: string; t?: number[]; bed?: number[]; d?: number; c: string[]; cn: number }
const MATS = (db as { materials: Record<string, Product[]> }).materials;
export const SPOOLMAN_SOURCE = (db as { source: string }).source;

const FALLBACK: Record<string, number> = { pla: 1.24, 'pla-silk': 1.24, 'pla-cf': 1.3, petg: 1.27, 'petg-cf': 1.3, abs: 1.04, asa: 1.07, tpu: 1.21, pc: 1.2, 'pa-cf': 1.15 };

/** Typische Dichte (Median der Hersteller-Angaben) in g/cm³. */
export function densityFor(id: string): number {
  const ds = (MATS[id] ?? []).map((p) => p.d).filter((d): d is number => !!d).sort((a, b) => a - b);
  return ds.length ? ds[Math.floor(ds.length / 2)] : FALLBACK[id] ?? 1.24;
}

/** Produkte einer Materialsorte; Marken der eigenen Drucker zuerst. */
export function productsFor(id: string, prefer: string[] = []): Product[] {
  const list = MATS[id] ?? [];
  const rank = (p: Product) => { const i = prefer.findIndex((b) => p.b.toLowerCase().includes(b)); return i < 0 ? 99 : i; };
  return [...list].sort((a, b) => rank(a) - rank(b) || b.cn - a.cn);
}
export const brandCount = (id: string) => new Set((MATS[id] ?? []).map((p) => p.b)).size;
