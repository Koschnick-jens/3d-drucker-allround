import type { ManifoldToplevel, Manifold, Mat4, CrossSection } from 'manifold-3d';

/**
 * Verbindungselemente, die in ein vorhandenes Modell eingesetzt werden.
 * Jedes Element wird in einem lokalen System gebaut: Ursprung auf der Oberfläche,
 * +Z zeigt aus dem Modell heraus (Flächennormale), X/Y liegen in der Fläche.
 * „cut“ wird abgezogen (Tasche, Loch, Nut), „add“ wird angesetzt (Zapfen, Haken, Feder).
 */
export interface CParam { key: string; label: string; min: number; max: number; step: number; def: number; unit?: string; options?: string[] }
export interface ConnDef {
  id: string; name: string; icon: string; op: 'cut' | 'add'; group: 'Taschen & Löcher' | 'Steckverbinder' | 'Klick & Bajonett' | 'Lampe';
  desc: string; tip: string; params: CParam[];
  /** Gegenstück, das im anderen Teil eingesetzt werden muss (id). */
  mate?: string;
  local: (w: ManifoldToplevel, p: Record<string, number>) => Manifold;
}
export interface Placed { id: number; kind: string; p: Record<string, number>; pos: [number, number, number]; n: [number, number, number] }

const M = ['M2', 'M2,5', 'M3', 'M4', 'M5', 'M6'];
const MSIZE = [2, 2.5, 3, 4, 5, 6];
/** Gewindeeinsätze zum Einschmelzen (Richtwerte gängiger Hersteller, z. B. Ruthex/CNC Kitchen): Loch-Ø, Länge. */
const INSERT: [number, number][] = [[3.2, 4], [3.6, 5.7], [4.0, 5.7], [5.6, 8.1], [6.4, 9.5], [8.0, 12.7]];
/** Sechskantmutter ISO 4032: Schlüsselweite, Höhe. */
const NUT: [number, number][] = [[4, 1.6], [5, 2], [5.5, 2.4], [7, 3.2], [8, 4.7], [10, 5.2]];
/** Zylinderkopf ISO 4762: Kopf-Ø, Kopfhöhe. */
const HEAD: [number, number][] = [[3.8, 2], [4.5, 2.5], [5.5, 3], [7, 4], [8.5, 5], [10, 6]];
const sizeParam = (def = 3): CParam => ({ key: 'size', label: 'Gewinde', min: 1, max: 6, step: 1, def, options: M });
const rotParam: CParam = { key: 'rot', label: 'Drehung um die Normale', min: 0, max: 180, step: 15, def: 0, unit: '°' };

const cyl = (w: ManifoldToplevel, h: number, r1: number, r2 = r1, seg = 48) => w.Manifold.cylinder(h, r1, r2, seg);
const rad = (d: number) => (d * Math.PI) / 180;

/** Schwalbenschwanz-Profil in der XZ-Ebene, entlang Y ausgedehnt (Länge len, mittig). sign=+1 wächst nach +Z, -1 nach -Z. */
function dovetail(w: ManifoldToplevel, a: number, h: number, ang: number, len: number, grow: number, sign: 1 | -1, embed: number) {
  const top = a + 2 * h * Math.tan(rad(ang));
  const pts: [number, number][] = [[-a / 2 - grow, -embed], [a / 2 + grow, -embed], [top / 2 + grow, h + grow], [-top / 2 - grow, h + grow]];
  // Profil in XY bauen (y = Höhe), entlang Z extrudieren, dann so drehen, dass Höhe → ±Z und Länge → Y
  const prof = new w.CrossSection([pts]).extrude(len).translate([0, 0, -len / 2]);
  const up = prof.rotate([90, 0, 0]);
  return sign > 0 ? up : up.rotate([180, 0, 0]);
}

/** Schnapphaken als Profil in der XZ-Ebene (Balken entlang +Z), Breite b entlang Y. */
function hookProfile(w: ManifoldToplevel, L: number, t: number, y: number, beta: number, b: number) {
  const ramp = y / Math.tan(rad(30)), back = beta >= 89.9 ? 0 : y / Math.tan(rad(beta));
  const hs = L - ramp - 0.6 - back;
  const beam = w.CrossSection.square([t, L + 1]).translate([-t / 2, -1]);
  const hook = new w.CrossSection([[[t / 2, hs], [t / 2 + y, hs + back], [t / 2 + y, L - ramp], [t / 2, L]]]);
  // Fuß mit Verrundung gegen Kerbbruch
  const fillet = new w.CrossSection([[[-t / 2 - 1.2, -1], [t / 2 + 1.2, -1], [t / 2, 1.2], [-t / 2, 1.2]]]);
  const prof = w.CrossSection.union([beam, hook, fillet]);
  // XY-Profil (y = Höhe) → Extrusion b entlang Z → Höhe nach Z, Breite nach Y drehen
  return prof.extrude(b).translate([0, 0, -b / 2]).rotate([90, 0, 0]);
}

