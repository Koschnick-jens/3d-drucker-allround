/**
 * Text-Befehle für den Editor – werden lokal ausgewertet (kein Online-Dienst).
 * Beispiele: „Bohrung 10 mm tief 8 hier“, „Senkung M3“, „Text KOSCHI 6 mm gravieren oben“,
 * „Magnet 6x2 hier“, „drehe z 90“, „skaliere 120 %“, „teile bei z 30“, „Fläche 2 mm absenken“.
 */
export type Where = { at: 'click' } | { at: 'face'; dir: 0 | 1 | 2 | 3 | 4 | 5 } | { at: 'xyz'; pos: [number, number, number]; dir: 0 | 1 | 2 | 3 | 4 | 5 };
export type Action =
  | { kind: 'shape'; shape: 'cyl' | 'box' | 'cone' | 'sphere' | 'text'; op: 'add' | 'sub'; p: Record<string, number>; sink: number; text?: string; where: Where; label: string }
  | { kind: 'conn'; id: string; p: Record<string, number>; where: Where; label: string }
  | { kind: 'model'; op: 'move' | 'rotate' | 'scale'; v: [number, number, number]; label: string }
  | { kind: 'mirror'; axis: 0 | 1 | 2; label: string }
  | { kind: 'bed'; label: string }
  | { kind: 'hollow'; wall: number; drain: number; label: string }
  | { kind: 'split'; axis: 0 | 1 | 2; pos: number | null; pct: number | null; label: string }
  | { kind: 'delsel'; fill: boolean; label: string }
  | { kind: 'fill'; label: string }
  | { kind: 'offsetSel'; d: number; label: string }
  | { kind: 'undo'; label: string };

export const DIR_NAMES = ['oben', 'unten', 'rechts', 'links', 'hinten', 'vorne'] as const;
export const DIR_VEC: [number, number, number][] = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
const M_SIZES = [2, 2.5, 3, 4, 5, 6];
const fmt = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

export const EXAMPLES = [
  'Bohrung 10 mm tief 8 hier',
  'Bohrung 5 mm durch oben',
  'Senkung M3 hier',
  'Zapfen 8 mm hoch 12 hier',
  'Tasche 20 x 10 tief 3 hier',
  'Text KOSCHI 6 mm gravieren hier',
  'Text 2026 8 mm prägen oben',
  'Magnet 6x2 hier',
  'Gewindeeinsatz M3 hier',
  'Mutter M4 hier',
  'drehe z 90',
  'verschiebe x 10 y -5',
  'skaliere 120 %',
  'spiegle x',
  'teile bei z 30',
  'Fläche 2 mm absenken',
  'lösche Auswahl und schließe',
  'hohl 2 mm',
];

function where(s: string): Where {
  if (/\bhier\b|klick/.test(s)) return { at: 'click' };
  const xyz = /\bbei\s+x\s*(-?[\d.]+)\s*y\s*(-?[\d.]+)\s*z\s*(-?[\d.]+)/.exec(s);
  if (xyz) {
    const di = DIR_NAMES.findIndex((d) => new RegExp(`\\b(nach\\s+)?${d}\\b`).test(s.slice(xyz.index + xyz[0].length)));
    return { at: 'xyz', pos: [+xyz[1], +xyz[2], +xyz[3]], dir: (di < 0 ? 0 : di) as 0 };
  }
  const di = DIR_NAMES.findIndex((d) => new RegExp(`\\b${d}\\b`).test(s));
  if (di >= 0) return { at: 'face', dir: di as 0 };
  return { at: 'click' };
}
const whereLabel = (w: Where) => (w.at === 'click' ? 'am Klickpunkt' : w.at === 'face' ? `Mitte ${DIR_NAMES[w.dir]}` : `bei ${w.pos.map(fmt).join(' / ')}`);

