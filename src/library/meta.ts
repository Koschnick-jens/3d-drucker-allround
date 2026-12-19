import { unzipSync, strFromU8 } from 'fflate';
import type { FileMeta, Kind } from './db';

export const EXT_KIND: Record<string, Kind> = {
  stl: 'model', obj: 'model', ply: 'model', glb: 'model', gltf: 'model', amf: 'model',
  '3mf': 'project',
  gcode: 'gcode', gco: 'gcode', g: 'gcode', bgcode: 'gcode',
  ctb: 'resin', cbddlp: 'resin', goo: 'resin', pwmb: 'resin', pwma: 'resin', pm7: 'resin', pm7m: 'resin', photon: 'resin', pwmo: 'resin',
  step: 'cad', stp: 'cad', f3d: 'cad', scad: 'cad', fcstd: 'cad', blend: 'cad', iges: 'cad', igs: 'cad',
};
export const KIND_LABEL: Record<Kind, string> = { model: 'Modell', project: '3MF-Projekt', gcode: 'G-Code', resin: 'Resin-Datei', cad: 'CAD-Datei', other: 'Sonstiges' };
/** Diese Endungen nimmt der Scan auf – alles andere (Bilder, PDFs …) wird übersprungen. */
export const SCAN_EXT = new Set(Object.keys(EXT_KIND));

export const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '');

/** Drucker aus Text (Slicer-Angabe) oder Resin-Endung zuordnen. */
export function matchPrinter(text: string | undefined, ext?: string): string | undefined {
  const t = (text ?? '').toLowerCase().replace(/[_-]/g, ' ');
  if (/p1s/.test(t)) return 'p1s';
  if (/k1\s*max/.test(t)) return 'k1max';
  if (/mars\s*2/.test(t)) return 'mars2';
  if (/m7/.test(t) && /photon|anycubic/.test(t)) return 'm7';
  if (ext && ['ctb', 'cbddlp', 'goo'].includes(ext)) return 'mars2';
  if (ext && ['pm7', 'pm7m'].includes(ext)) return 'm7';
  return undefined;
}

/** "1d 2h 3m 4s" / "02:03:04" / Sekunden → Sekunden */
export function parseDuration(s: string): number | undefined {
  s = s.trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(+s);
  const hms = s.match(/^(\d+):(\d{2}):(\d{2})$/);
  if (hms) return +hms[1] * 3600 + +hms[2] * 60 + +hms[3];
  let total = 0, any = false;
  for (const [, n, u] of s.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/g)) { any = true; total += +n * ({ d: 86400, h: 3600, m: 60, s: 1 } as Record<string, number>)[u]; }
  return any ? Math.round(total) : undefined;
}

const uniq = (a: string[]) => [...new Set(a.map((x) => x.trim().toUpperCase().replace(/^PLA\+$/, 'PLA+')).filter(Boolean))];

export interface Extracted { meta: FileMeta; thumb?: Blob }

// ---------- 3MF ----------
export function read3mf(bytes: Uint8Array): Extracted {
  const meta: FileMeta = {};
  let thumb: Blob | undefined;
  const wanted = (n: string) => /^metadata\/.*\.(png|jpe?g|config|xml)$/i.test(n) || /3dmodel\.model$/i.test(n) || /slic3r_pe\.config$/i.test(n);
  const files = unzipSync(bytes, { filter: (f) => wanted(f.name) });
  const get = (re: RegExp) => Object.entries(files).find(([n]) => re.test(n))?.[1];

  // Vorschaubild: Bambu/Orca plate_1.png, sonst thumbnail.png
  const img = get(/metadata\/plate_1\.png$/i) ?? get(/metadata\/thumbnail\.png$/i) ?? get(/metadata\/plate_\d+\.png$/i) ?? get(/metadata\/.*thumbnail.*\.(png|jpe?g)$/i);
  if (img) thumb = new Blob([img as BlobPart], { type: 'image/png' });

  // Titel, Designer, Programm aus dem Modell
  const model = get(/3d\/3dmodel\.model$/i);
  if (model) {
    const head = strFromU8(model.subarray(0, Math.min(model.length, 200_000)));
    const md = (k: string) => head.match(new RegExp(`<metadata\\s+name="${k}"[^>]*>([^<]*)<`, 'i'))?.[1]?.trim() || undefined;
    meta.title = md('Title');
    meta.designer = md('Designer');
    meta.slicer = md('Application');
    meta.objects = (head.match(/<item\b/g) ?? []).length || undefined;
  }

  // Bambu Studio / OrcaSlicer: Druckerprofil
  const ps = get(/metadata\/project_settings\.config$/i);
  if (ps) {
    try {
      const j = JSON.parse(strFromU8(ps));
      const first = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined;
      meta.printer = j.printer_model || first(j.printer_settings_id) || undefined;
      const noz = parseFloat(first(j.nozzle_diameter) ?? '');
      if (noz) meta.nozzle = noz;
      const lh = parseFloat(first(j.layer_height) ?? '');
      if (lh) meta.layerHeight = lh;
      if (Array.isArray(j.filament_type)) meta.materials = uniq(j.filament_type);
    } catch { /* kein JSON */ }
  }
  // PrusaSlicer
  const pr = get(/slic3r_pe\.config$/i);
  if (pr) {
    const t = strFromU8(pr);
    const v = (k: string) => t.match(new RegExp(`^; ${k} = (.*)$`, 'm'))?.[1]?.trim();
    meta.printer ??= v('printer_model') || v('printer_settings_id');
    meta.layerHeight ??= parseFloat(v('layer_height') ?? '') || undefined;
    meta.nozzle ??= parseFloat(v('nozzle_diameter') ?? '') || undefined;
    if (!meta.materials) { const ft = v('filament_type'); if (ft) meta.materials = uniq(ft.split(';')); }
  }

  // Geslicte 3MF: Druckzeit und Gewicht je Platte
  const si = get(/metadata\/slice_info\.config$/i);
  if (si) {
    const t = strFromU8(si);
    const plates = t.split(/<plate>/).slice(1);
    let time = 0, weight = 0;
    const mats: string[] = [];
    for (const p of plates) {
      time += +(p.match(/key="prediction"\s+value="([\d.]+)"/)?.[1] ?? 0);
      weight += +(p.match(/key="weight"\s+value="([\d.]+)"/)?.[1] ?? 0);
      for (const [, ty] of p.matchAll(/<filament\b[^>]*\btype="([^"]+)"/g)) mats.push(ty);
    }
    if (plates.length) meta.plates = plates.length;
    if (time) meta.printTimeS = Math.round(time);
    if (weight) meta.filamentG = Math.round(weight * 10) / 10;
    if (mats.length) meta.materials = uniq(mats);
  } else {
    const ms = get(/metadata\/model_settings\.config$/i);
    if (ms) { const n = (strFromU8(ms).match(/<plate>/g) ?? []).length; if (n) meta.plates = n; }
  }
  meta.printerId = matchPrinter(meta.printer);
  return { meta, thumb };
}