export const CONNS: ConnDef[] = [
  { id: 'gu10', name: 'GU10-Fassung', icon: '💡', op: 'cut', group: 'Lampe',
    desc: 'Platz für GU10-Keramikfassung und Leuchtmittel mit Kabelkanal. Alles, was über der Fassung im Weg ist (z. B. eine gedruckte Kugel oder Finger), wird für das Leuchtmittel freigeschnitten. Drei Klemmrippen halten die Fassung stramm.',
    tip: 'Auf die Fläche klicken, auf der die Fassung sitzen soll – das Licht zeigt von der Fläche weg. „Fassung versenkt“ = wie tief sie in die Fläche eintaucht (0 = steht obendrauf). Fassung vorher nachmessen: runde Keramikfassungen gibt es mit ca. 25–35 mm Ø. Nur LED-GU10 verwenden (wenig Wärme); Halogen wird für PLA zu heiß. 230 V: Fassung mit Zugentlastung, Anschluss nur durch eine Elektrofachkraft.',
    params: [{ key: 'sockD', label: 'Fassung-Ø', min: 15, max: 45, step: 0.5, def: 30, unit: 'mm' }, { key: 'sockH', label: 'Fassung-Höhe', min: 8, max: 40, step: 0.5, def: 22, unit: 'mm' }, { key: 'sockIn', label: 'Fassung versenkt', min: 0, max: 40, step: 1, def: 22, unit: 'mm' },
      { key: 'bulbD', label: 'Leuchtmittel-Ø', min: 30, max: 60, step: 0.5, def: 50, unit: 'mm' }, { key: 'bulbL', label: 'Leuchtmittel-Länge über Fassung', min: 0, max: 80, step: 1, def: 48, unit: 'mm' },
      { key: 'cableD', label: 'Kabelkanal-Ø', min: 4, max: 14, step: 0.5, def: 8, unit: 'mm' }, { key: 'cable', label: 'Kabelkanal-Länge', min: 0, max: 200, step: 1, def: 40, unit: 'mm' },
      { key: 'ribs', label: 'Klemmrippen', min: 0, max: 1, step: 1, def: 1, options: ['ohne', 'mit'] }, { key: 'c', label: 'Spiel je Seite', min: 0, max: 1, step: 0.1, def: 0.4, unit: 'mm' }],
    local: (w, p) => {
      const parts: Manifold[] = [];
      const z0 = -p.sockIn, top = z0 + p.sockH;
      let sock = cyl(w, p.sockH + 0.6, p.sockD / 2 + p.c, p.sockD / 2 + p.c, 72).translate([0, 0, z0]);
      if (p.ribs && p.sockIn > 2) {
        // Rippen stehen 0,2 mm in die Fassung hinein → Presssitz (nur im versenkten Bereich)
        const rr = 1.2, at = p.sockD / 2 + p.c + rr - (p.c + 0.2);
        const rib = cyl(w, Math.min(p.sockIn, p.sockH) - 1, rr, rr, 16).translate([at, 0, z0]);
        sock = sock.subtract(w.Manifold.union([0, 120, 240].map((a) => rib.rotate([0, 0, a]))));
      }
      parts.push(sock);
      if (p.bulbL > 0) parts.push(cyl(w, p.bulbL + 0.5, p.bulbD / 2 + p.c, p.bulbD / 2 + p.c, 96).translate([0, 0, top - 0.1]));
      if (p.cable > 0) parts.push(cyl(w, p.cable + 0.6, p.cableD / 2, p.cableD / 2, 32).translate([0, 0, z0 - p.cable]));
      return w.Manifold.union(parts);
    } },
  { id: 'magnet', name: 'Magnet-Tasche', icon: '🧲', op: 'cut', group: 'Taschen & Löcher',
    desc: 'Runde Tasche für Scheibenmagnete (z. B. 6×2, 8×3, 10×3 mm) – zum Einkleben oder Einpressen.',
    tip: 'Spiel 0,1–0,15 mm = Presssitz, 0,2–0,3 mm = Einkleben. Gegenstück: gleiche Tasche im anderen Teil, Polung vor dem Kleben prüfen! Für eingeschlossene Magnete die Tasche 0,4 mm tiefer setzen und im Slicer bei der passenden Schicht pausieren.',
    params: [{ key: 'd', label: 'Magnet-Ø', min: 2, max: 30, step: 0.5, def: 6, unit: 'mm' }, { key: 'h', label: 'Magnethöhe', min: 1, max: 15, step: 0.5, def: 2, unit: 'mm' }, { key: 'c', label: 'Spiel je Seite', min: 0, max: 0.4, step: 0.05, def: 0.1, unit: 'mm' }, { key: 'extra', label: 'Zusätzliche Tiefe', min: 0, max: 2, step: 0.1, def: 0.1, unit: 'mm' }],
    local: (w, p) => cyl(w, p.h + p.extra + 0.6, p.d / 2 + p.c, p.d / 2 + p.c, 64).translate([0, 0, -(p.h + p.extra)]) },
  { id: 'insert', name: 'Gewindeeinsatz (Einschmelzmutter)', icon: '🔩', op: 'cut', group: 'Taschen & Löcher',
    desc: 'Bohrung für Einschmelz-Gewindeeinsätze mit Fase – mit dem Lötkolben eindrücken.',
    tip: 'Richtwerte für gängige Einsätze (Ruthex/CNC Kitchen). Maße deines Herstellers prüfen. Mindestens 3 Wände um das Loch, sonst reißt es beim Einschmelzen.',
    params: [sizeParam(3), { key: 'extra', label: 'Zusätzliche Tiefe', min: 0, max: 10, step: 0.5, def: 1, unit: 'mm' }],
    local: (w, p) => {
      const [d, l] = INSERT[p.size - 1], depth = l + p.extra;
      return cyl(w, depth + 0.6, d / 2).translate([0, 0, -depth]).add(cyl(w, 0.8, d / 2, d / 2 + 0.5).translate([0, 0, -0.6]).add(cyl(w, 0.6, d / 2 + 0.5)));
    } },
  { id: 'screw', name: 'Schraubenloch mit Senkung', icon: '🪛', op: 'cut', group: 'Taschen & Löcher',
    desc: 'Durchgangsloch für Zylinderkopfschrauben (ISO 4762) mit optionaler Kopfsenkung.',
    tip: 'Durchgangsloch = Nenn-Ø + 0,4 mm. Bei Löchern quer zur Druckrichtung hilft eine leicht ovale Form; für senkrechte Löcher passt es so.',
    params: [sizeParam(3), { key: 'len', label: 'Lochtiefe', min: 2, max: 80, step: 1, def: 12, unit: 'mm' }, { key: 'cb', label: 'Kopfsenkung', min: 0, max: 1, step: 1, def: 1, options: ['ohne', 'mit'] }],
    local: (w, p) => {
      const m = MSIZE[p.size - 1], [hd, hh] = HEAD[p.size - 1];
      let s = cyl(w, p.len + 0.6, (m + 0.4) / 2).translate([0, 0, -p.len]);
      if (p.cb) s = s.add(cyl(w, hh + 0.9, (hd + 0.6) / 2).translate([0, 0, -(hh + 0.3)]));
      return s;
    } },
  { id: 'nut', name: 'Mutternfalle (Sechskant)', icon: '⬡', op: 'cut', group: 'Taschen & Löcher',
    desc: 'Sechskant-Tasche für eine Mutter (ISO 4032) mit Schraubenloch dahinter.',
    tip: 'Mutter von der Oberfläche einlegen. Spiel 0,15 mm hält die Mutter verdrehsicher; bei Überkopf-Taschen im Slicer „Brückenschicht“ prüfen.',
    params: [sizeParam(3), { key: 'len', label: 'Schraubenloch dahinter', min: 0, max: 60, step: 1, def: 8, unit: 'mm' }, { key: 'c', label: 'Spiel je Seite', min: 0, max: 0.4, step: 0.05, def: 0.15, unit: 'mm' }, rotParam],
    local: (w, p) => {
      const [af, nh] = NUT[p.size - 1], m = MSIZE[p.size - 1];
      const R = (af / 2 + p.c) / Math.cos(Math.PI / 6);
      let s = cyl(w, nh + 0.3 + 0.6, R, R, 6).translate([0, 0, -(nh + 0.3)]);
      if (p.len > 0) s = s.add(cyl(w, p.len + 0.6, (m + 0.4) / 2).translate([0, 0, -(nh + 0.3 + p.len)]));
      return s.rotate([0, 0, p.rot]);
    } },
  { id: 'dowelhole', name: 'Passstift-Loch', icon: '⭕', op: 'cut', group: 'Steckverbinder', mate: 'peg',
    desc: 'Loch für Passstifte (gedruckt, Holzdübel oder Stahlstift) – zum Ausrichten geteilter Teile.',
    tip: 'Gegenstück: „Zapfen“ mit gleichem Ø oder ein separater Stift. Spiel 0,1 mm je Seite = stramm, 0,2 mm = leicht.',
    params: [{ key: 'd', label: 'Stift-Ø', min: 2, max: 20, step: 0.5, def: 5, unit: 'mm' }, { key: 'h', label: 'Tiefe', min: 2, max: 40, step: 0.5, def: 8, unit: 'mm' }, { key: 'c', label: 'Spiel je Seite', min: 0, max: 0.4, step: 0.05, def: 0.15, unit: 'mm' }],
    local: (w, p) => cyl(w, p.h + 0.6 + 0.3, p.d / 2 + p.c).translate([0, 0, -(p.h + 0.3)]).add(cyl(w, 0.6, p.d / 2 + p.c + 0.4, p.d / 2 + p.c).rotate([180, 0, 0])) },
  { id: 'peg', name: 'Zapfen', icon: '🔘', op: 'add', group: 'Steckverbinder', mate: 'dowelhole',
    desc: 'Runder Zapfen mit Einführfase, passt in das Passstift-Loch mit gleichem Ø.',
    tip: 'Zapfen stehend (in Druckrichtung) sind am stabilsten. Liegt der Zapfen waagerecht, lieber einen separaten Stift und zwei Löcher nehmen.',
    params: [{ key: 'd', label: 'Ø', min: 2, max: 20, step: 0.5, def: 5, unit: 'mm' }, { key: 'h', label: 'Höhe', min: 2, max: 40, step: 0.5, def: 7.5, unit: 'mm' }],
    local: (w, p) => cyl(w, p.h - 0.5 + 1, p.d / 2).translate([0, 0, -1]).add(cyl(w, 0.5, p.d / 2, p.d / 2 - 0.5).translate([0, 0, p.h - 0.5])) },
  { id: 'dtslot', name: 'Schwalbenschwanz-Nut', icon: '🔻', op: 'cut', group: 'Steckverbinder', mate: 'dttail',
    desc: 'Nut mit schrägen Flanken – die Feder wird seitlich eingeschoben und hält formschlüssig.',
    tip: 'Die Nut muss an mindestens einer Seite aus dem Modell herauslaufen, sonst lässt sich die Feder nicht einschieben (Länge groß genug wählen oder nahe an die Kante setzen).',
    params: [{ key: 'a', label: 'Halsbreite', min: 3, max: 30, step: 0.5, def: 8, unit: 'mm' }, { key: 'h', label: 'Tiefe', min: 2, max: 15, step: 0.5, def: 5, unit: 'mm' }, { key: 'ang', label: 'Flankenwinkel', min: 10, max: 30, step: 1, def: 15, unit: '°' }, { key: 'len', label: 'Länge', min: 5, max: 200, step: 1, def: 40, unit: 'mm' }, { key: 'c', label: 'Spiel', min: 0, max: 0.5, step: 0.05, def: 0.2, unit: 'mm' }, rotParam],
    local: (w, p) => dovetail(w, p.a, p.h, p.ang, p.len, p.c, -1, 0.6).rotate([0, 0, p.rot]) },
  { id: 'dttail', name: 'Schwalbenschwanz-Feder', icon: '🔺', op: 'add', group: 'Steckverbinder', mate: 'dtslot',
    desc: 'Feder mit schrägen Flanken, passt in die Nut mit gleichen Maßen.',
    tip: 'Feder und Nut mit gleicher Halsbreite, Tiefe und gleichem Winkel einsetzen – das Spiel steckt in der Nut. Flankenwinkel ≤ 20° druckt ohne Stützen.',
    params: [{ key: 'a', label: 'Halsbreite', min: 3, max: 30, step: 0.5, def: 8, unit: 'mm' }, { key: 'h', label: 'Höhe', min: 2, max: 15, step: 0.5, def: 5, unit: 'mm' }, { key: 'ang', label: 'Flankenwinkel', min: 10, max: 30, step: 1, def: 15, unit: '°' }, { key: 'len', label: 'Länge', min: 5, max: 200, step: 1, def: 40, unit: 'mm' }, rotParam],
    local: (w, p) => dovetail(w, p.a, p.h, p.ang, p.len, 0, 1, 0.8).rotate([0, 0, p.rot]) },
  { id: 'hook', name: 'Schnapphaken', icon: '🪝', op: 'add', group: 'Klick & Bajonett', mate: 'window',
    desc: 'Biegebalken mit Rasthaken, der in ein Fenster bzw. hinter eine Kante einrastet.',
    tip: 'Der Balken sollte beim Druck in der Schichtebene biegen (Balken liegend oder seitlich), sonst bricht er an einer Schichtgrenze. PETG/PA bevorzugen.',
    params: [{ key: 'L', label: 'Balkenlänge', min: 6, max: 40, step: 1, def: 14, unit: 'mm' }, { key: 't', label: 'Balkendicke', min: 1, max: 4, step: 0.1, def: 1.8, unit: 'mm' }, { key: 'b', label: 'Breite', min: 3, max: 25, step: 0.5, def: 6, unit: 'mm' }, { key: 'y', label: 'Hakentiefe', min: 0.4, max: 3, step: 0.1, def: 1, unit: 'mm' }, { key: 'beta', label: 'Haltewinkel (90 = fest)', min: 35, max: 90, step: 5, def: 90, unit: '°' }, rotParam],
    local: (w, p) => hookProfile(w, p.L, p.t, p.y, p.beta, p.b).rotate([0, 0, p.rot]) },
  { id: 'window', name: 'Rastfenster für Schnapphaken', icon: '🪟', op: 'cut', group: 'Klick & Bajonett', mate: 'hook',
    desc: 'Rechteckiger Durchbruch, durch den der Schnapphaken greift und dahinter einrastet.',
    tip: 'Wandstärke am Fenster ≈ Balkenlänge minus Hakenlänge (bei 14 mm Balken ca. 2–3 mm Wand). Gleiche Drehung wie beim Haken einstellen.',
    params: [{ key: 't', label: 'Balkendicke', min: 1, max: 4, step: 0.1, def: 1.8, unit: 'mm' }, { key: 'b', label: 'Breite', min: 3, max: 25, step: 0.5, def: 6, unit: 'mm' }, { key: 'y', label: 'Hakentiefe', min: 0.4, max: 3, step: 0.1, def: 1, unit: 'mm' }, { key: 'depth', label: 'Wandstärke (durch)', min: 1, max: 20, step: 0.5, def: 3, unit: 'mm' }, { key: 'c', label: 'Spiel', min: 0, max: 0.5, step: 0.05, def: 0.2, unit: 'mm' }, rotParam],
    local: (w, p) => w.Manifold.cube([p.t + p.y + 2 * p.c, p.b + 2 * p.c, p.depth + 1.2]).translate([-p.t / 2 - p.c, -p.b / 2 - p.c, -p.depth - 0.6]).rotate([0, 0, p.rot]) },
  { id: 'bayopeg', name: 'Bajonett-Zapfen', icon: '🔄', op: 'add', group: 'Klick & Bajonett', mate: 'bayosock',
    desc: 'Runder Zapfen mit zwei Nocken – einstecken, drehen, hält.',
    tip: 'Passt in die Bajonett-Aufnahme mit gleichem Ø, gleicher Höhe und Nockengröße. Stehend drucken; die kleinen Nocken brauchen keine Stützen.',
    params: [{ key: 'D', label: 'Ø', min: 8, max: 60, step: 1, def: 16, unit: 'mm' }, { key: 'H', label: 'Höhe', min: 4, max: 30, step: 0.5, def: 8, unit: 'mm' }, { key: 'lug', label: 'Nockengröße', min: 1, max: 4, step: 0.25, def: 1.5, unit: 'mm' }],
    local: (w, p) => {
      const r = p.D / 2, lw = Math.max(3, p.D * 0.22), lh = p.lug + 1;
      let s = cyl(w, p.H + 1 - 0.6, r, r, 72).translate([0, 0, -1]).add(cyl(w, 0.6, r, r - 0.6, 72).translate([0, 0, p.H - 0.6]));
      const lugB = w.Manifold.cube([p.lug + 0.5, lw, lh]).translate([r - 0.5, -lw / 2, p.H - 1 - lh]);
      // Unterseite der Nocke 45° anschrägen, damit sie ohne Stützen druckt
      const chamf = w.Manifold.cube([p.lug * 2, lw + 2, p.lug * 2]).rotate([0, 45, 0]).translate([r + p.lug, -lw / 2 - 1, p.H - 1 - lh - p.lug * 1.414]);
      const lug = lugB.subtract(chamf);
      return s.add(lug).add(lug.rotate([0, 0, 180]));
    } },
  { id: 'bayosock', name: 'Bajonett-Aufnahme', icon: '🔃', op: 'cut', group: 'Klick & Bajonett', mate: 'bayopeg',
    desc: 'Rundes Loch mit L-förmigen Führungen für den Bajonett-Zapfen.',
    tip: 'Zapfen bis zum Anschlag einstecken und um den Drehwinkel drehen. Gleiche Maße wie beim Zapfen einstellen, das Spiel steckt hier.',
    params: [{ key: 'D', label: 'Zapfen-Ø', min: 8, max: 60, step: 1, def: 16, unit: 'mm' }, { key: 'H', label: 'Zapfenhöhe', min: 4, max: 30, step: 0.5, def: 8, unit: 'mm' }, { key: 'lug', label: 'Nockengröße', min: 1, max: 4, step: 0.25, def: 1.5, unit: 'mm' }, { key: 'turn', label: 'Drehwinkel', min: 20, max: 90, step: 5, def: 40, unit: '°' }, { key: 'c', label: 'Spiel', min: 0.1, max: 0.5, step: 0.05, def: 0.25, unit: 'mm' }, rotParam],
    local: (w, p) => {
      const r = p.D / 2 + p.c, lw = Math.max(3, p.D * 0.22) + 2 * p.c, lh = p.lug + 1 + 2 * p.c, depth = p.H + 0.5;
      let s = cyl(w, depth + 0.6, r, r, 72).translate([0, 0, -depth]);
      const R = p.D / 2 + p.lug + p.c;
      // senkrechte Einführung von der Oberfläche bis zur Nockentiefe
      const z0 = -(p.H - 1 + p.c);
      const entry = w.Manifold.cube([R, lw, -z0 + 0.6]).translate([0, -lw / 2, z0]);
      const parts: Manifold[] = [];
      for (let a = 0; a <= p.turn + 0.01; a += 5) parts.push(w.Manifold.cube([R, lw, lh]).translate([0, -lw / 2, z0]).rotate([0, 0, a]));
      const ring = w.Manifold.union(parts);
      const one = entry.add(ring);
      s = s.add(one).add(one.rotate([0, 0, 180]));
      return s.rotate([0, 0, p.rot]);
    } },
];

