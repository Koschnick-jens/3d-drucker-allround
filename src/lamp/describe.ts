/** Text → Lampe, z. B. „Tischlampe Spiralschirm 20 cm GU10 PETG“. Läuft lokal, ohne KI-Dienst. */
import { DEFAULT_SPEC, type LampSpec, type Surface, type Profile } from './shades';
import { LIGHTS } from './data';

const num = (s: string) => parseFloat(s.replace(',', '.'));
const len = (v: string, unit?: string) => (unit && /^cm/i.test(unit) ? num(v) * 10 : num(v));

const SURF: [RegExp, Surface][] = [
  [/spiral|verdreht|twist|gedreht/, 'spirale'], [/voronoi|zellen|organisch/, 'voronoi'], [/wabe|hex|sechseck|loch/, 'waben'],
  [/falt|plissee|origami|papier/, 'falten'], [/low.?poly|facett|kristall|diamant/, 'facetten'], [/well|ripple|riffel/, 'welle'],
  [/litho|lithophan|foto|photo|bild/, 'litho'], [/mond|moon|krater/, 'mond'], [/pilz|fliegenpilz|toadstool|mushroom/, 'pilz'], [/glatt|schlicht|einfach/, 'glatt'],
];
const PROF: [RegExp, Profile][] = [
  [/kugel|ball|globe/, 'kugel'], [/glocke|bell/, 'glocke'], [/trichter|nach oben breit|oben breit/, 'trichter'],
  [/kegel|konisch|unten breit/, 'kegel'], [/zylind|rohr|säule|gerade/, 'zyl'], [/bauch|vase|tonne/, 'bauch'],
];
const LIGHT: [RegExp, string, string?][] = [
  [/gu.?10/, 'gu10'], [/gu.?5[.,]?3|mr.?16/, 'gu53'], [/gy.?6[.,]?35/, 'gy635'], [/\bg4\b/, 'g4'], [/\bg9\b/, 'g9'], [/\be.?14\b/, 'e14'], [/\be.?27\b/, 'e27'],
  [/\be.?10\b/, 'e10'], [/gx.?53/, 'gx53'], [/\bb.?22\b/, 'b22'], [/\bb.?15\b/, 'b15'], [/g23/, 'g23'], [/r7s/, 'r7s'],
  [/filament.?led|led.?filament|leuchtfaden|flexibl/, 'strip'], [/streifen|stripe|strip/, 'strip'], [/ws.?2812.?ring|led.?ring|neopixel.?ring/, 'ring'],
  [/kit.?001|mh.?001|lamp.?kit|bambu.?kit/, 'kit001'], [/teelicht|batterie/, 'tea'], [/\bcob\b/, 'cob'], [/\bsmd\b/, 'smd'], [/eigene fassung|meine fassung|keramik/, 'custom'],
];
const MATS: [RegExp, string][] = [[/petg/, 'petg'], [/\basa\b/, 'asa'], [/\babs\b/, 'abs'], [/\bpc\b|polycarb/, 'pc'], [/silk/, 'pla-silk'], [/\bpla\b/, 'pla']];

export interface Parsed { spec: LampSpec; understood: string[]; unknown: string[] }

