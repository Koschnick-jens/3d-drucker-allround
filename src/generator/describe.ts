/**
 * Text → parametrisches Teil: einfache deutsche Beschreibungen in Generator + Werte übersetzen.
 * Kein KI-Modell – Schlüsselwörter und Zahlen, damit es offline und immer gleich funktioniert.
 */
export interface Described { gen: string; params: Record<string, number>; texts?: Record<string, string>; summary: string }

const num = (s: string) => parseFloat(s.replace(',', '.'));
const N = '(\\d+(?:[.,]\\d+)?)';

/** Zahl nach einem Stichwort, z. B. „wand 2“, „wandstärke: 2,4 mm“ oder „2 mm wand“ */
function after(t: string, words: string[]): number | undefined {
  for (const w of words) {
    const m = t.match(new RegExp(`${w}\\w*\\s*(?:von|=|:)?\\s*${N}`)) ?? t.match(new RegExp(`${N}\\s*(?:mm)?\\s*${w}`));
    if (m) return num(m[1]);
  }
  return undefined;
}
/** „80x50x30“, „80 × 50 × 30 mm“, „80 mal 50“ */
function dims(t: string): number[] {
  const m = t.match(new RegExp(`${N}\\s*(?:x|×|\\*|mal)\\s*${N}(?:\\s*(?:x|×|\\*|mal)\\s*${N})?`));
  return m ? [m[1], m[2], m[3]].filter(Boolean).map(num) : [];
}
const zaehne = (t: string) => { const m = t.match(new RegExp(`${N}\\s*z(?:ä|a)hne`)); return m ? num(m[1]) : after(t, ['zähne', 'zahnzahl']); };
const quoted = (raw: string) => raw.match(/[„"“']([^"“”']+)["“”']/)?.[1];