/** Lokales Koordinatensystem an der Fläche → Weltmatrix (spaltenweise). */
export function frame(pos: [number, number, number], n: [number, number, number]): Mat4 {
  const l = Math.hypot(...n) || 1;
  const z = [n[0] / l, n[1] / l, n[2] / l];
  // u horizontal halten (für Seitenwände), auf Deckflächen entlang X
  let u = Math.abs(z[2]) > 0.9 ? [1, 0, 0] : [-z[1], z[0], 0];
  const d = u[0] * z[0] + u[1] * z[1] + u[2] * z[2];
  u = [u[0] - d * z[0], u[1] - d * z[1], u[2] - d * z[2]];
  const ul = Math.hypot(u[0], u[1], u[2]);
  u = u.map((x) => x / ul);
  const v = [z[1] * u[2] - z[2] * u[1], z[2] * u[0] - z[0] * u[2], z[0] * u[1] - z[1] * u[0]];
  return [u[0], u[1], u[2], 0, v[0], v[1], v[2], 0, z[0], z[1], z[2], 0, pos[0], pos[1], pos[2], 1];
}

export function placedBody(w: ManifoldToplevel, e: Placed): Manifold {
  const def = CONNS.find((c) => c.id === e.kind)!;
  return def.local(w, e.p).transform(frame(e.pos, e.n));
}