export function parseLamp(text: string, base: LampSpec = DEFAULT_SPEC): Parsed {
  const t = ' ' + text.toLowerCase().replace(/ø/g, 'ø ') + ' ';
  const s: LampSpec = { ...base };
  const u: string[] = [];
  if (/häng|pendel|decke/.test(t)) { s.kind = 'pendant'; u.push('Hängelampe'); }
  else if (/nacht|kinder|klein/.test(t)) { s.kind = 'night'; s.h = 120; s.db = 90; s.dt = 80; s.baseH = 22; u.push('Nachtlicht (klein)'); }
  else if (/tisch|nachttisch|schreibtisch|steh/.test(t)) { s.kind = 'table'; u.push('Tischlampe'); }
  for (const [re, id] of SURF) if (re.test(t)) { s.surface = id; u.push(`Oberfläche: ${id}`); break; }
  for (const [re, id] of PROF) if (re.test(t)) { s.profile = id; u.push(`Form: ${id}`); break; }
  if (s.surface === 'mond' || s.surface === 'pilz') s.wall = s.surface === 'mond' ? 2 : 1.6;
  // Maße: „20 cm“ = Höhe, „Ø 15 cm“/„15 cm breit“ = Durchmesser, „20 x 15 cm“
  const dm = t.match(/(?:ø|durchmesser|breit(?:e)?)\s*(\d+(?:[.,]\d+)?)\s*(cm|mm)?/) ?? t.match(/(\d+(?:[.,]\d+)?)\s*(cm|mm)?\s*(?:breit|durchmesser|ø)/);
  if (dm) { const d = len(dm[1], dm[2] ?? 'cm'); if (d > 20 && d < 400) { const k = s.dt / s.db; s.db = d; s.dt = Math.round(d * k); u.push(`Ø ${Math.round(d)} mm`); } }
  const hm = [...t.matchAll(/(\d+(?:[.,]\d+)?)\s*(cm|mm)/g)].find((m) => !dm || m.index! < dm.index! || m.index! >= dm.index! + dm[0].length);
  if (hm) {
    const h = len(hm[1], hm[2]);
    if (h > 40 && h < 400) { const r = s.db / s.h; s.h = h; if (!dm) { s.db = Math.round(Math.min(260, Math.max(60, h * r))); s.dt = Math.round(s.db * (base.dt / base.db)); } u.push(`Höhe ${Math.round(h)} mm`); }
  }
  const nm = t.match(/(\d+)\s*(?:rippen|wellen|falten|facetten|krater|zacken|spalten)/); if (nm) { s.n = Math.min(60, Math.max(3, +nm[1])); u.push(`${s.n} Rippen/Elemente`); }
  const tw = t.match(/(\d+)\s*°/); if (tw) { s.twist = Math.min(720, +tw[1]); u.push(`Verdrehung ${s.twist}°`); }
  const wm = t.match(/wand\s*(\d+(?:[.,]\d+)?)/); if (wm) { s.wall = Math.min(5, Math.max(0.8, num(wm[1]))); u.push(`Wand ${s.wall} mm`); }
  for (const [re, id] of LIGHT) if (re.test(t)) {
    s.lightId = id; const def = LIGHTS.find((l) => l.id === id)!; s.bulbId = def.bulbs[0]?.id ?? ''; u.push(`Licht: ${def.name}`); break;
  }
  for (const [re, id] of MATS) if (re.test(t)) { s.material = id; u.push(`Material: ${id.toUpperCase()}`); break; }
  const jx: [RegExp, LampSpec['join'], string][] = [[/magnet/, 'magnet', 'Magnete'], [/schraub/, 'screw', 'Schrauben'], [/bajonett|drehversch/, 'bayonet', 'Bajonett'], [/schiebe/, 'slide', 'Schiebeboden'], [/steckrand|klemm/, 'lip', 'Steckrand']];
  for (const [re, id, name] of jx) if (re.test(t)) { s.join = id; u.push(`Boden: ${name}`); break; }
  if (s.profile === 'kegel' && s.dt >= s.db * 0.8) { s.dt = Math.round(s.db * 0.6); }
  if (s.profile === 'trichter' && s.dt <= s.db) { [s.db, s.dt] = [Math.round(s.dt * 0.75), Math.round(s.db * 1.1)]; }
  if (s.profile === 'zyl') s.dt = s.db;
  // nicht verstandene Wörter
  const known = /tisch|lampe|schirm|hänge|nacht|cm|mm|ø|mit|und|für|eine?n?|der|die|das|aus|in|hoch|breit|boden|fassung|licht|led|magnet|schraub|bajonett|schiebe|steckrand|\d/;
  const unknown = text.split(/\s+/).filter((w) => w.length > 2 && !known.test(w.toLowerCase()) && !u.some((x) => x.toLowerCase().includes(w.toLowerCase())) && ![...SURF, ...PROF].some(([re]) => re.test(w.toLowerCase())) && !LIGHT.some(([re]) => re.test(' ' + w.toLowerCase() + ' ')) && !MATS.some(([re]) => re.test(' ' + w.toLowerCase() + ' ')));
  return { spec: s, understood: u, unknown };
}

export const LAMP_EXAMPLES = [
  'Tischlampe Spiralschirm 20 cm GU10 PETG',
  'Nachtlicht Mond 12 cm LED-Ring',
  'Hängelampe Faltpapier Ø 22 cm E27 PETG',
  'Tischlampe Voronoi Kugel 18 cm LED-Filament',
  'Pilz 22 cm GU10 Magnet',
  'Tischlampe Low-Poly Kegel 25 cm E14 12 Facetten',
  'Tischlampe Wellen Zylinder 15 cm LED-Streifen',
  'Lithophane Zylinder 12 cm Kit 001',
];