// ---------- G-Code ----------
export function readGcode(bytes: Uint8Array): Extracted {
  const meta: FileMeta = {};
  const N = 300_000;
  const dec = new TextDecoder();
  const head = dec.decode(bytes.subarray(0, Math.min(bytes.length, N)));
  const tail = bytes.length > N ? dec.decode(bytes.subarray(bytes.length - N)) : '';
  const all = head + '\n' + tail;
  const find = (re: RegExp) => all.match(re)?.[1]?.trim();

  const time = find(/^;\s*(?:estimated printing time \(normal mode\)|total estimated time|model printing time)\s*[:=]\s*([^;\n]+)/im)
    ?? find(/^;\s*TIME\s*:\s*(\d+)/m) ?? find(/^;\s*Print time\s*:\s*([^\n]+)/im);
  if (time) meta.printTimeS = parseDuration(time);
  const g = find(/^;\s*(?:total filament weight \[g\]|total filament used \[g\]|filament used \[g\])\s*[:=]\s*([\d.,;\s]+)/im);
  if (g) meta.filamentG = Math.round(g.split(/[,;]/).map(parseFloat).filter((x) => x > 0).reduce((a, b) => a + b, 0) * 10) / 10 || undefined;
  meta.printer = find(/^;\s*printer_model\s*=\s*(.+)$/m) ?? find(/^;\s*Machine Name\s*:\s*(.+)$/im) ?? find(/^;\s*printer_settings_id\s*=\s*(.+)$/m) ?? find(/^;\s*TARGET_MACHINE\.NAME\s*:\s*(.+)$/m);
  const ft = find(/^;\s*filament_type\s*=\s*(.+)$/m) ?? find(/^;\s*Filament type\s*[:=]\s*(.+)$/im) ?? find(/^;\s*EXTRUDER_TRAIN\.0\.MATERIAL\.NAME\s*:\s*(.+)$/m);
  if (ft) meta.materials = uniq(ft.split(/[;,]/));
  meta.layerHeight = parseFloat(find(/^;\s*layer_height\s*=\s*([\d.]+)/m) ?? find(/^;\s*Layer height\s*:\s*([\d.]+)/im) ?? '') || undefined;
  meta.nozzle = parseFloat(find(/^;\s*nozzle_diameter\s*=\s*([\d.]+)/m) ?? '') || undefined;
  meta.slicer = find(/^;\s*(?:generated by|Generated with)\s+([^\n]+)/im) ?? find(/^;\s*FLAVOR\s*:\s*(\w+)/m);
  meta.printerId = matchPrinter(meta.printer);

  // Eingebettetes Vorschaubild (PNG/JPG, das größte nehmen)
  let best: { w: number; data: string; type: string } | undefined;
  for (const m of head.matchAll(/^;\s*(thumbnail(?:_PNG|_JPG)?|png|jpg) begin\s+(\d+)x(\d+)[^\n]*\n([\s\S]*?)^;\s*(?:thumbnail(?:_PNG|_JPG)?|png|jpg) end/gim)) {
    const w = +m[2];
    if (!best || w > best.w) best = { w, data: m[4].replace(/^;\s?/gm, '').replace(/\s+/g, ''), type: /jpg/i.test(m[1]) ? 'image/jpeg' : 'image/png' };
  }
  let thumb: Blob | undefined;
  if (best) {
    try { const bin = atob(best.data); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); thumb = new Blob([u], { type: best.type }); } catch { /* defektes Base64 */ }
  }
  return { meta, thumb };
}

export async function sha256(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** "1 h 23 min" */
export function fmtTime(s?: number) {
  if (!s) return '';
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}
export function fmtBytes(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(0)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1).replace('.', ',')} MB`;
  return `${(b / 1024 ** 3).toFixed(2).replace('.', ',')} GB`;
}