/** Setzt alle Elemente ein: erst Anbauten vereinigen, dann Taschen abziehen. */
export function applyAll(w: ManifoldToplevel, base: Manifold, list: Placed[]): Manifold {
  const adds = list.filter((e) => CONNS.find((c) => c.id === e.kind)?.op === 'add').map((e) => placedBody(w, e));
  const cuts = list.filter((e) => CONNS.find((c) => c.id === e.kind)?.op === 'cut').map((e) => placedBody(w, e));
  let m = adds.length ? w.Manifold.union([base, ...adds]) : base;
  if (cuts.length) m = m.subtract(w.Manifold.union(cuts));
  return m;
}

// ---------- Modell teilen mit Passstiften ----------
export interface SplitOpts { axis: 0 | 1 | 2; pct: number; n: number; d: number; depth: number; c: number }
export interface SplitResult { parts: Manifold[]; pins: Manifold | null; pinCount: number; warn: string | null; combined: Manifold }

function pointInPolys(x: number, y: number, polys: [number, number][][]) {
  let inside = false;
  for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Wählt n gut verteilte Punkte innerhalb des (eingerückten) Schnitts. */
export function pinSpots(w: ManifoldToplevel, m: Manifold, h: number, n: number, r: number): [number, number][] {
  const sec = m.slice(h).offset(-(r + 1.2), 'Round');
  if (sec.isEmpty() || sec.area() < 1) return [];
  const polys = sec.toPolygons() as unknown as [number, number][][];
  const b = sec.bounds();
  const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], step = Math.max(Math.max(sx, sy) / 40, 0.5);
  const cand: [number, number][] = [];
  for (let x = b.min[0]; x <= b.max[0]; x += step) for (let y = b.min[1]; y <= b.max[1]; y += step) if (pointInPolys(x, y, polys)) cand.push([x, y]);
  if (!cand.length) return [];
  const cx = cand.reduce((s, p) => s + p[0], 0) / cand.length, cy = cand.reduce((s, p) => s + p[1], 0) / cand.length;
  const pick: [number, number][] = [];
  const d2 = (a: [number, number], x: number, y: number) => (a[0] - x) ** 2 + (a[1] - y) ** 2;
  if (n === 1) { pick.push(cand.reduce((best, p) => (d2(p, cx, cy) < d2(best, cx, cy) ? p : best))); return pick; }
  pick.push(cand.reduce((best, p) => (d2(p, cx, cy) > d2(best, cx, cy) ? p : best)));
  while (pick.length < n) {
    let best: [number, number] | null = null, bd = -1;
    for (const p of cand) { const md = Math.min(...pick.map((q) => d2(q, p[0], p[1]))); if (md > bd) { bd = md; best = p; } }
    if (!best || bd < (2 * r + 3) ** 2) break;
    pick.push(best);
  }
  return pick;
}