export function describe(raw: string): Described | { error: string } {
  const t = raw.toLowerCase();
  const d = dims(t);
  const firstMm = (() => { const m = t.match(new RegExp(`${N}\\s*mm`)); return m ? num(m[1]) : undefined; })();
  const set = (o: Record<string, number | undefined>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !isNaN(v))) as Record<string, number>;
  const mm = (v?: number) => (v === undefined ? '' : `${String(v).replace('.', ',')} mm`);

  if (/(box|kiste|dose|schachtel|behälter|kasten)/.test(t)) {
    const p = set({ w: d[0] ?? after(t, ['breite']), d: d[1] ?? after(t, ['tiefe']), h: d[2] ?? after(t, ['höhe', 'hoch']), t: after(t, ['wand']), r: after(t, ['radius', 'ecke']), c: after(t, ['spiel']) });
    return { gen: 'box', params: p, summary: `Box ${[p.w, p.d, p.h].filter(Boolean).join(' × ')} mm${p.t ? ', Wand ' + mm(p.t) : ''}` };
  }
  if (/(zahnrad|ritzel|gear)/.test(t)) {
    const p = set({ m: after(t, ['modul', 'm']), z: zaehne(t), h: after(t, ['dicke', 'breite', 'stärke']), bore: after(t, ['bohrung', 'welle', 'loch']) });
    if (/ohne abflachung|rund/.test(t)) p.flat = 0;
    return { gen: 'gear', params: p, summary: `Zahnrad${p.z ? ' ' + p.z + ' Zähne' : ''}${p.m ? ', Modul ' + String(p.m).replace('.', ',') : ''}${p.bore ? ', Bohrung ' + mm(p.bore) : ''}` };
  }
  if (/(winkel|halter|bracket)/.test(t)) {
    const p = set({ l: after(t, ['schenkel', 'länge', 'winkel']) ?? d[0], b: after(t, ['breite']) ?? d[1], t: after(t, ['stärke', 'dicke']), hd: after(t, ['loch', 'bohrung', 'schraube m']) });
    if (/m3\b/.test(t)) p.hd = 3.4; if (/m4\b/.test(t)) p.hd = 4.4; if (/m5\b/.test(t)) p.hd = 5.3; if (/m6\b/.test(t)) p.hd = 6.4;
    if (/ohne rippe/.test(t)) p.rib = 0;
    if (/ohne nut|ohne 2020/.test(t)) p.slot = 0;
    return { gen: 'bracket', params: p, summary: `L-Winkel${p.l ? ' ' + mm(p.l) : ''}${p.hd ? ', Loch ' + mm(p.hd) : ''}` };
  }
  if (/(schild|namensschild|türschild|etikett)/.test(t)) {
    const txt = quoted(raw) ?? raw.replace(/.*?(schild|etikett)\s*(mit\s*(text|aufschrift)?)?\s*/i, '').replace(new RegExp(`${N}\\s*(x|×)\\s*${N}.*`), '').trim();
    const p = set({ w: d[0] ?? after(t, ['breite']), h: d[1] ?? after(t, ['höhe']), fs: after(t, ['schrift']) });
    return { gen: 'plate', params: p, texts: txt ? { txt: txt.slice(0, 40) } : undefined, summary: `Schild „${txt || 'KoschiPrint'}“${p.w ? ' ' + [p.w, p.h].filter(Boolean).join(' × ') + ' mm' : ''}` };
  }
  if (/(lager|608|kugellager)/.test(t)) {
    const p = set({ od: after(t, ['außen', 'aussen', 'durchmesser', 'ø']) ?? (/608/.test(t) ? 22 : undefined), bw: after(t, ['breite']) });
    return { gen: 'bearing', params: p, summary: `Lagergehäuse${p.od ? ' Ø ' + mm(p.od) : ''}` };
  }
  if (/(fuß|fuss|füße|dämpfer|puffer)/.test(t)) {
    const p = set({ d1: after(t, ['durchmesser', 'ø', 'unten']) ?? d[0] ?? firstMm, h: after(t, ['höhe', 'hoch']) ?? d[1] });
    return { gen: 'foot', params: p, summary: `Fuß${p.d1 ? ' Ø ' + mm(p.d1) : ''}${p.h ? ', ' + mm(p.h) + ' hoch' : ''}` };
  }
  if (/(kabel|clip)/.test(t)) return { gen: 'clip', params: set({ cd: after(t, ['kabel', 'ø', 'durchmesser']) }), summary: 'Kabelclip' };
  if (/(schnapp|rast|klick)/.test(t)) return { gen: /stift|niete/.test(t) ? 'pin' : 'snap', params: {}, summary: /stift|niete/.test(t) ? 'Klick-Stift' : 'Schnapphaken' };
  if (/schwalben/.test(t)) return { gen: 'dovetail', params: {}, summary: 'Schwalbenschwanz' };
  if (/(toleranz|passung|spiel test)/.test(t)) return { gen: 'tol', params: {}, summary: 'Toleranztest' };
  if (/(lithophan|lichtbild)/.test(t)) return { gen: 'litho', params: set({ w: after(t, ['breite']) ?? d[0] }), summary: 'Lithophane (Foto wählen)' };
  if (/(relief|prägung)/.test(t)) return { gen: 'relief', params: set({ w: after(t, ['breite']) ?? d[0] }), summary: 'Relief (Foto wählen)' };
  if (/(ausstecher|stempel|silhouette|schablone|logo|umriss)/.test(t)) {
    const mode = /stempel/.test(t) ? 1 : /ausstecher/.test(t) ? 2 : /schablone/.test(t) ? 3 : 0;
    return { gen: 'contour', params: set({ mode, w: after(t, ['breite']) ?? d[0] ?? firstMm, h: after(t, ['höhe', 'hoch']) }), summary: ['Schild/Silhouette', 'Stempel', 'Ausstecher', 'Schablone'][mode] + ' (Bild wählen)' };
  }
  if (/(farb|hueforge|mehrfarbig)/.test(t)) return { gen: 'layers', params: set({ levels: after(t, ['farben']) ?? (t.match(/(\d)\s*farb/) ? num(t.match(/(\d)\s*farb/)![1]) : undefined), w: after(t, ['breite']) ?? d[0] }), summary: 'Farbschicht-Bild (Foto wählen)' };
  return { error: 'Nicht erkannt. Beispiele: „Box 80x50x30 Wand 2“, „Zahnrad Modul 1,5 mit 30 Zähnen Bohrung 5“, „L-Winkel 40 M5“, „Schild "Werkstatt" 120x40“, „Fuß 40 mm 15 hoch“, „Ausstecher 70 mm“.' };
}