/** Erste Zahl nach einem Stichwort (z. B. „tief 8“), sonst null. */
const after = (s: string, words: string, unit = '(?:mm)?') => { const m = new RegExp(`(?:${words})\\s*(?:von\\s*)?(-?[\\d.]+)\\s*${unit}`).exec(s); return m ? +m[1] : null; };
const nums = (s: string) => Array.from(s.matchAll(/-?\d+(?:\.\d+)?/g)).map((m) => +m[0]);
const msize = (s: string) => { const m = /\bm\s?(\d(?:\.5)?)\b/.exec(s); if (!m) return null; const i = M_SIZES.indexOf(+m[1]); return i < 0 ? null : i + 1; };
const axisOf = (s: string): 0 | 1 | 2 | null => { const m = /\b([xyz])\b/.exec(s); return m ? ('xyz'.indexOf(m[1]) as 0 | 1 | 2) : null; };
const vec3 = (s: string, def = 0): [number, number, number] => {
  const v: [number, number, number] = [def, def, def];
  for (const [i, a] of ['x', 'y', 'z'].entries()) { const m = new RegExp(`\\b${a}\\s*[=:]?\\s*(-?[\\d.]+)`).exec(s); if (m) v[i] = +m[1]; }
  return v;
};

export function parseCommands(input: string): { actions: Action[]; errors: string[] } {
  const actions: Action[] = [], errors: string[] = [];
  // Text in Anführungszeichen schützen, Rest klein schreiben
  const parts = input.split(/\n|;|\bund dann\b|\bdanach\b/i).map((x) => x.trim()).filter(Boolean);
  for (const raw of parts) {
    const quoted = /["„“']([^"„“']+)["“”']/.exec(raw);
    const s = raw.toLowerCase().replace(/(\d),(\d)/g, '$1.$2').replace(/ø/g, ' ').replace(/\s+/g, ' ');
    let m: RegExpExecArray | null;
    try {
      if (/^(rückgängig|undo|zurück)/.test(s)) { actions.push({ kind: 'undo', label: 'Letzten Schritt rückgängig machen' }); continue; }
      if (/lösch|entfern/.test(s) && /auswahl|fläche|markier/.test(s)) { const fill = /schlie|füll|zu\b/.test(s); actions.push({ kind: 'delsel', fill, label: `Auswahl löschen${fill ? ' und Fläche schließen' : ''}` }); continue; }
      if (/(schließ|füll).*(loch|löcher)|löcher (schließ|füll)/.test(s)) { actions.push({ kind: 'fill', label: 'Alle Löcher schließen' }); continue; }
      if (/(absenk|vertief|anheb|erhöh|verschieb).*(fläche|auswahl)|(fläche|auswahl).*(absenk|vertief|anheb|erhöh|versch)/.test(s)) {
        const d = after(s, 'um|fläche|auswahl') ?? nums(s)[0];
        if (d == null) throw new Error('Wie viele mm?');
        const down = /absenk|vertief|tiefer|nach innen/.test(s);
        actions.push({ kind: 'offsetSel', d: down ? -Math.abs(d) : Math.abs(d), label: `Ausgewählte Fläche ${fmt(Math.abs(d))} mm ${down ? 'absenken' : 'anheben'}` });
        continue;
      }
      if (/^(hohl|aushöhl)/.test(s) || /hohl machen/.test(s)) {
        const wall = after(s, 'hohl|wand|aushöhlen') ?? 2, drain = after(s, 'loch|abfluss') ?? 4;
        actions.push({ kind: 'hollow', wall, drain, label: `Hohl machen, ${fmt(wall)} mm Wand, Abflussloch Ø ${fmt(drain)} mm` }); continue;
      }
      if (/aufs bett|auf das bett|hinleg|auf dem bett/.test(s)) { actions.push({ kind: 'bed', label: 'Aufs Bett legen (Z = 0)' }); continue; }
      if (/^spiege?l/.test(s)) { const a = axisOf(s) ?? 0; actions.push({ kind: 'mirror', axis: a, label: `Spiegeln an ${'XYZ'[a]}` }); continue; }
      if (/^dreh/.test(s)) {
        const v = vec3(s);
        if (!v.some((x) => x)) { const a = axisOf(s) ?? 2; const n = nums(s)[0] ?? 90; v[a] = n; }
        actions.push({ kind: 'model', op: 'rotate', v, label: `Drehen X ${fmt(v[0])}° / Y ${fmt(v[1])}° / Z ${fmt(v[2])}°` }); continue;
      }
      if (/^(verschieb|beweg)/.test(s)) { const v = vec3(s); actions.push({ kind: 'model', op: 'move', v, label: `Verschieben um ${v.map(fmt).join(' / ')} mm` }); continue; }
      if (/^skalier|^vergrößer|^verkleiner/.test(s)) {
        const v = vec3(s, NaN);
        let out: [number, number, number];
        if (v.every((x) => Number.isNaN(x))) { const n = nums(s)[0] ?? 100; const f = /mm/.test(s) ? null : n; if (f == null) throw new Error('Skalieren bitte in % angeben.'); out = [f, f, f]; }
        else out = v.map((x) => (Number.isNaN(x) ? 100 : x)) as [number, number, number];
        actions.push({ kind: 'model', op: 'scale', v: out.map((x) => x / 100) as [number, number, number], label: `Skalieren ${out.map((x) => fmt(x) + ' %').join(' / ')}` }); continue;
      }
      if (/^(teil|schneid|trenn)/.test(s)) {
        const a = axisOf(s) ?? 2;
        const pct = /%/.test(s) ? nums(s).find((x) => x > 0 && x < 100) ?? null : null;
        const pos = pct == null ? (after(s, `${'xyz'[a]}\\s*(?:=|bei)?|bei|auf|höhe`) ?? null) : null;
        actions.push({ kind: 'split', axis: a, pos, pct: pos == null && pct == null ? 50 : pct, label: `Teilen quer zu ${'XYZ'[a]} ${pos != null ? `bei ${fmt(pos)} mm` : `bei ${fmt(pct ?? 50)} %`}` }); continue;
      }
      const w = where(s);
      if (/magnet/.test(s)) {
        m = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/.exec(s);
        const d = m ? +m[1] : nums(s)[0] ?? 6, h = m ? +m[2] : 2;
        actions.push({ kind: 'conn', id: 'magnet', p: { d, h, c: 0.1, extra: 0.1 }, where: w, label: `Magnet-Tasche ${fmt(d)} × ${fmt(h)} mm ${whereLabel(w)}` }); continue;
      }
      if (/gewinde|einschmelz|insert/.test(s)) { const size = msize(s) ?? 3; actions.push({ kind: 'conn', id: 'insert', p: { size, extra: 1 }, where: w, label: `Gewindeeinsatz M${M_SIZES[size - 1]} ${whereLabel(w)}` }); continue; }
      if (/mutter/.test(s)) { const size = msize(s) ?? 3; actions.push({ kind: 'conn', id: 'nut', p: { size, len: after(s, 'loch|länge|tief') ?? 8, c: 0.15, rot: 0 }, where: w, label: `Mutternfalle M${M_SIZES[size - 1]} ${whereLabel(w)}` }); continue; }
      if (/senk/.test(s)) {
        const size = msize(s);
        const d1 = size ? M_SIZES[size - 1] * 2 + 0.6 : nums(s)[0] ?? 6.6, d2 = size ? M_SIZES[size - 1] + 0.4 : d1 / 2;
        const z = (d1 - d2) / 2; // 90°-Senkung
        actions.push({ kind: 'shape', shape: 'cone', op: 'sub', p: { d1: d2, d2: d1, z }, sink: z, where: w, label: `Senkung ${size ? `M${M_SIZES[size - 1]}` : `Ø ${fmt(d1)} mm`} (90°) ${whereLabel(w)}` });
        if (size) actions.push({ kind: 'shape', shape: 'cyl', op: 'sub', p: { d: d2, z: after(s, 'tief|länge') ?? 15, seg: 48 }, sink: after(s, 'tief|länge') ?? 15, where: w, label: `Durchgangsloch Ø ${fmt(d2)} mm` });
        continue;
      }
      if (/schraub/.test(s)) {
        const size = msize(s) ?? 3;
        actions.push({ kind: 'conn', id: 'screw', p: { size, len: after(s, 'tief|länge|lang') ?? 12, cb: /ohne/.test(s) ? 0 : 1 }, where: w, label: `Schraubenloch M${M_SIZES[size - 1]} ${whereLabel(w)}` }); continue;
      }
      if (/^text|gravier|präg/.test(s)) {
        const txt = quoted?.[1] ?? /text\s+(\S+)/i.exec(raw)?.[1];
        if (!txt) throw new Error('Welcher Text? z. B. Text KOSCHI 6 mm gravieren');
        const size = after(s, `${txt.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) ?? nums(s.replace(txt.toLowerCase(), ''))[0] ?? 8;
        const emb = /präg|erhaben|hinzu/.test(s);
        const depth = after(s, 'tief|hoch|höhe') ?? (emb ? 0.8 : 0.8);
        actions.push({ kind: 'shape', shape: 'text', op: emb ? 'add' : 'sub', p: { size, z: depth }, sink: emb ? 0.2 : depth, text: txt, where: w, label: `Text „${txt}“ ${fmt(size)} mm ${emb ? 'prägen' : 'gravieren'} (${fmt(depth)} mm) ${whereLabel(w)}` }); continue;
      }
      if (/bohr|loch/.test(s)) {
        const d = after(s, 'bohrung|loch|durchmesser|d') ?? nums(s)[0];
        if (d == null) throw new Error('Durchmesser fehlt, z. B. Bohrung 8 mm');
        const through = /durch/.test(s);
        const depth = through ? 500 : after(s, 'tief|tiefe') ?? 10;
        actions.push({ kind: 'shape', shape: 'cyl', op: 'sub', p: { d, z: depth, seg: 64 }, sink: depth, where: w, label: `Bohrung Ø ${fmt(d)} mm ${through ? 'durchgehend' : `${fmt(depth)} mm tief`} ${whereLabel(w)}` }); continue;
      }
      if (/tasche|aussparung|nut\b/.test(s)) {
        m = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/.exec(s);
        if (!m) throw new Error('Maße fehlen, z. B. Tasche 20 x 10 tief 3');
        const depth = after(s, 'tief|tiefe') ?? 3;
        actions.push({ kind: 'shape', shape: 'box', op: 'sub', p: { x: +m[1], y: +m[2], z: depth, r: 0 }, sink: depth, where: w, label: `Tasche ${fmt(+m[1])} × ${fmt(+m[2])} mm, ${fmt(depth)} mm tief ${whereLabel(w)}` }); continue;
      }
      if (/zapfen|stift|zylinder|säule/.test(s)) {
        m = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/.exec(s);
        const d = m ? +m[1] : after(s, 'zapfen|stift|zylinder|säule|durchmesser') ?? nums(s)[0] ?? 8;
        const h = m ? +m[2] : after(s, 'hoch|höhe|lang|länge') ?? 10;
        actions.push({ kind: 'shape', shape: 'cyl', op: 'add', p: { d, z: h, seg: 64 }, sink: 0.2, where: w, label: `Zapfen Ø ${fmt(d)} × ${fmt(h)} mm ${whereLabel(w)}` }); continue;
      }
      if (/quader|block|würfel|steg|rippe/.test(s)) {
        m = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/.exec(s);
        const n = nums(s);
        const [x, y, z] = m ? [+m[1], +m[2], +m[3]] : /würfel/.test(s) ? [n[0] ?? 10, n[0] ?? 10, n[0] ?? 10] : [n[0] ?? 20, n[1] ?? 10, n[2] ?? 5];
        actions.push({ kind: 'shape', shape: 'box', op: 'add', p: { x, y, z, r: 0 }, sink: 0.2, where: w, label: `Quader ${fmt(x)} × ${fmt(y)} × ${fmt(z)} mm ${whereLabel(w)}` }); continue;
      }
      if (/kugel/.test(s)) { const d = nums(s)[0] ?? 15; const sub = /abzieh|mulde|ausspar/.test(s); actions.push({ kind: 'shape', shape: 'sphere', op: sub ? 'sub' : 'add', p: { d }, sink: sub ? d / 2 : d / 4, where: w, label: `Kugel Ø ${fmt(d)} mm ${sub ? 'abziehen' : 'hinzufügen'} ${whereLabel(w)}` }); continue; }
      errors.push(`Nicht verstanden: „${raw}“`);
    } catch (e) { errors.push(`${raw}: ${(e as Error).message}`); }
  }
  return { actions, errors };
}