export function splitWithPins(w: ManifoldToplevel, model: Manifold, o: SplitOpts): SplitResult {
  // Schnittachse nach Z drehen
  const rot: [number, number, number] = o.axis === 0 ? [0, -90, 0] : o.axis === 1 ? [90, 0, 0] : [0, 0, 0];
  let m = model.rotate(rot);
  const bb = m.boundingBox();
  const h = bb.min[2] + ((bb.max[2] - bb.min[2]) * o.pct) / 100;
  const r = o.d / 2;
  const spots = o.n > 0 ? pinSpots(w, m, h, o.n, r + o.c) : [];
  let warn: string | null = null;
  if (o.n > 0 && spots.length < o.n) warn = spots.length ? `Nur ${spots.length} von ${o.n} Stiften passen in die Schnittfläche.` : 'Die Schnittfläche ist zu schmal für Stifte dieses Durchmessers (um jeden Stift braucht es ca. 1,2 mm Wand) – kleineren Ø wählen oder Schnitt verschieben.';
  if (spots.length) m = m.subtract(w.Manifold.union(spots.map(([x, y]) => cyl(w, 2 * o.depth + 0.6, r + o.c).translate([x, y, h - o.depth - 0.3]))));
  const [upper, lower0] = m.splitByPlane([0, 0, 1], h);
  // Unterteil: bei Z-Schnitt normal stehen lassen, sonst Schnittfläche nach unten drehen
  const lower = o.axis === 2 ? lower0 : lower0.rotate([180, 0, 0]);
  const onBed = (x: Manifold) => { const b = x.boundingBox(); return x.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]); };
  const parts = [onBed(lower), onBed(upper)].filter((p) => !p.isEmpty());
  let pins: Manifold | null = null;
  if (spots.length) {
    const len = 2 * o.depth - 0.6, ch = Math.min(0.5, r * 0.3);
    const one = cyl(w, ch, r - ch, r).add(cyl(w, len - 2 * ch, r).translate([0, 0, ch])).add(cyl(w, ch, r, r - ch).translate([0, 0, len - ch]));
    pins = w.Manifold.union(spots.map((_, i) => one.translate([i * (o.d + 4), 0, 0])));
    pins = onBed(pins);
  }
  // nebeneinander anordnen
  const all = pins ? [...parts, pins] : parts;
  let x = 0; const placed: Manifold[] = [];
  for (const p of all) { const b = p.boundingBox(); placed.push(p.translate([x - b.min[0], 0, 0])); x += b.max[0] - b.min[0] + 10; }
  const combined = w.Manifold.union(placed);
  const cb = combined.boundingBox();
  const shift: [number, number, number] = [-(cb.min[0] + cb.max[0]) / 2, 0, 0];
  return { parts: placed.slice(0, parts.length).map((p) => p.translate(shift)), pins: pins ? placed[parts.length].translate(shift) : null, pinCount: spots.length, warn, combined: combined.translate(shift) };
}

// ---------- Bodenplatte mit Schnapphaken und Kabelkanal ----------
export type PlateJoin = 'snap' | 'dsnap' | 'bead' | 'bayonet' | 'ball' | 'lip' | 'slide' | 'pin' | 'magnet' | 'screw';
export interface PlateOpts { t: number; cavity: number; wall: number; hooks: number; L: number; y: number; beta: number; cableD: number; exit: number; c: number; join?: PlateJoin;
  /** ESP32-C3-SuperMini-Halter auf der Platte, USB-C-Buchse statt Kabelschlitz */
  esp?: boolean; usb?: boolean;
  /** ESP-Halter frei: Mitte x/y und Drehung (Grad); noExit: kein Kabelschlitz (Buchse sitzt woanders) */
  espPos?: { x: number; y: number; ang: number }; noExit?: boolean;
  /** Buchsentyp und Richtung (Grad, überschreibt exit) */
  usbType?: UsbType; exitAng?: number;
  /** Hohlraum-Decke als 45°-Dach (Standard), damit im Hohlraum keine Stützen nötig sind */
  roof?: boolean }
export type UsbType = 'usbc' | 'micro' | 'usba' | 'usbb' | 'dc';
/** Einbaubuchsen: Öffnung b × h (mm), Eckradius. Maße typischer Einbau-Module – vor dem Druck nachmessen. */
export const USB_TYPES: { id: UsbType; name: string; w: number; h: number; r: number; tip: string }[] = [
  { id: 'usbc', name: 'USB-C (Buchse)', w: 9.4, h: 3.6, r: 1.8, tip: 'Modern, verdrehsicher. Für reine Versorgung reicht ein 2-Pin-Modul (VBUS/GND, bis 3 A je nach Netzteil); einfache Netzteile liefern 5 V nur mit 5,1-kΩ-Widerständen an CC – fertige Module haben sie.' },
  { id: 'micro', name: 'Micro-USB (Buchse)', w: 8.2, h: 3.4, r: 0.8, tip: 'Alt, aber Kabel liegen überall herum. Max. ca. 1,8 A.' },
  { id: 'usba', name: 'USB-A (Buchse)', w: 13.6, h: 6.2, r: 0.5, tip: 'Groß und robust, z. B. wenn ein USB-A-Kabel fest an der Lampe bleibt. Max. ca. 2,4 A bei Netzteilen.' },
  { id: 'usbb', name: 'USB-B (Buchse)', w: 12.4, h: 11.4, r: 0.8, tip: 'Sehr robust (Drucker-Stecker), rastet fest ein.' },
  { id: 'dc', name: 'Hohlstecker 5,5 × 2,1 (Einbaubuchse)', w: 8.2, h: 8.2, r: 4.1, tip: 'Für Steckernetzteile 5–24 V. Einbaubuchse mit Mutter, Bohrung Ø 8 mm.' },
];

export interface JoinInfo { id: PlateJoin; name: string; icon: string; tip: string; hold: string; open: string; print: string; minWall: number; round?: boolean }
/** 10 Verbindungsarten Figur ↔ Bodenplatte mit ihren Besonderheiten. */
export const PLATE_JOINS: JoinInfo[] = [
  { id: 'snap', name: 'Schnapphaken', icon: '🪝', minWall: 3, tip: 'Biegebalken an der Platte rasten in Nuten im Fuß ein – ohne Werkzeug.',
    hold: 'mittel–hoch, je nach Haltewinkel', open: 'mit flachem Schraubendreher in der Nut', print: 'Haken stehen senkrecht auf der Platte – PETG/PA biegen sich am besten, PLA nur mit kurzem Hub.' },
  { id: 'dsnap', name: 'Doppel-Schnapphaken', icon: '🪝', minWall: 3, tip: 'Je Stelle zwei schmale Haken nebeneinander – doppelt so viel Haltekraft, kippt nicht.',
    hold: 'hoch', open: 'mühsam, eher dauerhaft', print: 'Wie Schnapphaken; die schmalen Balken brauchen ≥ 3 Wände bzw. 100 % Füllung.' },
  { id: 'bead', name: 'Ringschnapp (Wulst)', icon: '⭕', minWall: 3, tip: 'Umlaufender Rand mit Wulst, der in eine Rille im Fuß springt – wie ein Dosendeckel.',
    hold: 'mittel, rundum gleichmäßig, staubdicht', open: 'mit Fingernagel/Spachtel abhebeln', print: 'Am besten bei runden Füßen. PETG federt gut; PLA ist spröde – Wulst ggf. auf 0,3 mm verkleinern (Spiel erhöhen).' },
  { id: 'bayonet', name: 'Bajonett (Dreh-Verschluss)', icon: '🔄', minWall: 4, round: true, tip: 'Nocken am Platten-Rand fahren in L-Schlitze im Fuß: einstecken, ~15° drehen, fest.',
    hold: 'hoch, löst sich nicht von allein', open: 'zurückdrehen und abziehen – beliebig oft', print: 'Nur sinnvoll bei rundem Fuß. Die Schlitze im Fuß sind von unten offen und drucken ohne Stützen.' },
  { id: 'ball', name: 'Rastnoppen (Kugelraster)', icon: '⚪', minWall: 3, tip: 'Kleine Halbkugeln am Platten-Rand klicken in Mulden im Fuß.',
    hold: 'leicht–mittel, spürbarer Klick', open: 'einfach abziehen', print: 'Sehr tolerant gegen Maßfehler, gut für PLA. Rand federt nach innen.' },
  { id: 'lip', name: 'Steckrand (Klemmsitz)', icon: '▭', minWall: 3, tip: 'Ein umlaufender Rand an der Platte steckt stramm im Hohlraum. Einfach, hält durch Reibung.',
    hold: 'leicht–mittel (Reibung)', open: 'einfach abziehen', print: 'Spiel genau einstellen (Toleranztest). Kann mit einem Tropfen Kleber dauerhaft werden.' },
  { id: 'slide', name: 'Schiebeboden (Nut)', icon: '↔️', minWall: 4, tip: 'Die Platte wird seitlich in eine Nut im Fuß eingeschoben – wie ein Batteriefach-Deckel.',
    hold: 'hoch nach unten, seitlich nur Reibung', open: 'herausschieben, ohne Werkzeug', print: 'Die Nut ist eine kurze Brücke im Fuß – druckt ohne Stützen. Öffnung liegt auf der Kabelausgangs-Seite.' },
  { id: 'pin', name: 'Spreizzapfen (Push-Pin)', icon: '📌', minWall: 7, tip: 'Geschlitzte Zapfen mit Kegelkopf an der Platte spreizen sich in Bohrungen im Fuß.',
    hold: 'hoch, fast dauerhaft', open: 'schwer – Zapfen zusammendrücken', print: 'Zapfen stehen senkrecht – PETG/PA verwenden, PLA bricht leicht. Wand ≥ 7 mm.' },
  { id: 'magnet', name: 'Magnete 6 × 2 mm', icon: '🧲', minWall: 8, tip: 'Je ein Magnet in Fuß und Platte einkleben (Polung beachten!). Schnell abnehmbar.',
    hold: 'leicht–mittel (je Paar ~ 0,5 kg)', open: 'einfach abziehen, unbegrenzt oft', print: 'Taschen 6,2 × 2,3 mm. Magnete mit Sekundenkleber oder per Druckpause einschließen. Wand ≥ 8 mm.' },
  { id: 'screw', name: 'Schrauben M3 + Gewindeeinsätze', icon: '🔩', minWall: 8, tip: 'Einschmelzmuttern M3 (Ø 4,2 × 5,7 mm) in den Fuß, Senkkopfschrauben M3 × 8 durch die Platte.',
    hold: 'sehr hoch', open: 'mit Schraubendreher, beliebig oft', print: 'Einsätze mit dem Lötkolben (~ 220 °C bei PETG) einschmelzen. Pflicht bei 230 V: nur mit Werkzeug zu öffnen.' },
];
export const joinText = (j: JoinInfo) => `${j.tip} Halt: ${j.hold}. Öffnen: ${j.open}. Druck: ${j.print}`;
export interface PlateResult { model: Manifold; plate: Manifold; hooks: number; warn: string | null }
export const PLATE_DEFAULT: PlateOpts = { t: 3, cavity: 25, wall: 4, hooks: 4, L: 12, y: 0.7, beta: 70, cableD: 7, exit: 1, c: 0.3, join: 'snap' };

function largestPoly(polys: [number, number][][]) {
  const area = (p: [number, number][]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
  let best = polys[0], ba = 0;
  for (const p of polys) { const a = area(p); if (Math.abs(a) > Math.abs(ba)) { ba = a; best = p; } }
  return ba < 0 ? [...best].reverse() : best;
}

/** Höhlt den Fuß des Modells aus (Platz für Kabel), setzt eine bündige Bodenplatte mit Schnapphaken ein und schneidet Rastnuten und einen Kabelausgang. */
export function basePlate(w: ManifoldToplevel, M: Manifold, o: PlateOpts): PlateResult {
  const bb = M.boundingBox(), z0 = bb.min[2];
  let warn: string | null = null;
  const inter = (hs: number[], off: number) => {
    let s = M.slice(z0 + hs[0]);
    for (const h of hs.slice(1)) s = s.intersect(M.slice(z0 + h));
    return s.offset(-off, 'Round');
  };
  const hsPlate = [0.3, o.t / 2, o.t];
  let P = inter(hsPlate, 1.6);
  const hsCav: number[] = [];
  // knapp unter der Hohlraum-Decke enden: Kabelkanäle, die von oben in den Hohlraum münden, sollen ihn nicht verkleinern
  for (let h = 0.3; h <= o.t + o.cavity - 0.6; h += 2) hsCav.push(h);
  hsCav.push(o.t + o.cavity - 0.6);
  const C = inter(hsCav, o.wall);
  if (P.isEmpty() || C.isEmpty() || C.area() < 50) throw new Error('Der Fuß ist zu schmal oder zu niedrig für einen Hohlraum – Wandstärke oder Hohlraumhöhe verringern.');
  // nur Plattenflächen behalten, die den Hohlraum abdecken (lose Inseln wie Gewandsäume am Boden fallen weg)
  const islands = P.decompose().filter((x) => x.intersect(C).area() > 1);
  if (islands.length) P = w.CrossSection.union(islands);
  const L = Math.min(o.L, o.cavity - 2);
  if (L < o.L) warn = `Hakenlänge auf ${L.toFixed(0)} mm gekürzt, damit sie in den Hohlraum passt.`;
  // alle Schnitte sammeln und in EINER Operation abziehen (spart bei großen Modellen viel Speicher)
  const cuts: Manifold[] = [P.extrude(o.t + 0.5).translate([0, 0, z0 - 0.5])];
  // Hohlraum-Decke als 45°-Dach (Treppe aus 0,6-mm-Stufen): große flache Decken brauchen sonst Stützen im Hohlraum.
  // Unten bleibt die Wand senkrecht (Haken, Buchse, ESP), oben bleibt höchstens ein schmaler Grat, den der Drucker überbrückt.
  const top = o.t + o.cavity, minV = Math.min(top, Math.max(o.t + L + 3, o.t + 12));
  if (o.roof === false || top - minV < 1) cuts.push(C.extrude(top + 0.5).translate([0, 0, z0 - 0.5]));
  else {
    const st = 0.6, layers: CrossSection[] = [];
    for (let i = 1; i * st <= top - minV; i++) { const c = C.offset(-i * st, 'Round', 2, 24); if (c.isEmpty() || c.area() < 4) break; layers.push(c); }
    const hv = top - layers.length * st;
    cuts.push(C.extrude(hv + 0.5).translate([0, 0, z0 - 0.5]));
    layers.forEach((c, i) => cuts.push(c.extrude(st + 0.01).translate([0, 0, z0 + hv + i * st])));
  }
  let plate = P.offset(-o.c, 'Round').extrude(o.t).translate([0, 0, z0]);
  // Haken entlang des Hohlraum-Rands verteilen
  const poly = largestPoly(C.toPolygons() as unknown as [number, number][][]);
  const seg: { a: [number, number]; d: [number, number]; len: number; s0: number }[] = [];
  let per = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    seg.push({ a, d: [(b[0] - a[0]) / len, (b[1] - a[1]) / len], len, s0: per });
    per += len;
  }
  const tb = 2, b = 8;
  const ramp = o.y / Math.tan(rad(30)), back = o.beta >= 89.9 ? 0 : o.y / Math.tan(rad(o.beta));
  const hs = L - ramp - 0.6 - back;
  const hook = hookProfile(w, L, tb, o.y, o.beta, b);
  const groove = w.Manifold.cube([o.y + o.c + 0.8, b + 2 * o.c + 1, L - hs + o.c + 1]).translate([tb / 2 - 0.5, -(b + 2 * o.c + 1) / 2, hs - o.c - 0.3]);
  const hooks: Manifold[] = [], grooves: Manifold[] = [];
  const join = o.join ?? 'snap';
  const info = PLATE_JOINS.find((j) => j.id === join)!;
  const n = Math.max(0, Math.round(o.hooks));
  if (o.wall < info.minWall) warn = (warn ? warn + ' ' : '') + `Für „${info.name}“ ist die Wand (${o.wall} mm) knapp – ${info.minWall} mm oder mehr einstellen.`;
  const at = (k: number) => {
    const s0 = (per * (k + 0.5)) / n;
    const g = seg.find((x) => s0 >= x.s0 && s0 < x.s0 + x.len) ?? seg[seg.length - 1];
    const q = [g.a[0] + g.d[0] * (s0 - g.s0), g.a[1] + g.d[1] * (s0 - g.s0)];
    const nx = g.d[1], ny = -g.d[0]; // außen bei Umlauf gegen den Uhrzeigersinn
    /** Rahmen: x = nach außen, y = entlang des Rands, Ursprung am Hohlraum-Rand */
    const F = (zb: number, dx = 0): Mat4 => [nx, ny, 0, 0, -ny, nx, 0, 0, 0, 0, 1, 0, q[0] + nx * dx, q[1] + ny * dx, zb, 1];
    return { q, nx, ny, F };
  };
  const zt = z0 + o.t; // Oberkante Platte = Unterkante Hohlraum
  const ringH = Math.min(join === 'bayonet' ? 6 : join === 'bead' ? 5 : 4, o.cavity - 1);
  const ring = (inset: number) => { const outer = C.offset(-o.c / 2, 'Round'), inner = C.offset(-inset, 'Round'); return inner.isEmpty() ? null : outer.subtract(inner).extrude(ringH).translate([0, 0, zt - 0.01]); };
  if (join === 'lip' || join === 'bead' || join === 'bayonet' || join === 'ball') {
    const r = ring(join === 'lip' ? 1.75 : 1.8);
    if (r) plate = plate.add(r);
    if (join === 'bead') {
      // Wulst oben am Rand, Rille im Fuß
      const zb = zt + ringH - 1.6;
      plate = plate.add(C.offset(0.35, 'Round').subtract(C.offset(-1, 'Round')).extrude(1).translate([0, 0, zb]));
      cuts.push(C.offset(0.75, 'Round').extrude(1.6).translate([0, 0, zb - 0.3]));
    }
  }
  for (let k = 0; k < n && join !== 'lip' && join !== 'bead' && join !== 'slide'; k++) {
    const { q, nx, ny, F } = at(k);
    if (join === 'snap' || join === 'dsnap') {
      const cx = -(tb / 2 + o.c);
      if (join === 'snap') { hooks.push(hook.transform(F(zt, cx))); grooves.push(groove.transform(F(zt, cx))); }
      else {
        const hk = hookProfile(w, L, tb, o.y, o.beta, b * 0.55), gr = w.Manifold.cube([o.y + o.c + 0.8, b * 0.55 + 2 * o.c + 1, L - hs + o.c + 1]).translate([tb / 2 - 0.5, -(b * 0.55 + 2 * o.c + 1) / 2, hs - o.c - 0.3]);
        for (const dy of [-b * 0.4, b * 0.4]) { hooks.push(hk.translate([0, dy, 0]).transform(F(zt, cx))); grooves.push(gr.translate([0, dy, 0]).transform(F(zt, cx))); }
      }
      continue;
    }
    if (join === 'bayonet') {
      // Nocken außen am Rand, L-Schlitz im Fuß (senkrecht von unten, dann entlang des Rands)
      hooks.push(w.Manifold.cube([1.6, 3, 2]).translate([-o.c / 2 - 0.1, -1.5, ringH - 3]).transform(F(zt)));
      const sw = 3 + 2 * o.c + 0.4, sd = 1.6 + o.c + 0.4;
      grooves.push(w.Manifold.cube([sd + 0.5, sw, o.t + ringH]).translate([-0.5, -sw / 2, -0.5]).transform(F(z0)));
      grooves.push(w.Manifold.cube([sd + 0.5, 9 + sw / 2, 2 + 2 * o.c + 0.4]).translate([-0.5, -sw / 2, o.t + ringH - 3 - o.c - 0.2]).transform(F(z0)));
      continue;
    }
    if (join === 'ball') {
      hooks.push(w.Manifold.sphere(1, 24).transform(F(zt + ringH * 0.55, -o.c / 2 - 0.1)));
      grooves.push(w.Manifold.sphere(1.2 + o.c / 2, 24).transform(F(zt + ringH * 0.55, 0)));
      continue;
    }
    // Zapfen/Schraube/Magnet in der Mitte des Fußrings (zwischen Hohlraum und Außenkante der Platte)
    const px = q[0] + nx * o.wall / 2, py = q[1] + ny * o.wall / 2;
    if (join === 'pin') {
      const r = 2, hp = 7;
      let pin = w.Manifold.union([cyl(w, hp - 1.5, r, r, 32), cyl(w, 1, r + 0.4, r + 0.4, 32).translate([0, 0, hp - 1.5]), cyl(w, 0.5, r + 0.4, r - 0.2, 32).translate([0, 0, hp - 0.5])]);
      pin = pin.subtract(w.Manifold.cube([0.9, 2 * r + 2, hp - 1.5], true).translate([0, 0, hp - (hp - 1.5) / 2 + 0.01]));
      hooks.push(pin.rotate([0, 0, Math.atan2(ny, nx) * 180 / Math.PI]).translate([px, py, zt - 0.01]));
      grooves.push(cyl(w, hp + 1, r + o.c / 2, r + o.c / 2, 32).translate([px, py, zt - 0.5]), cyl(w, 2.6, r + 0.4 + o.c, r + 0.4 + o.c, 32).translate([px, py, zt + hp - 2.1]));
      continue;
    }
    if (join === 'screw') {
      grooves.push(cyl(w, 6.7 + 0.5, 2.1, 2.1, 32).translate([px, py, zt - 0.5])); // Einsatz-Tasche im Fuß
      hooks.push(w.Manifold.union([cyl(w, o.t + 2, 1.7, 1.7, 32).translate([px, py, z0 - 1]), cyl(w, 1.8, 3.2, 1.7, 32).translate([px, py, z0 - 0.01])]));
    } else {
      grooves.push(cyl(w, 2.3 + 0.5, 3.1, 3.1, 32).translate([px, py, zt - 0.5]));
      hooks.push(cyl(w, 2.3, 3.1, 3.1, 32).translate([px, py, zt - 2.3 + 0.01]));
    }
  }
  if (join === 'slide') {
    // Platte liegt 1,2 mm über der Unterkante in einer Nut, die zur Kabelausgangs-Seite offen ist
    const ledge = 1.2, Pn = C.offset(Math.min(o.wall * 0.55, o.wall - 1.2), 'Round');
    const ang = ([0, 90, 180, 270][o.exit] ?? 90) * Math.PI / 180, far = Math.max(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]) * 2;
    const sweep = Pn.add(Pn.translate([Math.cos(ang) * far, Math.sin(ang) * far])).hull();
    cuts.length = 0;
    cuts.push(C.extrude(o.t + ledge + o.cavity + 0.5).translate([0, 0, z0 - 0.5]), sweep.extrude(o.t + 2 * o.c).translate([0, 0, z0 + ledge - o.c]));
    plate = Pn.offset(-o.c, 'Round').extrude(o.t).translate([0, 0, z0 + ledge]);
    // Griffmulde
    const cb0 = C.bounds(), gx = (cb0.min[0] + cb0.max[0]) / 2, gy = (cb0.min[1] + cb0.max[1]) / 2;
    plate = plate.subtract(cyl(w, 1.2, 4, 4, 32).translate([gx, gy, z0 + ledge - 0.01]));
  }
  if (join === 'screw' || join === 'magnet') { if (hooks.length) plate = plate.subtract(w.Manifold.union(hooks)); cuts.push(...grooves); hooks.length = 0; grooves.length = 0; }
  if (hooks.length) { plate = w.Manifold.union([plate, ...hooks]); }
  cuts.push(...grooves);
  // Kabelausgang: Schlitz vom Hohlraum nach außen (0 = rechts, 1 = hinten, 2 = links, 3 = vorne)
  const cb = C.bounds(), mx = (cb.min[0] + cb.max[0]) / 2, my = (cb.min[1] + cb.max[1]) / 2;
  const far = Math.max(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]) * 2;
  const ang = o.exitAng ?? [0, 90, 180, 270][o.exit] ?? 90;
  if (o.usb) {
    // Einbaubuchse: Öffnung je Typ, Mitte über der Platte
    const U = USB_TYPES.find((u) => u.id === (o.usbType ?? 'usbc'))!;
    const zc = z0 + o.t + Math.max(5, U.h / 2 + 1.5);
    const mouth = w.CrossSection.square([Math.max(0.01, U.w - 2 * U.r), Math.max(0.01, U.h - 2 * U.r)], true).offset(U.r, 'Round', 2, 24);
    const hole = mouth.extrude(far).rotate([90, 0, 0]).rotate([0, 0, 90]);
    cuts.push(hole.rotate([0, 0, ang]).translate([mx, my, zc]));
    if (o.cavity < U.h + 8) warn = (warn ? warn + ' ' : '') + `Für die Buchse ${U.name} Hohlraum mind. ${Math.ceil(U.h + 8)} mm hoch machen.`;
  } else if (!o.noExit) {
    const slot = w.Manifold.cube([far, o.cableD + 1, o.t + o.cableD + 2]).translate([0, -(o.cableD + 1) / 2, -1]).rotate([0, 0, ang]).translate([mx, my, z0]);
    cuts.push(slot);
  }
  if (o.esp) {
    // Schienen für ESP32-C3 SuperMini (22,5 × 18 mm): Platine wird eingeschoben, Anschlag an einem Ende
    const zt0 = o.join === 'slide' ? z0 + 1.2 + o.t : z0 + o.t;
    const gap = 18 + 0.4, len = 24;
    const rail = (y: number) => w.Manifold.cube([len, 1.6, 3.2]).translate([-len / 2, y, 0]);
    const lipR = (y: number, dir: number) => w.Manifold.cube([len, 1.2, 0.8]).translate([-len / 2, dir > 0 ? y + 1.6 - 0.01 : y - 1.2 + 0.01, 2.2]);
    let holder = w.Manifold.union([rail(-gap / 2 - 1.6), rail(gap / 2), lipR(-gap / 2 - 1.6, 1), lipR(gap / 2, -1), w.Manifold.cube([1.6, gap + 3.2, 3.2]).translate([len / 2, -gap / 2 - 1.6, 0])]);
    const fp = w.CrossSection.square([len + 3, gap + 4], true);
    const inside = C.offset(-0.5, 'Round');
    const ex = o.espPos?.x ?? mx, ey = o.espPos?.y ?? my, ea = o.espPos?.ang ?? ang;
    const fits = fp.rotate(ea).translate([ex, ey]).subtract(inside).area() < 1;
    if (!fits) warn = (warn ? warn + ' ' : '') + 'ESP32-C3-Halter (27 × 22 mm) passt an dieser Stelle nicht in den Hohlraum – verschieben oder Platine mit Klebepad befestigen.';
    else { holder = holder.rotate([0, 0, ea]).translate([ex, ey, zt0 - 0.01]); plate = plate.add(holder); }
  }
  const model = M.subtract(w.Manifold.union(cuts));
  // Platte daneben legen
  const pb = plate.boundingBox();
  const placedPlate = plate.translate([bb.max[0] + 10 - pb.min[0], 0, 0]);
  return { model, plate: placedPlate, hooks: join === 'lip' || join === 'bead' || join === 'slide' ? 0 : join === 'dsnap' ? 2 * n : n, warn };
}

/** Sockel unter der Figur (für liegende Figuren oder Figuren mit kleinen Füßen): konvexe Hülle der Auflagepunkte + Rand. */
/** Konvexe Hülle der Auflagepunkte (Schnitte knapp über dem Boden). */
export function footHull(M: Manifold) {
  const z0 = M.boundingBox().min[2];
  let foot = M.slice(z0 + 0.3);
  for (const h of [1, 2, 3]) foot = foot.add(M.slice(z0 + h));
  if (foot.isEmpty()) throw new Error('Keine Auflagefläche gefunden.');
  return { hull: foot.hull(), z0 };
}
/** Sockel unter der Figur. margin = Rand um die Auflagepunkte, shift = Versatz in X/Y (frei verschiebbar). */
export function addPlinth(w: ManifoldToplevel, M: Manifold, o: { t: number; cavity: number; margin?: number; shift?: [number, number] }) {
  const { hull, z0 } = footHull(M);
  const F = hull.offset(o.margin ?? 6, 'Round', 2, 48).translate(o.shift ?? [0, 0]);
  const hp = o.t + o.cavity + 3;
  const body = F.extrude(hp).translate([0, 0, z0 - hp]);
  // Auflagepunkte, die nicht auf dem Sockel stehen
  const uncovered = hull.subtract(F).area();
  return { model: M.add(body), body, height: hp, area: F.area(), uncovered };
}
/** Größte zusammenhängende Innenfläche (mm²) eines Schnitts h mm über dem Boden, abzüglich Wand – reicht sie für Platte + Elektronik? */
export function floorRoom(M: Manifold, h: number, wall: number) {
  const z0 = M.boundingBox().min[2];
  let best = 0;
  for (const c of M.slice(z0 + h).offset(-wall, 'Round', 2, 24).decompose()) best = Math.max(best, c.area());
  return best;
}
/** Mindest-Innenfläche, damit Bodenplatte + ESP32-C3 in die Figur passen (Platte + ESP32 + Kabel, ca. 40 × 38 mm). */
export const FLOOR_ROOM_MIN = 1500;
/** Fläche der eigenen Standfläche einer Figur (Schnitte knapp über dem Boden) im Verhältnis zur Grundfläche. */
export function footRatio(M: Manifold) {
  const bb = M.boundingBox(), z0 = bb.min[2];
  const a = M.slice(z0 + 2).area();
  const box = (bb.max[0] - bb.min[0]) * (bb.max[1] - bb.min[1]);
  return box > 0 ? a / box : 0;
}
