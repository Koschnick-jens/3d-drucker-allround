import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { LIGHTS, SWITCHES, VENTS, SAFETY, STRIP_TYPES, controlPlan, partTemp, type LightDef, type Bulb, type SwitchDef, type Volt, type StripType } from './data';
import { frame, basePlate, addPlinth, footRatio, footHull, floorRoom, FLOOR_ROOM_MIN, PLATE_DEFAULT, PLATE_JOINS, USB_TYPES, joinText, type PlateOpts, type PlateJoin, type UsbType } from '../connect/connectors';
import { makeGuide, makeEsphome, wireFor, priceOf, eur, PRICE_DATE, type GuideCtx } from './guide';
import { modelOp } from '../edit/cad';
import { surfacePath, closestSurface, signedDistFn, rayHit, type SurfPt } from './surface';
import { findOrbs, type Orb } from './orb';
import { standInfo } from './stand';
import { manifold, toIndexed, gcScope } from '../wasm';
import { mergeMeshes } from '../io/parse';
import { Viewer } from '../viewer';
import { store } from '../state';
import { analyze } from '../mesh/analyze';
import { to3MFMulti } from '../io/export';
import { download } from '../io/project3mf';
import { MATERIALS, materialCheck, type Material } from '../filament/data';
import type { IndexedMesh } from '../mesh/types';

import { type V3, type Mat4, type Light, type Strip, type StripMode, type LayerKey, STRIP_MODES, LAYER_COL, LAYERS, STRIP_WIDTHS, Retry, fmt, esc, rot3, tilt } from './model';
import { band, rectChain, tubeChain } from './geom';

/** Modul „Lampenbau“: aus einer Figur eine Lampe machen. */
export function mountLamp(root: HTMLElement) {
  let lightDef = LIGHTS[0], bulbId = LIGHTS[0].bulbs[0].id;
  let lights: Light[] = [];
  let strips: Strip[] = [];
  let pendingA: { pos: V3; n: V3 } | null = null;
  let sw: SwitchDef = SWITCHES[1];
  let swAt: { pos: V3; n: V3 } | null = null;
  let mode: 'light' | 'strip' | 'switch' | 'usb' | null = null;
  let esp = false, vent: 0 | 1 | 2 = 1, hollow = false, plateOn = true;
  let floorMode: 'auto' | 'figure' | 'plinth' = 'auto', usb = false, espHolder = true, plinthUsed = false, zShift = 0;
  let usbType: UsbType = 'usbc', usbAt: { pos: V3; n: V3; rot: number } | null = null, touchW = 24, touchH = 24, xray = false;
  /** frei platzierbare Teile außer Leuchtmitteln */
  type PartKey = 'sw' | 'usb' | 'esp' | 'plinth' | 'shaft';
  /** Einführschacht für LED-Streifen: senkrecht von unten (Sockel/Boden) bis zum Streifen */
  let shaftAt: { x: number; y: number } | null = null;
  let selX: PartKey | null = null;
  let espAt: { x: number; y: number; ang: number } | null = null;
  let plinthOff: [number, number] = [0, 0], plinthMargin = 6;
  let footPoly: { polys: [number, number][][]; z0: number } | null = null;
  const plate: PlateOpts = { ...PLATE_DEFAULT, cavity: 25, wall: 4, join: 'snap' };
  let nextId = 1;
  const vis: Record<LayerKey | 'labels', boolean> = { ...Object.fromEntries(LAYERS.map((L) => [L.k, true])), labels: false } as Record<LayerKey | 'labels', boolean>;
  try { Object.assign(vis, JSON.parse(localStorage.getItem('kp-lamp-layers') ?? '{}')); } catch { /* egal */ }
  let layersOpen = true;
  let result: { model: IndexedMesh; plate: IndexedMesh | null; extra?: IndexedMesh[]; parts?: { figur: IndexedMesh; sockel?: IndexedMesh; rohr?: IndexedMesh } } | null = null;
  let msg = '', msgLevel: 'ok' | 'warn' | 'error' = 'ok';
  let srcMesh: IndexedMesh | null = null;
  let scaleHint = '';
  let sel: number | null = null;
  let gmode: 'translate' | 'rotate' = 'translate';
  let step = 1;
  let upright = true;
  /** Drehung (3×3, zeilenweise) für „diese Fläche als Boden“ */
  let orient: number[] | null = null;
  let work: IndexedMesh | null = null;
  let workFor: IndexedMesh | null = null;
  let measLines: Float32Array | null = null;
  let userPickedStrip = false, userPickedType = false, glowOn = false, glowMat: 'natural' | 'white' | 'clear' | 'opaque' = 'natural';
  let gGap: number | null = null, gH = 1.5, gLip = 1.0;
  /** Einführöffnung unten (zwischen den Beinen/unter dem Rock): an, Wunschgröße (0 = so groß wie es passt). */
  let openOn = true, openW = 0, openL = 0;
  /** erkannte Kugel (z. B. Kristallkugel in den Händen) – kann durch eine echte Lampe ersetzt werden */
  let orbFound: Orb | null = null, orbFor: IndexedMesh | null = null;
  /** vorbereiteter Lampenplatz aus den Negativteilen der 3MF (Kugel + Fassungsbohrung darunter) */
  interface Prep { c: V3; r: number; bore: { d: number; top: number; bottom: number } | null; channels: number; exitOut: boolean; negs: IndexedMesh[] }
  let prepFound: Prep | null = null, prepFor: unknown = null;
  /** Innenabstand der L-Leisten: frei einstellbar, sonst Streifenbreite + 0,3 mm */
  const gapFor = (wd: number) => gGap ?? wd + 0.3;
  let sType: StripType = STRIP_TYPES[0], sVolt: Volt = 12, sMode: StripMode = 'wall', sWidth = STRIP_TYPES[0].width, sSide: 'belly' | 'back' = 'belly';

  root.innerHTML = `
    <div class="toolbar">
      <b>💡 Lampenbau</b><span class="muted" style="margin-left:10px">Leuchtmittel setzen, prüfen, Lampe erzeugen</span>
      <span class="spacer"></span>
      <button id="l-undo" class="btn" title="Einen Schritt zurück – erzeugte Varianten bleiben gespeichert" disabled>↶ Zurück</button>
      <span id="l-hpos" class="muted" style="min-width:64px;text-align:center"></span>
      <button id="l-redo" class="btn" title="Einen Schritt vor" disabled>Vor ↷</button>
      <label class="btn" title="Figur durchsichtig, Innenteile sichtbar"><input type="checkbox" id="l-xray" style="margin-right:6px">Röntgen</label>
      <button id="l-glow" class="btn" title="Vorschau: wie die Figur mit eingeschaltetem Licht leuchten könnte (Näherung)">💡 Licht an</button>
      <select id="l-glowmat" class="btn" title="Filament für die Licht-Vorschau"><option value="natural">PETG Natur/Transluzent</option><option value="white">Weiß (Lithophane)</option><option value="clear">PETG Klar</option><option value="opaque">deckend (dunkel)</option></select>
      <button id="l-guide" class="btn" title="Aufbau, Stückliste, Kabelquerschnitt">📄 Anleitung</button>
      <button id="l-yaml" class="btn" title="ESPHome-Konfiguration für den ESP32-C3">⬇ ESP-Programm</button>
      <button id="l-apply" class="btn" disabled>Für alle Module übernehmen</button>
      <button id="l-3mf" class="btn primary" disabled>3MF herunterladen</button>
    </div>
    <div class="work">
      <div id="l-viewer" class="viewer"><div id="l-busy" class="busy" hidden><div class="spinner"></div><span id="l-busy-msg">Berechne …</span></div>
        <div id="l-ctx" class="ctxmenu" hidden></div>
        <div id="l-layers" class="layers"></div></div>
      <div id="l-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#l-viewer'));
  const busy = async (m: string | null) => { q('#l-busy').hidden = !m; if (m) { q('#l-busy-msg').textContent = m; await new Promise((r) => setTimeout(r, 30)); } };
  const say = (t: string, l: typeof msgLevel = 'ok') => { msg = t; msgLevel = l; };
  /** Fehlermeldung; „Aborted()“ der Geometrie-Bibliothek heißt fast immer: Rechenspeicher im Browser voll */
  const sayErr = (e: unknown) => {
    const t = (e as Error)?.message ?? String(e);
    say(/abort|out of memory|memory access/i.test(t) ? 'Der Rechenspeicher im Browser ist voll (sehr großes Modell, schon mehrmals berechnet). Bitte die Seite neu laden (F5), das Modell erneut laden und hier noch einmal erzeugen. Hilft das nicht: Modell im Editor vereinfachen.' : t, 'error');
  };

  const voltOf = (): Volt | null => {
    const v = [...lights.map((l) => lvolt(l)), ...strips.map((s) => s.volt)];
    return v.length ? (Math.max(...v) as Volt) : null;
  };
  const stripLen = (s: Strip) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]);
  const totalWatt = () => lights.reduce((s, l) => s + lwatt(l), 0) + strips.reduce((s, x) => s + sWatt(x), 0);
  const ledCount = () => lights.reduce((s, l) => s + (l.def.id === 'ring' ? +(l.bulb.id.slice(1)) : l.def.column && lvolt(l) === 5 ? Math.round(colLen(l) * 0.06) : 0), 0) + strips.filter((s) => s.type.addr).reduce((s, x) => s + Math.round((stripLen(x) * x.type.ledsPerM) / 1000), 0);
  const sWatt = (x: Strip) => ((x.type.wPerM[x.volt] ?? 10) * stripLen(x)) / 1000;
  const channels = () => Math.max(1, ...strips.filter((s) => !s.type.addr).map((s) => s.type.channels));

  // ---------- Geometrie ----------
  /** Fassung, Leuchtmittel und Kabelkanal im lokalen System (Fläche = z 0, Licht zeigt nach +z). */
  function lightBodies(w: ManifoldToplevel, l: Light, c = 0.4) {
    const D = l.dims, z0 = -l.sink;
    if (l.def.column) {
      // Lichtsäule: Platz = Säule + Streifen (3 mm) ringsum
      const r = D.colD / 2 + 3 + c;
      return { sock: null, bulb: w.Manifold.cylinder(D.colH, r, r, 72).translate([0, 0, z0]), top: z0 };
    }
    const sock = D.sockD > 0 ? w.Manifold.cylinder(D.sockH + 0.6, D.sockD / 2 + c, D.sockD / 2 + c, 72).translate([0, 0, z0]) : null;
    const top = z0 + D.sockH;
    const round = /kugel|globe|g45|g95|tropfen|p45|a60|st64/i.test(l.bulb.name);
    let bulb = w.Manifold.cylinder(Math.max(0.5, D.bulbL), D.bulbD / 2 + c, D.bulbD / 2 + c, 72).translate([0, 0, top]);
    if (round && D.bulbL > D.bulbD * 0.8) bulb = w.Manifold.cylinder(D.bulbL - D.bulbD / 2, D.bulbD * 0.28 + c, D.bulbD * 0.28 + c, 48).translate([0, 0, top]).add(w.Manifold.sphere(D.bulbD / 2 + c, 72).translate([0, 0, top + D.bulbL - D.bulbD / 2]));
    return { sock, bulb, top };
  }
  const place = (m: Manifold, l: { pos: V3; n: V3 }) => m.transform(frame(l.pos, l.n) as Mat4);
  /** Druckbare Lichtsäule: Rohr mit Fuß-Flansch, innen hohl für die Kabel. */
  function columnPart(w: ManifoldToplevel, l: Light) {
    const D = l.dims, r = D.colD / 2;
    const tube = w.Manifold.cylinder(D.colH, r, r, 64).subtract(w.Manifold.cylinder(D.colH + 2, Math.max(1.5, r - 2), Math.max(1.5, r - 2), 48).translate([0, 0, -1]));
    const flange = w.Manifold.cylinder(2, r + 4, r + 4, 64).subtract(w.Manifold.cylinder(4, Math.max(1.5, r - 2), Math.max(1.5, r - 2), 48).translate([0, 0, -1]));
    return tube.add(flange).add(w.Manifold.cube([3, 1.2, D.colH], false).translate([r - 0.6, -0.6, 0])); // Leiste als Startkante für den Streifen
  }
  const colLen = (l: Light) => { const turns = l.dims.colH / (l.bulb.d + 2); return turns * Math.PI * (l.dims.colD + 1); };
  const colWatt = (l: Light) => (colLen(l) * ({ 5: 18, 12: 9.6, 24: 10 } as Record<number, number>)[l.bulb.volt ?? 12]) / 1000;
  const lvolt = (l: Light) => l.bulb.volt ?? l.def.volt;
  const lwatt = (l: Light) => (l.def.column ? colWatt(l) : l.bulb.watt);
  function cableLen(M: Manifold, l: Light) {
    const zmin = M.boundingBox().min[2];
    return l.n[2] > 0.7 ? Math.max(5, l.pos[2] - l.sink - zmin + 1) : 40;
  }
  /** Weg des Streifens auf der Oberfläche (folgt der Figur). */
  function stripPath(s: Strip) { if (!s.path) s.path = surfacePath(getWork(), s.a, s.b); return s.path; }
  // Aushöhlen + Bodenplatte brauchen viel Speicher: ab ca. 1,2 Mio. Dreiecken bricht die Geometrie-Bibliothek im Browser ab (Autotest: 1,48 Mio. → „Aborted“)
  let HOLLOW_WALL = 2.4; const HOLLOW_MAX_TRIS = 1200000;
  /** Ausschnitt bzw. Führung für einen Streifen. mode 'wall' liefert die Führungsrippen (werden angefügt, nicht abgezogen). */
  function stripCut(w: ManifoldToplevel, s: Strip, mode: StripMode = s.mode) {
    const wd = s.wd + 0.6, P = stripPath(s);
    if (mode === 'out') return band(w, P, wd, -1, 2.5);
    if (mode === 'chan') return band(w, P, wd, 1.2, 4.2).add(band(w, P.slice(0, 3), wd, -1, 4.2));
    return null;
  }
  /** L-Leisten innen an der Wand: Abstand = Streifenbreite + Spiel, Höhe gH, oben gLip Überstand nach innen (hält den Streifen). */
  function stripRibs(w: ManifoldToplevel, s: Strip) {
    const G = gapFor(s.wd), rt = 1.2, lipT = 0.8, P = stripPath(s), parts: Manifold[] = [];
    for (const sg of [-1, 1]) {
      parts.push(band(w, P, rt, HOLLOW_WALL - 0.4, HOLLOW_WALL + gH + lipT, sg * (G / 2 + rt / 2)));
      if (gLip > 0) parts.push(band(w, P, gLip + 0.4, HOLLOW_WALL + gH, HOLLOW_WALL + gH + lipT, sg * (G / 2 - gLip / 2 + 0.2)));
    }
    return w.Manifold.union(parts);
  }
  /** Vorschau: wo der Streifen liegt. */
  function stripGhost(w: ManifoldToplevel, s: Strip) {
    const wd = s.wd, P = stripPath(s);
    if (s.mode === 'out') return band(w, P, wd, -1.4, -0.2);
    if (s.mode === 'chan') return band(w, P, wd, 1.6, 2.6);
    return band(w, P, wd, HOLLOW_WALL + 0.1, HOLLOW_WALL + 1.1);
  }
  function switchBody(w: ManifoldToplevel) {
    if (!swAt || sw.shape === 'none' || sw.depth <= 0 || sw.id === 'touch') return null;
    const body = sw.shape === 'round' ? w.Manifold.cylinder(sw.depth + 1, sw.a / 2, sw.a / 2, 48) : w.Manifold.cube([sw.a, sw.b, sw.depth + 1], true).translate([0, 0, (sw.depth + 1) / 2]);
    return place(body.translate([0, 0, -sw.depth]), swAt);
  }

  /** Buchse: Öffnung 2 mm durch die Wand (nach außen offen) + Tasche für die Platine dahinter. ghost = nur Vorschau. */
  function usbBody(w: ManifoldToplevel, ghost: boolean) {
    const u = USB_TYPES.find((x) => x.id === usbType)!;
    const r = Math.min(u.r, u.w / 2, u.h / 2);
    const mouth = r * 2 >= Math.min(u.w, u.h) - 0.01 ? w.CrossSection.circle(u.w / 2, 48) : w.CrossSection.square([u.w - 2 * r, u.h - 2 * r], true).offset(r, 'Round', 2, 24);
    const wall = 2, depth = 14;
    const m = ghost
      ? mouth.extrude(wall + 3).translate([0, 0, -wall]).add(w.Manifold.cube([u.w + 4, u.h + 4, depth], true).translate([0, 0, -wall - depth / 2]))
      : mouth.extrude(wall + 20).translate([0, 0, -wall - 0.01]).add(w.Manifold.cube([u.w + 4, u.h + 4, depth], true).translate([0, 0, -wall - depth / 2]));
    return place(m.rotate([0, 0, usbAt!.rot]), usbAt!);
  }

  /**
   * Sehr feine Modelle (Scans, > 600 000 Dreiecke) bringen die Geometrie-Bibliothek im Browser an die
   * Speichergrenze („Aborted“). Vor dem Lampenbau werden sie vereinfacht – Abweichung höchstens 0,02 mm,
   * das sieht man im Druck nicht (Autotest: 1,48 Mio. → 0,39 Mio. Dreiecke, gleiches Volumen).
   */
  const SIMPLIFY_ABOVE = 600000, SIMPLIFY_TOL = 0.02;
  let simple: { src: IndexedMesh; mesh: IndexedMesh; before: number } | null = null;
  let simpling: { src: IndexedMesh; p: Promise<void> } | null = null;
  function ensureSimple(): Promise<void> {
    const m = store.model?.mesh;
    if (!m || m.indices.length / 3 <= SIMPLIFY_ABOVE || simple?.src === m) return Promise.resolve();
    if (simpling?.src !== m) simpling = { src: m, p: doSimple(m) };
    return simpling.p;
  }
  async function doSimple(m: IndexedMesh) {
    await busy(`Feines Modell vereinfachen (${fmt(m.indices.length / 3 / 1e6, 2)} Mio. Dreiecke, Abweichung höchstens ${fmt(SIMPLIFY_TOL, 2)} mm) …`);
    const w = await manifold(); const gc = gcScope(w);
    try {
      const mm = new w.Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices }); mm.merge();
      const M = new w.Manifold(mm);
      if (M.status() === 'NoError') { simple = { src: m, mesh: toIndexed(M.simplify(SIMPLIFY_TOL)), before: m.indices.length / 3 }; work = null; ratioFor = null; }
    } catch { /* dann eben unvereinfacht */ }
    gc.end();
    await busy(null);
  }
  const simpleNote = () => (simple && simple.src === store.model?.mesh ? `Feines Modell vereinfacht: ${fmt(simple.before / 1e6, 2)} → ${fmt(simple.mesh.indices.length / 3 / 1e6, 2)} Mio. Dreiecke (Abweichung höchstens ${fmt(SIMPLIFY_TOL, 2)} mm, im Druck nicht sichtbar)` : '');
  /** Modell in Lampen-Lage (ggf. vereinfacht und gedreht, damit die gewählte Fläche unten liegt). */
  function getWork(): IndexedMesh {
    const m0 = store.model!.mesh, m = simple?.src === m0 ? simple.mesh : m0;
    if (work && workFor === m) return work;
    workFor = m;
    if (!orient) { work = m; return work; }
    const p = m.positions, R = orient, out = new Float32Array(p.length);
    let zmin = Infinity;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      out[i] = R[0] * x + R[1] * y + R[2] * z; out[i + 1] = R[3] * x + R[4] * y + R[5] * z; out[i + 2] = R[6] * x + R[7] * y + R[8] * z;
      zmin = Math.min(zmin, out[i + 2]);
    }
    for (let i = 2; i < out.length; i += 3) out[i] -= zmin;
    work = { positions: out, indices: m.indices };
    return work;
  }
  async function base(w: ManifoldToplevel) {
    const m = { mesh: getWork() };
    const mm = new w.Mesh({ numProp: 3, vertProperties: m.mesh.positions, triVerts: m.mesh.indices });
    mm.merge();
    const M = new w.Manifold(mm);
    if (M.status() !== 'NoError') throw new Error('Das Modell ist nicht geschlossen. Bitte zuerst unter „Prüfen & Reparieren“ reparieren.');
    return M;
  }

  let ratio: number | null = null, ratioFor: IndexedMesh | null = null, room = 0;
  /** Passt Bodenplatte + Elektronik in die Figur? Sonst Sockel. (Standfläche ≥ 12 % UND zusammenhängender Innenraum im Fuß) */
  function measureFloor(M: Manifold) {
    const r = footRatio(M);
    const rm = Math.min(floorRoom(M, 3, plate.wall), floorRoom(M, plate.t + plate.cavity, plate.wall));
    return { r, rm, needPlinth: r < 0.12 || rm < FLOOR_ROOM_MIN };
  }
  /** Anteil der Standfläche an der Grundfläche (für „Boden automatisch“), wird im Hintergrund berechnet. */
  function ratioCache() {
    if (!store.model) return null;
    if (store.model.mesh.indices.length / 3 > SIMPLIFY_ABOVE && simple?.src !== store.model.mesh) return null; // erst vereinfachen
    const m = getWork();
    if (ratioFor !== m) {
      ratioFor = m; ratio = null; footPoly = null;
      manifold().then(async (w) => { const gc = gcScope(w); try { const M = await base(w); if (ratioFor === m) { const fl = measureFloor(M); ratio = fl.r; room = fl.rm; const f = footHull(M); footPoly = { polys: f.hull.toPolygons() as [number, number][][], z0: f.z0 }; } } catch { /* egal */ } gc.end(); if (ratioFor === m) panel(); });
    }
    return ratio;
  }

  let boxFor: IndexedMesh | null = null, boxV = { min: [0, 0, 0] as V3, max: [0, 0, 0] as V3 };
  function wbox() {
    const m = getWork();
    if (boxFor !== m) {
      boxFor = m; const p = m.positions; const mn: V3 = [Infinity, Infinity, Infinity], mx: V3 = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { const v = p[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
      boxV = { min: mn, max: mx };
    }
    return boxV;
  }
  /** Figur, bei der die Platte im Fuß beim Erzeugen nicht ging – dann gilt für sie „Sockel“ */
  let forcedFor: IndexedMesh | null = null;
  const plinthExpected = () => plateOn && (floorMode === 'plinth' || (floorMode === 'auto' && (forcedFor === getWork() || (ratio != null && (ratio < 0.12 || room < FLOOR_ROOM_MIN)))));
  const plinthH = () => plate.t + plate.cavity + 3;
  /** Unterkante des Bodens (Figur oder Sockel) vor dem Erzeugen */
  const floorZ = () => wbox().min[2] - (plinthExpected() ? plinthH() : 0);
  const midXY = (): [number, number] => { const b = wbox(); return [(b.min[0] + b.max[0]) / 2 + (plinthExpected() ? plinthOff[0] : 0), (b.min[1] + b.max[1]) / 2 + (plinthExpected() ? plinthOff[1] : 0)]; };
  const espP = () => espAt ?? { x: midXY()[0], y: midXY()[1], ang: [0, 90, 180, 270][plate.exit] ?? 90 };
  /** Vorschlag für die Buchse: Wand des Boden-Hohlraums in Richtung „Kabelausgang“. */
  /** Punkt auf der Außenwand des Bodens (Sockel oder Fuß der Figur) in Richtung angDeg, Höhe z. */
  function floorWallPoint(angDeg: number, z: number): { pos: V3; n: V3 } {
    const b = wbox(), [cx, cy] = midXY();
    const a = (angDeg * Math.PI) / 180, d: V3 = [Math.cos(a), Math.sin(a), 0];
    if (plinthExpected() && footPoly) {
      // Strahl von der Mitte gegen die (konvexe) Hülle, plus Rand
      let tHit = 0;
      for (const poly of footPoly.polys) for (let i = 0; i < poly.length; i++) {
        const P = poly[i], Q = poly[(i + 1) % poly.length];
        const ex = Q[0] - P[0], ey = Q[1] - P[1], ox = P[0] + plinthOff[0] - cx, oy = P[1] + plinthOff[1] - cy;
        const den = d[0] * ey - d[1] * ex; if (Math.abs(den) < 1e-9) continue;
        const t = (ox * ey - oy * ex) / den, u = (ox * d[1] - oy * d[0]) / den;
        if (u >= 0 && u <= 1 && t > tHit) tHit = t;
      }
      return { pos: [cx + d[0] * (tHit + plinthMargin), cy + d[1] * (tHit + plinthMargin), z], n: d };
    }
    const far = Math.abs(d[0]) > 0.5 ? (b.max[0] - b.min[0]) / 2 : (b.max[1] - b.min[1]) / 2;
    const s = closestSurface(getWork(), [cx + d[0] * (far + 20), cy + d[1] * (far + 20), z]);
    return s ? { pos: [s.pos[0], s.pos[1], z], n: d } : { pos: [cx + d[0] * far, cy + d[1] * far, z], n: d };
  }
  const exitAng = () => [0, 90, 180, 270][plate.exit] ?? 90;
  /** Vorschlag für die Buchse: Wand des Boden-Hohlraums in Richtung „Kabelausgang“. */
  function usbDefault() {
    const u = USB_TYPES.find((x) => x.id === usbType)!;
    return { ...floorWallPoint(exitAng(), floorZ() + plate.t + Math.max(5, u.h / 2 + 1.5)), rot: 0 };
  }
  /** Schacht: Lage (Vorgabe = Anfang des ersten Streifens) und Oberkante (innen unter dem nächsten Streifenpunkt). */
  function shaftInfo() {
    if (!strips.length) return null;
    const xy = shaftAt ?? { x: strips[0].a[0], y: strips[0].a[1] };
    let bestP: SurfPt | null = null, bd = Infinity, bs: Strip = strips[0];
    for (const st of strips) for (const q of stripPath(st)) { const d = Math.hypot(q.pos[0] - xy.x, q.pos[1] - xy.y); if (d < bd) { bd = d; bestP = q; bs = st; } }
    const dIn = bs.mode === 'out' ? 2.5 : bs.mode === 'chan' ? 2.7 : HOLLOW_WALL + 1;
    const top = bestP ? bestP.pos[2] - bestP.n[2] * dIn : wbox().max[2];
    // Streifen-Richtung am Einführpunkt: zum längeren Teil des Streifens hin
    let tE: V3 = [1, 0, 0];
    const E: V3 = bestP ? [bestP.pos[0] - bestP.n[0] * dIn, bestP.pos[1] - bestP.n[1] * dIn, top] : [xy.x, xy.y, top];
    if (bestP) {
      const P = stripPath(bs), i = P.indexOf(bestP), j = i < P.length - 1 - i ? Math.min(i + 1, P.length - 1) : Math.max(i - 1, 0);
      const ref = j !== i ? P[j].pos : i === 0 ? bs.b : bs.a;
      const d = [ref[0] - bestP.pos[0], ref[1] - bestP.pos[1], ref[2] - bestP.pos[2]], l = Math.hypot(d[0], d[1], d[2]);
      if (l > 1e-6) tE = [d[0] / l, d[1] / l, d[2] / l];
    }
    return { x: xy.x, y: xy.y, top, wd: Math.max(...strips.map((x) => x.wd)), far: bd, E, tE, nE: (bestP ? bestP.n : [0, 0, -1]) as V3 };
  }
  /** Einführkanal: von der Hohlraum-Decke (zTop) im weichen Bogen bis innen an den Streifen, tangential in Streifenrichtung.
   *  Breite = Streifenbreite; der Streifen biegt sich dabei nur über die flache Seite (leichte Richtung). */
  function shaftCurve(w: ManifoldToplevel, zTop: number, start?: [number, number]) {
    const sh = shaftInfo(); if (!sh) return null;
    const { E, tE } = sh;
    let th = [tE[0], tE[1]]; const hl = Math.hypot(th[0], th[1]); th = hl > 0.15 ? [th[0] / hl, th[1] / hl] : [1, 0];
    if (start) { const dx = E[0] - start[0], dy = E[1] - start[1], dl = Math.hypot(dx, dy); if (dl > 2) th = [dx / dl, dy / dl]; }
    const rise = E[2] - zTop; if (rise < 3) return null;
    // Startpunkt hinter dem Streifen-Anfang, aber noch über dem Hohlraum (sonst stünde das Rohr außen)
    let room: Manifold | null = null;
    if (plinthExpected() && footPoly) room = new w.CrossSection(footPoly.polys).offset(plinthMargin - plate.wall - 3, 'Round', 2, 24).translate(plinthOff).extrude(1);

    const inside = (x: number, y: number) => !room || !room.intersect(w.Manifold.cube([0.4, 0.4, 3], true).translate([x, y, 0.5])).isEmpty();
    let R = 0;
    const rMax = room ? Math.max(14, rise * 0.8) : 12;
    if (start) R = Math.hypot(E[0] - start[0], E[1] - start[1]);
    else for (const r of [Math.min(35, rMax), 24, 18, 14, 10, 6, 0]) if (r <= rMax && inside(E[0] - th[0] * r, E[1] - th[1] * r)) { R = r; break; }
    const P0: V3 = [E[0] - th[0] * R, E[1] - th[1] * R, zTop];
    const k = Math.max(5, Math.hypot(R, rise) * 0.42);
    const P1: V3 = [P0[0], P0[1], P0[2] + k], P2: V3 = [E[0] - tE[0] * k, E[1] - tE[1] * k, E[2] - tE[2] * k];
    const pts: V3[] = [], tans: V3[] = [];
    const N = 22;
    for (let i = 0; i <= N; i++) {
      const t = i / N, a = (1 - t) ** 3, b = 3 * (1 - t) ** 2 * t, c = 3 * (1 - t) * t * t, d = t ** 3;
      pts.push([0, 1, 2].map((q) => a * P0[q] + b * P1[q] + c * P2[q] + d * E[q]) as V3);
      const ta = [0, 1, 2].map((q) => 3 * (1 - t) ** 2 * (P1[q] - P0[q]) + 6 * (1 - t) * t * (P2[q] - P1[q]) + 3 * t * t * (E[q] - P2[q]));
      const tl = Math.hypot(ta[0], ta[1], ta[2]) || 1; tans.push([ta[0] / tl, ta[1] / tl, ta[2] / tl]);
    }
    // 6 mm geradeaus weiter, damit der Streifen sauber zwischen die Führungsrippen läuft
    pts.push([E[0] + tE[0] * 6, E[1] + tE[1] * 6, E[2] + tE[2] * 6]); tans.push(tE);
    pts.unshift([P0[0], P0[1], P0[2] - 2]); tans.unshift([0, 0, 1]);
    const bAx: V3 = [-th[1], th[0], 0];
    // Rückseite des Streifens (zur Figurwand hin): Vorzeichen der Querachse u = b × t am Ende
    const tl = tans[tans.length - 2], uE = [bAx[1] * tl[2] - bAx[2] * tl[1], bAx[2] * tl[0] - bAx[0] * tl[2], bAx[0] * tl[1] - bAx[1] * tl[0]];
    const sg = uE[0] * sh.nE[0] + uE[1] * sh.nE[1] + uE[2] * sh.nE[2] >= 0 ? 1 : -1;
    return { pts, tans, b: bAx, s: sg, P0, E, wd: sh.wd, R, far: sh.far };
  }
  /** Einführöffnung: großes Rechteck senkrecht von unten durch Sockeldecke und Unterseite der Figur in deren Hohlraum –
   *  dort, wo die Figur unten verdeckt ist (zwischen den Beinen, unter dem Rock). Außenflächen der Figur bleiben unberührt:
   *  jede Stelle muss von unten zuerst auf eine Unterseite treffen, dahinter muss Hohlraum sein. */
  let openCache: { key: string; v: ReturnType<typeof planOpeningRaw> } | null = null;
  function planOpening(w: ManifoldToplevel) {
    if (!openOn || !strips.length || !plinthExpected() || !footPoly || !hollow) return null;
    const sh = shaftInfo(); if (!sh) return null;
    const key = [sh.x, sh.y, openW, openL, plinthMargin, plinthOff, HOLLOW_WALL, plate.wall, sh.wd, workFor?.positions.length].join('|');
    if (openCache?.key === key) return openCache.v;
    const v = planOpeningRaw(w, sh);
    openCache = { key, v };
    return v;
  }
  function planOpeningRaw(w: ManifoldToplevel, sh: NonNullable<ReturnType<typeof shaftInfo>>) {
    const m = getWork(), sd = signedDistFn(m), bb = wbox(), zFig = bb.min[2], WALL = HOLLOW_WALL;
    const room = new w.CrossSection(footPoly!.polys).offset(plinthMargin - plate.wall - 2, 'Round', 2, 24).translate(plinthOff);
    const polys = room.toPolygons() as [number, number][][];
    const inRoom = (x: number, y: number) => { let c = false; for (const P of polys) for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < ((P[j][0] - P[i][0]) * (y - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
    const st = 2, rb = room.bounds();
    const x0 = rb.min[0], y0 = rb.min[1], nx = Math.max(1, Math.floor((rb.max[0] - x0) / st)), ny = Math.max(1, Math.floor((rb.max[1] - y0) / st));
    const gx = (i: number) => x0 + (i + 0.5) * st, gy = (j: number) => y0 + (j + 0.5) * st;
    // Zelle ok: im Sockel, von unten zuerst eine Unterseite (nicht höher als 30 mm über dem Sockel), dahinter Hohlraum
    const hz = new Float32Array(nx * ny).fill(NaN);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const x = gx(i), y = gy(j);
      if (!inRoom(x, y)) continue;
      // von unten nach oben: dünne Lagen (Rocksaum, Stoff ≤ 3 mm) werden durchstoßen, dicke Teile ohne Hohlraum (Bein, Hand) sperren
      let z = zFig - 1, found = NaN;
      for (let k = 0; k < 4; k++) {
        const h = rayHit(m, [x, y, z], [0, 0, 1], zFig + 35 - z);
        if (!h || h.n[2] > -0.2) break;
        if (sd([x, y, h.pos[2] + WALL + 2]) >= WALL + 0.3) { found = h.pos[2]; break; }
        const ex = rayHit(m, [x, y, h.pos[2] + 0.05], [0, 0, 1], 10);
        if (!ex || ex.pos[2] - h.pos[2] > 3) break;
        z = ex.pos[2] + 0.05;
      }
      if (Number.isNaN(found)) continue;
      hz[i * ny + j] = found;
    }
    const ok = (i: number, j: number) => !Number.isNaN(hz[i * ny + j]);
    const S = new Int32Array((nx + 1) * (ny + 1));
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) S[(i + 1) * (ny + 1) + j + 1] = (ok(i, j) ? 1 : 0) + S[i * (ny + 1) + j + 1] + S[(i + 1) * (ny + 1) + j] - S[i * (ny + 1) + j];
    const full = (i: number, j: number, a: number, b: number) => S[(i + a) * (ny + 1) + j + b] - S[i * (ny + 1) + j + b] - S[(i + a) * (ny + 1) + j] + S[i * (ny + 1) + j] === a * b;
    // Größen: Länge entlang der langen Figurachse, Breite quer; Wunschmaß oder so groß wie es passt (max. 40 × 28)
    const alongX = bb.max[0] - bb.min[0] > bb.max[1] - bb.min[1];
    const minW = Math.ceil(sh.wd + 4), wantW = openW || 28, wantL = openL || 40;
    const sizes: [number, number][] = [];
    for (let L = wantL; L >= 14; L -= 2) for (let W = Math.min(wantW, L); W >= minW; W -= 2) sizes.push([W, L]);
    sizes.sort((p, q) => q[0] * q[1] - p[0] * p[1] || q[0] - p[0]);
    for (const [W, L] of sizes) {
      const a = Math.round((alongX ? L : W) / st), b = Math.round((alongX ? W : L) / st);
      if (a > nx || b > ny) continue;
      const cand: { i: number; j: number; d: number }[] = [];
      // nur in der Nähe der gewählten Einführstelle (verschiebbar), nicht irgendwo unter dem Bauch
      for (let i = 0; i + a <= nx; i++) for (let j = 0; j + b <= ny; j++) if (full(i, j, a, b)) { const d = Math.hypot(x0 + (i + a / 2) * st - sh.x, y0 + (j + b / 2) * st - sh.y); if (d <= 30) cand.push({ i, j, d }); }
      cand.sort((p, q) => p.d - q.d);
      for (const c of cand.slice(0, 12)) {
        let top = -Infinity;
        for (let i = c.i; i < c.i + a; i++) for (let j = c.j; j < c.j + b; j++) top = Math.max(top, hz[i * ny + j]);
        top += WALL + 2;
        let good = true;
        for (let i = c.i; i < c.i + a && good; i++) for (let j = c.j; j < c.j + b; j++) if (sd([gx(i), gy(j), top]) < WALL * 0.6) { good = false; break; }
        if (!good) continue;
        const cx = x0 + (c.i + a / 2) * st, cy = y0 + (c.j + b / 2) * st, sx = a * st, sy = b * st;
        return { cx, cy, sx, sy, top, W, L, fit: !openW && !openL ? W < wantW || L < wantL : false };
      }
    }
    return null;
  }
  /** Startpunkt der Führung: auf der Figur-Unterseite knapp neben der Öffnung (gegenüber vom Streifen), damit die Leisten aufliegen. */
  function openStart(op: { cx: number; cy: number; sx: number; sy: number }, E: V3): [number, number] {
    let dx = E[0] - op.cx, dy = E[1] - op.cy; const l = Math.hypot(dx, dy);
    if (l < 1) { dx = 0; dy = 1; } else { dx /= l; dy /= l; }
    const t = Math.min(op.sx / 2 / Math.max(Math.abs(dx), 1e-6), op.sy / 2 / Math.max(Math.abs(dy), 1e-6));
    return [op.cx - dx * (t + 3.5), op.cy - dy * (t + 3.5)];
  }
  /** Rechteck-Rohr entlang des Kanals (Breite W quer, Dicke T), als Kette konvexer Hüllen. */
  function partAt(k: PartKey): { pos: V3; n: V3 } | null {
    if (k === 'shaft') { const sh = shaftInfo(); return sh ? { pos: [sh.E[0], sh.E[1], (floorZ() + sh.top) / 2], n: [0, 0, 1] } : null; }
    if (k === 'sw') return swAt;
    if (k === 'usb') return usbAt;
    if (k === 'esp') { const e = espP(); return { pos: [e.x, e.y, floorZ() + plate.t + 1], n: [0, 0, 1] }; }
    const [cx, cy] = midXY(); return { pos: [cx, cy, wbox().min[2] - plinthH() / 2], n: [0, 0, 1] };
  }
  function setPart(k: PartKey, pos: V3, n: V3) {
    if (k === 'sw' && swAt) swAt = { pos, n };
    else if (k === 'usb' && usbAt) usbAt = { ...usbAt, pos, n };
    else if (k === 'esp') espAt = { x: pos[0], y: pos[1], ang: espP().ang };
    else if (k === 'shaft') shaftAt = { x: pos[0], y: pos[1] };
    else if (k === 'plinth') { const b = wbox(); plinthOff = [pos[0] - (b.min[0] + b.max[0]) / 2, pos[1] - (b.min[1] + b.max[1]) / 2]; }
    result = null;
  }
  function nudgePart(k: PartKey, d: V3, r?: [number, number], spin = 0) {
    if (k === 'esp') { const e = espP(); espAt = { x: e.x + d[0], y: e.y + d[1], ang: (((e.ang + spin) % 360) + 360) % 360 }; result = null; }
    else if (k === 'plinth') { plinthOff = [plinthOff[0] + d[0], plinthOff[1] + d[1]]; result = null; }
    else if (k === 'shaft') { const sh = shaftInfo(); if (sh) shaftAt = { x: sh.E[0] + d[0], y: sh.E[1] + d[1] }; result = null; }
    else {
      const a = partAt(k); if (!a) return;
      setPart(k, [a.pos[0] + d[0], a.pos[1] + d[1], a.pos[2] + d[2]], r ? tilt(a.n, r) : a.n);
      if (k === 'usb' && usbAt && spin) usbAt.rot = (usbAt.rot + spin) % 360;
    }
    ghosts(); syncGizmo(); panel();
  }
  function selectPart(k: PartKey | null) {
    if (k === 'usb' && !usbAt) { usbAt = usbDefault(); usb = true; }
    if (k === 'esp' && !espAt) espAt = espP();
    selX = k; if (k) sel = null;
    if (result) { result = null; say('Zurück zur Bearbeitung – nach dem Verschieben „Lampe erzeugen“ erneut drücken.'); showModel(); }
    else { ghosts(); syncGizmo(); }
    panel();
  }

  // ---------- Ebenen (ein-/ausblenden, Beschriftung) ----------
  function labelList(dz: number): { k: LayerKey; t: string; p: V3 }[] {
    const out: { k: LayerKey; t: string; p: V3 }[] = [];
    const up = (p: V3, d = 0): V3 => [p[0], p[1], p[2] + dz + d];
    const box = (m: IndexedMesh) => { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; const a = m.positions; for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], a[i + k]); b[k + 3] = Math.max(b[k + 3], a[i + k]); } return b; };
    const ctr = (m: IndexedMesh): V3 => { const b = box(m); return [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2]; };
    const wb = wbox();
    out.push({ k: 'figur', t: 'Figur', p: up([(wb.min[0] + wb.max[0]) / 2, (wb.min[1] + wb.max[1]) / 2, wb.max[2]], 2) });
    for (const l of lights) out.push({ k: l.def.column ? 'saeule' : 'fassung', t: l.def.column ? 'Lichtsäule' : l.def.name, p: up(l.pos) });
    if (strips.length) { const all = strips.flatMap((s) => stripPath(s).map((q) => q.pos)); const m = all[Math.floor(all.length / 2)] ?? strips[0].a; const wds = [...new Set(strips.map((s) => s.wd))].join('/'); out.push({ k: 'streifen', t: `LED-Streifen ${fmt(strips.reduce((a, s) => a + stripLen(s), 0) / 10, 0)} cm (${wds} mm)`, p: up(m) }); }
    const sh = shaftInfo(); if (sh && plateOn) out.push({ k: 'schacht', t: 'Einführkanal', p: up([sh.E[0], sh.E[1], (floorZ() + sh.top) / 2]) });
    if (swAt && (sw.shape !== 'none' || sw.id === 'touch')) out.push({ k: 'schalter', t: sw.id === 'touch' ? 'Touch TTP223' : sw.name, p: up(swAt.pos) });
    if (usb && usbAt) out.push({ k: 'buchse', t: USB_TYPES.find((u) => u.id === usbType)!.name, p: up(usbAt.pos) });
    if (esp && espHolder && plateOn) { const e = espP(); out.push({ k: 'esp', t: 'ESP32-C3', p: up([e.x, e.y, floorZ() + plate.t + 5]) }); }
    if (result?.parts?.sockel) out.push({ k: 'sockel', t: 'Sockel', p: ctr(result.parts.sockel) });
    else if (!result && plinthExpected() && footPoly) { const [cx, cy] = midXY(); out.push({ k: 'sockel', t: 'Sockel (Vorschau)', p: [cx + plinthOff[0], cy + plinthOff[1], footPoly.z0 - plinthH() / 2] }); }
    if (result?.parts?.rohr) out.push({ k: 'rohr', t: 'Rohr um Schacht/Kabel', p: ctr(result.parts.rohr) });
    if (result?.plate) out.push({ k: 'platte', t: 'Bodenplatte', p: ctr(result.plate) });
    return out;
  }
  function renderLayers(has: Partial<Record<LayerKey, boolean>>) {
    const box = q('#l-layers');
    const rows = LAYERS.filter((L) => has[L.k]).map((L) => `<label title="${L.tip}"><input type="checkbox" data-layer="${L.k}" ${vis[L.k] ? 'checked' : ''}><i style="background:#${LAYER_COL[L.k].toString(16).padStart(6, '0')}"></i>${L.name}</label>`).join('');
    box.innerHTML = `<div class="lh"><b>Ebenen</b><button class="lt" title="ein-/ausklappen">${layersOpen ? '▾' : '▸'}</button></div>` + (layersOpen ? `<div class="lr">${rows}<label class="sep"><input type="checkbox" data-layer="labels" ${vis.labels ? 'checked' : ''}>Beschriftungen im Bild</label><div class="la"><button data-lall="1">alle</button><button data-lall="0">nur Innenteile</button></div></div>` : '');
    box.querySelector<HTMLButtonElement>('.lt')!.onclick = () => { layersOpen = !layersOpen; renderLayers(has); };
    box.querySelectorAll<HTMLInputElement>('[data-layer]').forEach((x) => (x.onchange = () => { vis[x.dataset.layer as LayerKey | 'labels'] = x.checked; saveVis(); ghosts(); }));
    box.querySelectorAll<HTMLButtonElement>('[data-lall]').forEach((b) => (b.onclick = () => { const all = b.dataset.lall === '1'; for (const L of LAYERS) vis[L.k] = all || !['figur', 'sockel'].includes(L.k); saveVis(); ghosts(); }));
  }
  const saveVis = () => { try { localStorage.setItem('kp-lamp-layers', JSON.stringify(vis)); } catch { /* egal */ } };

  // ---------- Licht an/aus (Vorschau, grobe Näherung) ----------
  const GLOW_MATS: Record<string, { name: string; spread: number; wallScale: number; gain: number; tint: number }> = {
    natural: { name: 'PETG Natur/Transluzent', spread: 30, wallScale: 3, gain: 1.7, tint: 0xfff0dc },
    white: { name: 'Weiß (Lithophane)', spread: 18, wallScale: 1.4, gain: 2.0, tint: 0xffffff },
    clear: { name: 'PETG Klar', spread: 48, wallScale: 6, gain: 1.4, tint: 0xffffff },
    opaque: { name: 'deckend (dunkel)', spread: 6, wallScale: 0.5, gain: 0.4, tint: 0x9a8f80 },
  };
  function glowParams(dz: number) {
    const gm = GLOW_MATS[glowMat], sources: { pos: V3; power: number; color: number }[] = [];
    const warm = 0xffd9a8;
    for (const l of lights) {
      const pw = l.def.id === 'bambu-ring' ? 1 : Math.min(3, Math.max(0.5, lwatt(l) / 2.5));
      const off = l.base ? (l.def.id === 'bambu-ring' && !plateOn ? 1 : 3) : l.dims.sockH - l.sink + l.dims.bulbL / 2;
      sources.push({ pos: [l.pos[0] + l.n[0] * off, l.pos[1] + l.n[1] * off, l.pos[2] + l.n[2] * off + dz], power: pw, color: warm });
    }
    for (const s of strips) {
      const P = stripPath(s), every = Math.max(1, Math.round(P.length / Math.max(1, stripLen(s) / 12)));
      const pts = P.filter((_, i) => i % every === 0);
      const perM = sWatt(s) / Math.max(0.01, stripLen(s) / 1000);
      for (const q of pts) sources.push({ pos: [q.pos[0] - q.n[0] * (HOLLOW_WALL + 1), q.pos[1] - q.n[1] * (HOLLOW_WALL + 1), q.pos[2] - q.n[2] * (HOLLOW_WALL + 1) + dz], power: Math.min(1.2, Math.max(0.25, perM / 14.4 * 0.6)), color: warm });
    }
    return { sources, spread: gm.spread, trans: gm.gain * Math.exp(-HOLLOW_WALL / gm.wallScale), tint: gm.tint };
  }

  // ---------- Vorschau ----------
  async function ghosts() {
    viewer.glow(null);
    viewer.clearOverlays();
    if (!store.model) return;
    const w = await manifold();
    const gc = gcScope(w);
    try {
      const socks: IndexedMesh[] = [], bulbs: IndexedMesh[] = [], st: IndexedMesh[] = [], sws: IndexedMesh[] = [];
      for (const l of lights) {
        if (l.def.column) { socks.push(toIndexed(place(columnPart(w, l), l))); continue; }
        const b = lightBodies(w, l, 0); if (b.sock) socks.push(toIndexed(place(b.sock, l))); bulbs.push(toIndexed(place(b.bulb, l)));
      }
      for (const s of strips) st.push(toIndexed(stripGhost(w, s)));
      const shaftG: IndexedMesh[] = [], usbG: IndexedMesh[] = [];
      if (strips.length && plateOn) {
        const zt = floorZ() + plate.t + plate.cavity, op = planOpening(w);
        const cv = op ? shaftCurve(w, op.top - HOLLOW_WALL - 2, openStart(op, shaftInfo()!.E)) : shaftCurve(w, zt);
        if (op) shaftG.push(toIndexed(w.Manifold.cube([op.sx, op.sy, op.top - zt + 2], true).translate([op.cx, op.cy, (op.top + zt - 2) / 2])));
        if (cv && op) shaftG.push(toIndexed(rectChain(w, cv, -gapFor(cv.wd) / 2, gapFor(cv.wd) / 2, 1 - gH, 1)));
        else if (cv) { shaftG.push(toIndexed(rectChain(w, cv, -gapFor(cv.wd) / 2, gapFor(cv.wd) / 2, 1 - gH, 1))); shaftG.push(toIndexed(w.Manifold.cube([gapFor(cv.wd), gH, zt - floorZ() - plate.t], true).rotate([0, 0, Math.atan2(cv.b[1], cv.b[0]) * 180 / Math.PI]).translate([cv.P0[0], cv.P0[1], (zt + floorZ() + plate.t) / 2]))); }
      }
      if (pendingA) st.push(toIndexed(w.Manifold.sphere(2, 16).translate(pendingA.pos)));
      const sb = switchBody(w) ?? (swAt && sw.id === 'touch' ? place(w.Manifold.cube([touchW, touchH, 1.6], true).translate([0, 0, -1.2 - 0.8]).add(w.Manifold.cube([6, 4, 1.2], true).translate([0, 0, -1.2 - 2.2])), swAt) : null);
      if (sb) sws.push(toIndexed(sb));
      if (usb && usbAt) usbG.push(toIndexed(usbBody(w, true)));
      const parts: IndexedMesh[] = [];
      if (esp && espHolder && plateOn) { const e = espP(), z = floorZ() + plate.t; parts.push(toIndexed(w.Manifold.cube([22.5, 18, 1.6], true).add(w.Manifold.cube([9, 3.4, 3.2], true).translate([11.25 - 3.5, 0, 2.4])).rotate([0, 0, e.ang]).translate([e.x, e.y, z + 3]))); }
      let plinthG: IndexedMesh | null = null;
      if (!result && plinthExpected() && footPoly) { const F = new w.CrossSection(footPoly.polys).offset(plinthMargin, 'Round', 2, 48).translate(plinthOff); plinthG = toIndexed(F.extrude(plinthH()).translate([0, 0, footPoly.z0 - plinthH()])); }
      // nach dem Erzeugen mit Sockel liegt alles um die Sockelhöhe höher
      const dz = result ? zShift : 0;
      const sh = (a: IndexedMesh[]) => dz ? a.map((m) => { const p = new Float32Array(m.positions); for (let i = 2; i < p.length; i += 3) p[i] += dz; return { positions: p, indices: m.indices }; }) : a;
      // fertige Lampe: Geister verdeckt zeichnen (Innenteile nur mit Röntgen oder ausgeblendeter Figur sichtbar)
      const dt = !!result;
      const has: Partial<Record<LayerKey, boolean>> = { figur: true };
      const draw = (k: LayerKey, a: IndexedMesh[], col: number, op: number) => { if (!a.length) return; has[k] = true; if (vis[k] && !glowOn) viewer.addOverlay(sh(a), col, op, dt); };
      draw('fassung', socks, LAYER_COL.fassung, 0.85);
      draw('leucht', bulbs, LAYER_COL.leucht, 0.55);
      draw('streifen', st, LAYER_COL.streifen, 0.9);
      draw('schacht', shaftG, LAYER_COL.schacht, 0.9);
      draw('schalter', sws, LAYER_COL.schalter, 0.8);
      draw('buchse', usbG, LAYER_COL.buchse, 0.85);
      draw('esp', parts, LAYER_COL.esp, 0.85);
      if (plinthG) { has.sockel = true; if (vis.sockel && !glowOn) viewer.addOverlay([plinthG], LAYER_COL.sockel, 0.3); }
      if (result) {
        const rp = result.parts;
        if (rp?.sockel) { has.sockel = true; if (vis.sockel) viewer.addSolid(rp.sockel, LAYER_COL.sockel); }
        if (rp?.rohr) { has.rohr = true; if (vis.rohr) viewer.addSolid(rp.rohr, LAYER_COL.rohr); }
        if (result.plate) { has.platte = true; if (vis.platte) viewer.addSolid(result.plate, LAYER_COL.platte); }
        if (result.extra?.length) { has.saeule = true; if (vis.saeule) for (const x of result.extra) viewer.addSolid(x, LAYER_COL.saeule); }
      }
      viewer.setMainVisible(vis.figur);
      if (measLines) { has.mess = true; if (vis.mess) viewer.addLines(measLines, 0x2fbf71); }
      if (vis.labels && !glowOn) for (const L of labelList(dz)) if (vis[L.k] && (has[L.k] || (L.k === 'fassung' && has.leucht) || (L.k === 'saeule' && has.fassung))) viewer.addLabel(L.t, L.p, '#' + LAYER_COL[L.k].toString(16).padStart(6, '0'));
      renderLayers(has);
      if (glowOn) viewer.glow(glowParams(dz));
    } catch (e) { sayErr(e); }
    gc.end();
  }
  function showModel(recenter = false) {
    if (!store.model) return;
    const m = result ? result.parts?.figur ?? result.model : getWork();
    viewer.show(m, undefined, undefined, recenter);
    ghosts();
    syncGizmo();
  }
  function syncGizmo() {
    if (selX) {
      const flat = selX === 'esp' || selX === 'plinth' || selX === 'shaft';
      viewer.gizmo(result ? null : partAt(selX), flat ? 'translate' : gmode, (pos, n) => { if (!selX) return; setPart(selX, pos, flat ? [0, 0, 1] : n); ghosts(); syncGizmo(); panel(); });
      return;
    }
    const l = lights.find((x) => x.id === sel);
    viewer.gizmo(l && !result ? { pos: l.pos, n: l.n } : null, gmode, (pos, n) => {
      const x = lights.find((y) => y.id === sel); if (!x) return;
      x.pos = pos; x.n = n; x.check = undefined; x.meas = undefined; measLines = null; result = null;
      ghosts(); panel();
    });
  }
  /** Lage eines Leuchtmittels ändern (Pfeile/Eingabe). */
  function nudge(l: Light, d: V3, rotDeg?: [number, number]) {
    if (rotDeg) l.n = tilt(l.n, rotDeg);
    l.pos = [l.pos[0] + d[0], l.pos[1] + d[1], l.pos[2] + d[2]];
    l.check = undefined; l.meas = undefined; measLines = null; result = null;
    ghosts(); syncGizmo(); panel();
  }

  // ---------- Messen ----------
  /** Schneidet die Figur quer zur Fassungsachse in mehreren Höhen: freier Ø und Umfang der Kontur um die Achse. */
  async function measure(l: Light) {
    await busy('Messe Platz an der Fassung …');
    const w = await manifold();
    const gc = gcScope(w);
    try {
      const M = gc.add(await base(w));
      const F = frame(l.pos, l.n);
      const R = [[F[0], F[4], F[8]], [F[1], F[5], F[9]], [F[2], F[6], F[10]]];
      const t = [0, 1, 2].map((i) => -(R[0][i] * l.pos[0] + R[1][i] * l.pos[1] + R[2][i] * l.pos[2]));
      const inv = [R[0][0], R[0][1], R[0][2], 0, R[1][0], R[1][1], R[1][2], 0, R[2][0], R[2][1], R[2][2], 0, t[0], t[1], t[2], 1] as Mat4;
      const Mi = M.transform(inv);
      const D = l.dims;
      const lo = -l.sink, hi = l.def.column ? -l.sink + D.colH : -l.sink + D.sockH + D.bulbL;
      const rows: NonNullable<Light['meas']> = [];
      const segs: number[] = [];
      const toW = (x: number, y: number, z: number) => [F[0] * x + F[4] * y + F[8] * z + F[12], F[1] * x + F[5] * y + F[9] * z + F[13], F[2] * x + F[6] * y + F[10] * z + F[14]];
      const nH = 7;
      for (let i = 0; i < nH; i++) {
        const h = lo + 0.5 + ((hi - lo - 1) * i) / (nH - 1);
        const need = l.def.column ? D.colD + 6 : h < -l.sink + D.sockH ? D.sockD : D.bulbD;
        const polys = Mi.slice(h).toPolygons() as unknown as [number, number][][];
        // Kontur, die die Achse umschließt (innerste), sonst nächste Kontur
        let free = Infinity, per = 0, inside = false, par = false;
        for (const poly of polys) {
          let wn = false;
          for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) { const [xa, ya] = poly[a], [xb, yb] = poly[b]; if ((ya > 0) !== (yb > 0) && 0 < ((xb - xa) * (0 - ya)) / (yb - ya) + xa) wn = !wn; }
          let dmin = Infinity, len = 0;
          for (let a = 0; a < poly.length; a++) {
            const [ax, ay] = poly[a], [bx, by] = poly[(a + 1) % poly.length];
            const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
            dmin = Math.min(dmin, Math.hypot(ax + u * dx, ay + u * dy)); len += Math.sqrt(L2);
          }
          if (dmin < free) { free = dmin; }
          if (wn) { inside = true; par = !par; per = Math.max(per, len); }
          if (dmin < 60) for (let a = 0; a < poly.length; a++) { const [ax, ay] = poly[a], [bx, by] = poly[(a + 1) % poly.length]; segs.push(...toW(ax, ay, h), ...toW(bx, by, h)); }
        }
        // Fassungs-Ring zum Vergleich
        for (let k = 0; k < 48; k++) { const a1 = (k / 48) * Math.PI * 2, a2 = ((k + 1) / 48) * Math.PI * 2; segs.push(...toW((need / 2) * Math.cos(a1), (need / 2) * Math.sin(a1), h), ...toW((need / 2) * Math.cos(a2), (need / 2) * Math.sin(a2), h)); }
        rows.push({ h: h + l.sink, free: Number.isFinite(free) && inside ? free * 2 : NaN, per: inside ? per : NaN, need, mat: par });
      }
      l.meas = rows;
      measLines = new Float32Array(segs);
      say('Gemessen: grüne Linien = Kontur der Figur, Ringe = Fassung/Leuchtmittel. Tabelle unten beim Leuchtmittel.');
    } catch (e) { sayErr(e); }
    gc.end();
    await busy(null);
    ghosts(); panel();
  }

  // ---------- Platz automatisch finden ----------
  /** Sucht im Inneren der Figur die Stelle, an der das Leuchtmittel (senkrecht) mit Wand ringsum den meisten Platz hat. */
  async function autoPlace(): Promise<boolean> {
    if (!store.model) return false;
    let placed = false;
    const def = lightDef;
    if (def.strip && !def.column) { say('LED-Streifen ohne Fassung bitte per Klick legen – oder „LED-Lichtsäule innen“ wählen, die wird automatisch platziert.', 'warn'); panel(); return false; }
    await busy('Suche Platz im Inneren …');
    const w = await manifold();
    const gc = gcScope(w);
    try {
      const M = await base(w);
      const bb = M.boundingBox();
      const bulb = def.bulbs.find((b) => b.id === bulbId) ?? def.bulbs[0];
      // Innenwand: bei ausgehöhlter Figur 2,4 mm + Luft, sonst 2 mm
      const wall = hollow ? HOLLOW_WALL + 1.5 : 2;
      const req = def.column ? 20 / 2 + 3 + wall : Math.max(def.sockD, bulb?.d ?? 0) / 2 + wall;
      const need = def.column ? 30 : def.sockH + (bulb?.l ?? 0) + 10; // + Luft über dem Licht
      const step = Math.max(1.5, (bb.max[2] - bb.min[2]) / 120);
      const zs: number[] = [], regs: ReturnType<ManifoldToplevel['CrossSection']['square']>[] = [], rmax: number[] = [];
      for (let z = bb.min[2] + 2; z < bb.max[2] - 1; z += step) {
        const sl = M.slice(z);
        zs.push(z); regs.push(sl.offset(-req, 'Round'));
        // größter Innenkreis (grob, für die Meldung)
        const amax = Math.max(0, ...sl.decompose().map((c) => c.area())); let lo = 0, hi = Math.min(80, Math.sqrt(amax / Math.PI)); for (let k = 0; k < 7; k++) { const mid = (lo + hi) / 2; if (sl.offset(-mid, 'Round').isEmpty()) hi = mid; else lo = mid; } rmax.push(lo);
      }
      const nWin = Math.max(1, Math.ceil(need / step));
      let best: { z: number; area: number; c: [number, number]; len: number } | null = null;
      for (let i = 0; i + nWin <= zs.length; i++) {
        let I = regs[i];
        for (let k = 1; k < nWin && !I.isEmpty(); k++) I = I.intersect(regs[i + k]);
        if (I.isEmpty()) continue;
        let len = nWin;
        if (def.column) { let J = I; while (i + len < zs.length) { const J2 = J.intersect(regs[i + len]); if (J2.isEmpty()) break; J = J2; len++; } I = J; }
        const a = I.area() * (def.column ? len : 1);
        if (!best || a > best.area) { const cb = I.bounds(); best = { z: zs[i], area: a, c: [(cb.min[0] + cb.max[0]) / 2, (cb.min[1] + cb.max[1]) / 2], len: len * step }; }
      }
      // welche Leuchtmittel würden (grob) passen?
      const fitsAny = (r: number, h: number) => { const n2 = Math.max(1, Math.ceil(h / step)); for (let i = 0; i + n2 <= rmax.length; i++) { let ok = true; for (let k = 0; k < n2 && ok; k++) ok = rmax[i + k] >= r; if (ok) return true; } return false; };
      const fitList = LIGHTS.filter((d) => !d.strip && d.bulbs.length).flatMap((d) => d.bulbs.filter((b) => fitsAny(Math.max(d.sockD, b.d) / 2 + wall, d.sockH + b.l)).slice(0, 1).map(() => d.name.replace(/ \(.*\)/, ''))).slice(0, 8);
      const fitTxt = fitList.length ? ` Senkrecht passen würden: ${fitList.join(', ')}.` : ' Senkrecht passt keine Fassung – LED-Streifen/LED-Filament in Nut oder Kanal verwenden.';
      if (!best) {
        const mi = rmax.indexOf(Math.max(...rmax));
        say(`Kein Platz für ${def.name} senkrecht im Inneren: gebraucht Ø ${fmt(req * 2)} mm über ${fmt(need)} mm Höhe, so viel Platz am Stück hat die Figur innen nirgends (breiteste Stelle auf Höhe ${fmt(zs[mi] - bb.min[2])} mm, ca. Ø ${fmt(rmax[mi] * 2)} mm, aber nicht hoch genug). Figur größer skalieren oder andere Fläche als Boden (Rechtsklick).${fitTxt}`, 'warn');
      } else {
        placed = true;
        const pos: V3 = [best.c[0], best.c[1], best.z + (def.sockIn || 0)];
        const keep = upright; upright = true;
        addLight(pos, [0, 0, 1]);
        upright = keep;
        const l = lights[lights.length - 1];
        l.sink = def.sockIn || 0;
        if (def.column) { l.dims.colH = Math.max(20, Math.floor(best.len - 4)); l.pos = [best.c[0], best.c[1], best.z]; l.sink = 0; }
        say(`Platz gefunden: ${def.name} sitzt jetzt mittig im größten Hohlraum (X ${fmt(pos[0], 1)}, Y ${fmt(pos[1], 1)}, Höhe ${fmt(best.z - bb.min[2], 0)} mm über dem Boden)${def.column ? `, Säule ${fmt(l.dims.colH)} mm hoch` : ''}. Mit Griff oder Pfeilen feinjustieren, „Messen“ zeigt die Wand.`);
      }
    } catch (e) { sayErr(e); }
    gc.end();
    await busy(null);
    showModel(); panel();
    return placed;
  }

  // ---------- Kugel erkennen und durch eine echte Lampe ersetzen ----------
  /** Größte gut sichtbare Kugel der Figur (mind. Ø 25 mm, mind. halb sichtbar) – z. B. eine Kristallkugel in den Händen. */
  function detectOrb(): Orb | null {
    if (!store.model) return null;
    const m = getWork();
    if (orbFor === m) return orbFound;
    orbFor = m;
    try { orbFound = findOrbs(m).find((o) => o.r * 2 >= 25 && o.coverage >= 0.5 && o.err <= o.r * 0.04) ?? null; }
    catch { orbFound = null; }
    return orbFound;
  }
  /** Negativteile der 3MF auswerten: eine Kugel (Platz für den Glaskolben) und darunter eine senkrechte Bohrung (Fassung). */
  function detectPrep(): Prep | null {
    const m = store.model;
    if (!m || orient) return null; // nach „Fläche als Boden“ passen die Teile nicht mehr zur Lage
    if (prepFor === m) return prepFound;
    prepFor = m; prepFound = null;
    const negs = m.negatives ?? [];
    if (!negs.length) return null;
    const info = negs.map((n) => {
      const P = n.mesh.positions, I = n.mesh.indices, lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); }
      let v = 0;
      for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3; v += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6; }
      const sz: V3 = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], fill = Math.abs(v) / Math.max(1e-9, sz[0] * sz[1] * sz[2]);
      const same = (a: number, b: number) => Math.abs(a - b) <= 0.06 * Math.max(a, b);
      const kind = same(sz[0], sz[1]) && same(sz[1], sz[2]) && Math.abs(fill - Math.PI / 6) < 0.07 ? 'sphere' : Math.abs(fill - Math.PI / 4) < 0.09 ? 'cyl' : 'other';
      return { mesh: n.mesh, lo, hi, sz, kind, c: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] as V3 };
    });
    const sph = info.filter((x) => x.kind === 'sphere').sort((a, b) => b.sz[0] - a.sz[0])[0];
    if (!sph) return null;
    const r = sph.sz[0] / 2, c = sph.c;
    // senkrechte Bohrung direkt unter der Kugel: Achse z, Mitte innerhalb des halben Kugelradius, Oberkante bis knapp unter/in der Kugel
    const bores = info.filter((x) => x.kind === 'cyl' && x.sz[2] > Math.min(x.sz[0], x.sz[1]) * 0.9 && Math.abs(x.sz[0] - x.sz[1]) < 0.08 * x.sz[0]
      && Math.hypot(x.c[0] - c[0], x.c[1] - c[1]) < r * 0.5 && x.hi[2] <= c[2] && x.hi[2] >= c[2] - r - 15).sort((a, b) => b.sz[0] - a.sz[0]);
    const b = bores[0];
    const wb = wbox();
    prepFound = {
      c, r,
      bore: b ? { d: b.sz[0], top: b.hi[2], bottom: b.lo[2] } : null,
      channels: info.filter((x) => x.kind === 'cyl' && x !== b).length,
      exitOut: info.some((x) => x.kind === 'cyl' && (x.lo[0] < wb.min[0] || x.lo[1] < wb.min[1] || x.hi[0] > wb.max[0] || x.hi[1] > wb.max[1])),
      negs: negs.map((n) => n.mesh),
    };
    return prepFound;
  }
  /** Vorbereiteten Lampenplatz übernehmen: nur die Negativteile schneiden, Lampe zur Anzeige hineinsetzen, flacher Deckel. */
  async function usePrep(p: Prep) {
    const g = globeFor(p.r * 2);
    if (!g) { say('Keine Kugellampe in der Liste gefunden.', 'error'); panel(); return; }
    lightDef = g.def; bulbId = g.bulb.id; userPickedType = true;
    lights = []; strips = []; pendingA = null; shaftAt = null; sel = null; selX = null; mode = null; measLines = null; result = null;
    esp = false; espAt = null; usb = false; usbAt = null; swAt = null;
    sw = SWITCHES.find((x) => x.id === 'cord') ?? sw;
    hollow = false; plateOn = true; floorMode = 'figure'; plate.cavity = 10;
    addLight([p.c[0], p.c[1], p.c[2]], [0, 0, 1]);
    const l = lights[lights.length - 1];
    l.prep = true; l.cut = false; l.cable = false; l.orb = { c: p.c, r: p.r };
    if (p.bore) l.dims = { ...l.dims, sockD: p.bore.d, sockH: Math.max(5, p.bore.top - p.bore.bottom) };
    orbFit(l);
    say(`💡 Vorbereiteter Lampenplatz aus der 3MF übernommen: Kugel Ø ${fmt(p.r * 2, 1)} mm${p.bore ? `, Fassungsbohrung Ø ${fmt(p.bore.d, 1)} × ${fmt(p.bore.top - p.bore.bottom, 0)} mm` : ''}${p.channels ? `, ${p.channels} ${p.channels > 1 ? 'Kabelkanäle' : 'Kabelkanal'}` : ''}. Geschnitten werden nur deine Negativteile; dazu ein flacher Deckel mit 10 mm Kabelraum. Lampe: ${g.def.name} mit ${g.bulb.name} (Ø ${fmt(g.bulb.d)} mm), Schnurschalter im Kabel.`);
    await build();
  }
  /** Kugellampen aus der Liste (Glaskolben rund), passend zum Kugeldurchmesser */
  function globeFor(d: number) {
    const all = LIGHTS.filter((x) => !x.strip && !x.column).flatMap((x) => x.bulbs.filter((b) => /kugel|globe/i.test(b.name)).map((b) => ({ def: x, bulb: b })));
    return all.sort((a, b) => Math.abs(a.bulb.d - d) - Math.abs(b.bulb.d - d))[0] ?? null;
  }
  /** Lampe, die eine Kugel ersetzt: Fassung so setzen, dass die Kolbenmitte auf der Kugelmitte bleibt (auch nach Wechsel der Lampe). */
  function orbFit(l: Light) {
    if (!l.orb) return;
    l.sink = l.dims.sockH; l.n = [0, 0, 1];
    l.pos = [l.orb.c[0], l.orb.c[1], l.orb.c[2] - (l.dims.bulbL - l.dims.bulbD / 2)];
  }
  /** Gedruckte Kugel entfernen, Fassung darunter, Glaskolben an ihre Stelle; flacher Deckel mit kleinem Kabelraum. */
  async function useOrb(o: Orb) {
    const g = globeFor(o.r * 2);
    if (!g) { say('Keine Kugellampe in der Liste gefunden.', 'error'); panel(); return; }
    lightDef = g.def; bulbId = g.bulb.id; userPickedType = true;
    lights = []; strips = []; pendingA = null; shaftAt = null; sel = null; selX = null; mode = null; measLines = null; result = null;
    esp = false; espAt = null; usb = false; usbAt = null; swAt = null;
    sw = SWITCHES.find((x) => x.id === 'cord') ?? sw;
    hollow = false; plateOn = true; floorMode = 'figure';
    plate.cavity = 10; // nur ein flacher Kabelraum unter dem Deckel
    const bulb = g.bulb, def = g.def;
    // Glaskolben-Mitte liegt bei Fassungsoberkante + Länge − Ø/2 → Fassungsoberkante so, dass die Mitte auf der Kugelmitte liegt
    const top = o.c[2] - (bulb.l - bulb.d / 2);
    const keep = upright; upright = true;
    addLight([o.c[0], o.c[1], top], [0, 0, 1]);
    upright = keep;
    const l = lights[lights.length - 1];
    l.cut = true; l.cable = true; l.orb = { c: o.c, r: o.r }; orbFit(l);
    say(`🔮 Kugel ersetzt: ${def.name} mit ${bulb.name} (Ø ${fmt(bulb.d)} mm) an der Stelle der gedruckten Kugel (Ø ${fmt(o.r * 2, 1)} mm). Lampe wird erzeugt …`);
    await build();
  }

  // ---------- Prüfen ----------
  async function check() {
    if (!store.model || !lights.length) return;
    await busy('Prüfe Platz, Maßstab und Wärme …');
    const w = await manifold();
    const gc = gcScope(w);
    scaleHint = '';
    try {
      const M = await base(w);
      gc.add(M);
      const bb = M.boundingBox(), size = [0, 1, 2].map((k) => bb.max[k] - bb.min[k]);
      const vol = store.printer.volume;
      let need = 1;
      for (const l of lights) {
        if (l.base) { l.check = ['Im Sockel unter der Figur: leuchtet durch ein Lichtfenster von unten in die Figur. Mit lichtdurchlässigem Filament (Weiß, Natur/Transluzent) leuchtet die ganze Figur.']; l.level = 'ok'; continue; }
        const out: string[] = [];
        let level: Light['level'] = 'ok';
        const b = lightBodies(w, l, 0);
        // Platz um die Fassung: Modell in das Fassungssystem drehen und quer schneiden
        if (b.sock && l.sink > 0 && !l.def.column) {
          const F = frame(l.pos, l.n), R = [[F[0], F[4], F[8]], [F[1], F[5], F[9]], [F[2], F[6], F[10]]];
          // Inverse: R^T, -R^T·p
          const t = [0, 1, 2].map((i) => -(R[0][i] * l.pos[0] + R[1][i] * l.pos[1] + R[2][i] * l.pos[2]));
          // Spalten der Inversen = Zeilen von R
          const inv = [R[0][0], R[0][1], R[0][2], 0, R[1][0], R[1][1], R[1][2], 0, R[2][0], R[2][1], R[2][2], 0, t[0], t[1], t[2], 1] as Mat4;
          const Mi = M.transform(inv);
          let avail = Infinity;
          // nur den unteren Teil prüfen – oben darf die Fassung aus einer gewölbten Fläche herausschauen
          for (const h of [-l.sink + 0.5, -l.sink * 0.75, -l.sink * 0.5].filter((h) => h < -0.4)) {
            const cs = Mi.slice(h);
            const polys = cs.toPolygons() as unknown as [number, number][][];
            for (const poly of polys) for (let i = 0; i < poly.length; i++) {
              const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
              const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
              const u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
              avail = Math.min(avail, Math.hypot(ax + u * dx, ay + u * dy));
            }
          }
          const r = l.dims.sockD / 2 + 0.4 + 2;
          if (Number.isFinite(avail)) {
            if (avail < r) {
              const s = r / avail;
              need = Math.max(need, s);
              out.push(`Zu wenig Platz für die ${l.def.name}-Fassung: ${avail < l.dims.sockD / 2 + 0.4 ? 'sie bricht seitlich durch die Wand' : `um sie herum bleiben nur ${fmt(avail - l.dims.sockD / 2 - 0.4, 1)} mm Wand (mind. 2 mm)`}. Figur auf mindestens ${fmt(Math.ceil(s * 100))} % vergrößern oder eine kleinere Fassung nehmen.`);
              level = 'error';
            } else out.push(`Fassung passt: ${fmt(avail - l.dims.sockD / 2 - 0.4, 1)} mm Wand ringsum.`);
          }
        }
        // Leuchtmittel: Kollision bzw. Abstand
        const bulbW = place(b.bulb, l);
        const hit = M.intersect(bulbW).volume();
        let gap = 0;
        if (hit > 1 && !l.cut) { out.push(`Das Leuchtmittel steckt ${fmt(hit / 1000, 1)} cm³ tief in der Figur – „Platz freischneiden“ einschalten oder anders setzen.`); level = 'error'; gap = 0; }
        else if (l.cut) gap = 0.4;
        else { try { gap = M.minGap(bulbW, 30); } catch { gap = 30; } }
        l.gap = gap;
        l.check = out; l.level = level;
      }
      const fitsNow = size.every((v, k) => v <= vol[k]);
      const scaled = size.map((v) => v * need);
      if (need > 1.001) scaleHint = `Empfohlener Maßstab: ${fmt(Math.ceil(need * 100))} % → ${scaled.map((v) => fmt(v)).join(' × ')} mm. ${scaled.every((v, k) => v <= vol[k]) ? `Passt noch in den ${store.printer.name}.` : `Passt dann NICHT mehr in den ${store.printer.name} (${vol.join(' × ')} mm) – kleinere Fassung wählen (z. B. G9, LED-Ring oder Teelicht) oder die Figur teilen.`} Skalieren geht im Editor mit dem Text-Befehl „skaliere ${Math.ceil(need * 100)} %“; danach die Leuchtmittel neu setzen.`;
      else if (!fitsNow) scaleHint = `Die Figur ist schon jetzt größer als der Bauraum des ${store.printer.name}.`;
      say('Prüfung fertig.');
    } catch (e) { sayErr(e); }
    gc.end();
    await busy(null);
    panel();
  }

  // ---------- Wärme ----------
  function heat() {
    const rows: { name: string; src: number; part: number }[] = [];
    for (const l of lights) rows.push({ name: `${l.def.name} – ${l.bulb.name}${l.def.column ? ` (${fmt(colLen(l) / 10)} cm Streifen, ${fmt(colWatt(l), 1)} W)` : ''}`, src: l.bulb.temp, part: partTemp(l.bulb.temp, l.def.column ? 3 : l.gap ?? (l.cut ? 0.4 : 5), vent) });
    for (const s of strips) {
      // tempFull gilt für ca. 14,4 W/m; schwächere Streifen (z. B. 5 V einfarbig 6 W/m) werden deutlich weniger warm,
      // die Wärme verteilt sich über die Länge – Belüftungs-Zuschlag deshalb ebenfalls anteilig
      const f = Math.min(1.5, Math.max(0.3, (sWatt(s) / Math.max(0.01, stripLen(s) / 1000)) / 14.4));
      const src = 25 + (s.type.tempFull - 25) * f;
      rows.push({ name: `LED-Streifen ${s.type.name} ${s.volt} V (${fmt(stripLen(s) / 10, 0)} cm, ${fmt(sWatt(s), 1)} W)`, src, part: src + [0, 10, 25][vent] * f });
    }
    const max = rows.reduce((m, r) => Math.max(m, r.part), 0);
    const fdm = MATERIALS.filter((m) => m.kind === 'FDM' && !m.abrasive);
    const order = ['pla', 'petg', 'asa', 'abs', 'pc'];
    const rec = order.map((id) => fdm.find((m) => m.id === id)!).find((m) => m && m.hdt >= max + 15) ?? null;
    return { rows, max, rec };
  }

  // ---------- Erzeugen ----------
  const SKIN = 1.2;
  /** Modelle, bei denen schon nach der Standfläche gefragt wurde */
  const standAsked = new WeakSet<IndexedMesh>();
  /**
   * Wie hoch darf das Lichtfenster über dem Ring sein? Senkrecht nach oben bis zur Oberseite des
   * Materials darüber (Strahl an 5 Stellen), minus 1,2 mm Haut. Ohne Treffer: frei (Licht geht in die Figur).
   */
  function windowRoom(pos: V3, r: number) {
    const m = getWork();
    const at = (dx: number, dy: number) => {
      const o: V3 = [pos[0] + dx * r, pos[1] + dy * r, pos[2] + 0.01];
      const h1 = rayHit(m, o, [0, 0, 1], 1000); if (!h1) return Infinity;
      // Startpunkt unter der Figur (Sockel): erst Eintritt, dann Austritt; sonst ist der erste Treffer schon der Austritt
      const inside = o[2] >= wbox().min[2] - 0.01;
      const h2 = inside ? h1 : rayHit(m, [h1.pos[0], h1.pos[1], h1.pos[2] + 0.05], [0, 0, 1], 1000);
      return (h2 ? h2.pos[2] : h1.pos[2]) - SKIN - pos[2];
    };
    return { center: at(0, 0), rim: Math.min(at(0.7, 0), at(-0.7, 0), at(0, 0.7), at(0, -0.7)) };
  }
  async function build(retry?: string) {
    if (!store.model) return;
    await ensureSimple();
    await busy('Lampe wird erzeugt …');
    const w = await manifold();
    const gc = gcScope(w);
    try {
      let M = await base(w);
      const notes: string[] = retry ? [retry] : [];
      // Boden: eigene Standfläche zu klein (liegende Figur, Füße) → Sockel unter der Figur
      plinthUsed = plateOn && (floorMode === 'plinth' || (floorMode === 'auto' && (forcedFor === getWork() || measureFloor(M).needPlinth)));
      let didHollow = false;
      if (hollow) {
        const tris = getWork().indices.length / 3;
        if (tris > HOLLOW_MAX_TRIS) notes.push('Nicht ausgehöhlt: Modell ist für den Browser zu fein – im Slicer 0 % Infill und 3–4 Wände einstellen, wirkt genauso.');
        else if (tris <= 40000) { await busy('Höhle die Figur aus …'); M = modelOp(w, M, { op: 'hollow', wall: HOLLOW_WALL, drain: 0 }); didHollow = true; }
        else {
          // feine Modelle: Innenkörper über Abstandsfeld (schnell, Wand ± ca. 0,5 mm)
          await busy('Höhle die Figur aus (Abstandsfeld) …');
          const bb = M.boundingBox(), vol = (bb.max[0] - bb.min[0]) * (bb.max[1] - bb.min[1]) * (bb.max[2] - bb.min[2]);
          const edge = Math.max(1, Math.cbrt(vol / 400000));
          const inner = w.Manifold.levelSet(signedDistFn(getWork()), { min: [bb.min[0] + 1, bb.min[1] + 1, bb.min[2] + 1], max: [bb.max[0] - 1, bb.max[1] - 1, bb.max[2] - 1] }, edge, HOLLOW_WALL);
          if (!inner.isEmpty()) { M = M.subtract(inner); didHollow = true; } else notes.push('Nicht ausgehöhlt: zu dünn für 2,4 mm Wand.');
        }
      }
      // LED-Führung innen an der Wand (nur bei ausgehöhlter Figur, sonst Kanal unter der Oberfläche)
      const ribs: Manifold[] = [];
      for (const s of strips) if (s.mode === 'wall' && didHollow) ribs.push(stripRibs(w, s));
      if (strips.some((s) => s.mode === 'wall') && !didHollow) notes.push('LED-Streifen „innen an der Wand“: Figur ist nicht ausgehöhlt – stattdessen Kanal 1,2 mm unter der Oberfläche.');
      if (ribs.length) M = M.add(w.Manifold.union(ribs));
      let zFloor = M.boundingBox().min[2];
      const zFig = zFloor;
      if (plinthUsed) {
        await busy('Sockel unter der Figur …');
        const p = addPlinth(w, M, { t: plate.t, cavity: plate.cavity, margin: plinthMargin, shift: plinthOff });
        M = p.model; zFloor -= p.height;
        if (p.uncovered > 1) notes.push(`Achtung: ${fmt(p.uncovered, 0)} mm² Auflagefläche stehen nicht auf dem Sockel – Sockel zurückschieben oder Rand vergrößern.`);
        notes.push(`Sockel unter der Figur (${Math.round(p.height)} mm hoch), weil ${floorMode === 'plinth' ? 'so gewählt' : 'im Fuß der Figur kein zusammenhängender Platz für Platte und Elektronik ist'} – Bodenplatte und Elektronik sitzen im Sockel.`);
      }
      const cuts: Manifold[] = [];
      const posts: Manifold[] = [], cables: Manifold[] = [];
      const extra: IndexedMesh[] = [];
      const baseLights = lights.filter((l) => l.base);
      const prepL = lights.find((l) => l.prep);
      const prep = prepL ? detectPrep() : null;
      if (prepL && prep) {
        // Lampenplatz aus der 3MF: genau die Negativteile abziehen (bei schon reparierter Figur ändert das nichts mehr)
        for (const nm of prep.negs) {
          const mm = new w.Mesh({ numProp: 3, vertProperties: nm.positions, triVerts: nm.indices }); mm.merge();
          const N = new w.Manifold(mm);
          if (N.status() === 'NoError' && !N.isEmpty()) cuts.push(N);
        }
        notes.push(`Lampenplatz aus deinen Negativteilen: Kugel Ø ${fmt(prep.r * 2, 1)} mm${prep.bore ? `, Fassungsbohrung Ø ${fmt(prep.bore.d, 1)} mm` : ''}${prep.channels ? `, ${prep.channels} ${prep.channels > 1 ? 'Kabelkanäle' : 'Kabelkanal'}` : ''} – sonst wird nichts zusätzlich gebohrt.${prep.exitOut ? ' Das Kabel geht durch deinen Kanal nach außen, der Deckel hat deshalb keinen eigenen Kabelschlitz.' : ''}`);
      }
      for (const l of lights) {
        if (l.base || l.prep) continue;
        const b = lightBodies(w, l);
        if (l.def.column) { extra.push(toIndexed(place(columnPart(w, l), l))); if (l.cut) cuts.push(place(b.bulb, l)); }
        if (b.sock) cuts.push(place(b.sock, l));
        if (l.cut) cuts.push(place(b.bulb, l));
        if (l.orb) {
          // Kugel ersetzen: gedruckte Kugel weg; um die Fassung ein Kragen, falls die Figur darunter schmaler ist als die Fassung
          const o = l.orb, rs = l.dims.sockD / 2 + 2.4, zTop = l.pos[2], zBot = Math.max(zFloor, zTop - l.dims.sockH);
          if (zTop - zBot > 1) M = M.add(w.Manifold.cylinder(zTop - zBot, rs, rs, 72).translate([l.pos[0], l.pos[1], zBot]));
          cuts.push(w.Manifold.sphere(o.r + 0.4, 96).translate(o.c));
          const inCav = zTop - l.dims.sockH <= zFloor + (plateOn ? plate.t + plate.cavity : 0);
          const dK = o.r * 2, dB = l.dims.bulbD, sc = dB / dK;
          const sizeTxt = Math.abs(sc - 1) < 0.06 ? ' Die Lampe ist fast genau so groß wie die Kugel.'
            : sc > 1 ? ` Die Lampe (Ø ${fmt(dB)} mm) ist ${fmt(dB - dK, 0)} mm größer als die Kugel, die Hände werden dafür etwas freigeschnitten. Soll sie genau passen: Figur im Editor auf ${fmt(Math.round(sc * 100))} % skalieren („skaliere ${Math.round(sc * 100)} %“) und hier neu erkennen lassen.`
            : ` Die Lampe (Ø ${fmt(dB)} mm) ist ${fmt(dK - dB, 0)} mm kleiner als die Kugel.`;
          notes.push(`Gedruckte Kugel (Ø ${fmt(o.r * 2, 1)} mm) entfernt, an ihrer Stelle sitzt die Lampe.${sizeTxt} Die Fassung steckt darunter in einem Kragen (Ø ${fmt(rs * 2, 0)} mm)${inCav ? ' und reicht bis in den Kabelraum – von unten einschieben, Lampe von oben eindrehen' : ' – Fassung von oben einsetzen, Kabel durch den Kanal nach unten'}.`);
        }
        if (l.cable && lvolt(l) !== 3) {
          const L = cableLen(M, l);
          cables.push(place(w.Manifold.cylinder(L + 0.6, 4.5, 4.5, 32).translate([0, 0, -l.sink - L]), l));
          // Kabelrohr: überbrückt Luft zwischen Figur und Boden/Sockel (z. B. unter dem Bauch einer liegenden Figur)
          if (l.n[2] > 0.7) posts.push(place(w.Manifold.cylinder(L, 7, 7, 32).translate([0, 0, -l.sink - L]), l));
        }
      }
      // LED-Streifen: Einführschacht senkrecht von unten (Hohlraum im Boden/Sockel) bis innen an den Streifen;
      // ein Rohr drumherum überbrückt Luft zwischen Figur und Boden (z. B. unter dem Rock)
      let shaftCut: Manifold | null = null, shaftDown: Manifold | null = null;
      const zTopCav = zFloor + (plateOn ? plate.t + plate.cavity : 0);
      const op = strips.length && plinthUsed && didHollow ? planOpening(w) : null;
      const zSkin = op ? op.top - HOLLOW_WALL - 2 : 0;
      const cv = strips.length ? (op ? shaftCurve(w, zSkin, openStart(op, shaftInfo()!.E)) : shaftCurve(w, zTopCav)) : null;
      let openCut: Manifold | null = null;
      if (op) {
        openCut = w.Manifold.cube([op.sx, op.sy, op.top - (zFloor + plate.t + 1)], true).translate([op.cx, op.cy, (op.top + zFloor + plate.t + 1) / 2]);
        notes.push(`Einführöffnung unten ${fmt(Math.min(op.sx, op.sy), 0)} × ${fmt(Math.max(op.sx, op.sy), 0)} mm durch Sockel und Figur-Unterseite in den Hohlraum (zwischen den Beinen/unter dem Rock, von außen verdeckt) – Bodenplatte ab, dann sieht man innen die Führung und schiebt den Streifen von unten ein.${op.fit ? ' Kleiner als 28 × 40 mm, weil die Figur dort nicht mehr Hohlraum hat.' : ''}`);
      } else if (strips.length && plinthUsed && openOn && hollow && didHollow) notes.push('Keine große Einführöffnung gefunden (unten kein Hohlraum über dem Sockel) – nur der schmale Einführschacht. Mit „✋ Schacht verschieben“ an eine andere Stelle setzen.');
      if (cv) {
        // offene Führung: Rückwand + zwei L-Leisten (Höhe gH, Überstand gLip oben), zur LED-Seite offen
        const G = gapFor(cv.wd), rt = 1.2, lipT = 0.8, W = G, T = gH + lipT;
        const vTop = 1 - gH - lipT;
        posts.push(rectChain(w, cv, -(G / 2 + rt), G / 2 + rt, 1, 2.2));
        for (const sg of [-1, 1]) {
          posts.push(rectChain(w, cv, sg > 0 ? G / 2 : -(G / 2 + rt), sg > 0 ? G / 2 + rt : -G / 2, vTop, 2.2));
          if (gLip > 0) posts.push(rectChain(w, cv, sg > 0 ? G / 2 - gLip : -G / 2, sg > 0 ? G / 2 : -G / 2 + gLip, vTop, 1 - gH));
        }
        shaftCut = rectChain(w, cv, -G / 2, G / 2, 1 - gH, 1.05);
        // senkrechtes Stück von der Kanal-Öffnung hinunter in den Hohlraum (erst nach der Bodenplatte schneiden)
        const hDown = op ? 0 : zTopCav - (zFloor + plate.t + 1);
        if (hDown > 0) shaftDown = w.Manifold.cube([W, T + 1.5, hDown + 1], true).rotate([0, 0, Math.atan2(cv.b[1], cv.b[0]) * 180 / Math.PI]).translate([cv.P0[0], cv.P0[1], zFloor + plate.t + 1 + (hDown + 1) / 2]);
        if (cv.far > 12) notes.push(`Der Einführkanal liegt ${fmt(cv.far, 0)} mm neben dem Streifen – mit „✋ Schacht verschieben“ näher an den Streifen setzen.`);
        notes.push(`Einführung als offene L-Führung (${fmt(G, 1)} mm innen, ${fmt(gH, 1)} mm hoch, ${fmt(gLip, 1)} mm Überstand) im Bogen (Radius ca. ${fmt(Math.max(cv.R, 8), 0)} mm) bis in die Führung – Streifen mit der LED-Seite nach oben von unten einschieben.`);
      }
      // Rohre und Kanäle enden an der Hohlraum-Decke (sonst stehen sie im Hohlraum bzw. stören Halter und Platte)
      const above = w.Manifold.cube([1e4, 1e4, 1e4], true).translate([0, 0, (op ? zSkin - 0.5 : zFloor + (plateOn ? plate.t + plate.cavity - 0.5 : 0)) + 5e3]);
      const postsU = posts.length ? w.Manifold.union(posts).intersect(above) : null;
      if (postsU) M = M.add(postsU);
      if (cables.length) cuts.push(w.Manifold.union(cables).intersect(above));
      if (shaftCut) cuts.push(shaftCut.intersect(above));
      for (const s of strips) { const c = s.mode === 'wall' ? (didHollow ? null : stripCut(w, s, 'chan')) : stripCut(w, s); if (c) cuts.push(c); }
      const sb = switchBody(w); if (sb) cuts.push(sb);
      // Touch-Sensor TTP223: Tasche von innen (1,2 mm Haut bleibt) + Klick-Rahmen mit Rastnasen.
      // Tasche und Rahmen erst NACH der Bodenplatte, sonst verkleinert die Tasche den Hohlraum und es entsteht ein geschlossener Kasten.
      let touchFrame: Manifold | null = null, touchCut: Manifold | null = null;
      if (sw.id === 'touch' && swAt) {
        const skin = 1.2, pcb = 1.6, W2 = touchW + 0.4, H2 = touchH + 0.4, fr = 1.4, fh = pcb + 1.3;
        touchCut = place(w.Manifold.cube([W2, H2, 26], true).translate([0, 0, -skin - 13]), swAt);
        const ring = w.Manifold.cube([W2 + 2 * fr, H2 + 2 * fr, fh], true).subtract(w.Manifold.cube([W2, H2, fh + 2], true));
        const lip = (sx: number) => w.Manifold.cube([0.7, H2 * 0.5, 0.8], true).translate([sx * (W2 / 2 - 0.35 + 0.01), 0, -fh / 2 + 0.4]);
        touchFrame = place(ring.add(lip(1)).add(lip(-1)).translate([0, 0, -skin - fh / 2]), swAt);
        if (!hollow) notes.push('Touch-Halterung: Figur „aushöhlen“, sonst kommt man von innen nicht an die Tasche.');
      }
      if (cuts.length) M = M.subtract(w.Manifold.union(cuts));
      let plateM: Manifold | null = null, pw = '';
      if (plateOn) {
        await busy('Bodenplatte …');
        const vv = voltOf();
        const usbOk = usb && (usbType === 'dc' || vv == null || vv <= 5);
        const opts: PlateOpts = { ...plate, usb: usbOk && !usbAt, usbType, noExit: (usbOk && !!usbAt) || !!(prepL && prep?.exitOut), esp: esp && espHolder, espPos: espAt ?? undefined };
        let r;
        try { r = basePlate(w, M, opts); }
        catch (e) {
          if (plinthUsed) throw new Error(`Bodenplatte nicht möglich: ${(e as Error).message}`);
          if (floorMode === 'figure') throw new Error(`Bodenplatte in der Figur nicht möglich: ${(e as Error).message} Tipp: „Boden: Sockel unter der Figur“ wählen oder per Rechtsklick eine andere Fläche als Boden.`);
          // automatisch: dann eben mit Sockel. Teile an der Bodenwand (Touch, Buchse) mit in den Sockel nehmen
          // und neu erzeugen, damit Taschen und Durchbrüche zum Sockel passen.
          const zTop = wbox().min[2] + plate.t + plate.cavity + 6;
          const ang = (n: V3) => (Math.atan2(n[1], n[0]) * 180) / Math.PI;
          forcedFor = getWork(); ratioFor = null; await ensureFoot();
          if (swAt && swAt.pos[2] < zTop) swAt = floorWallPoint(ang(swAt.n), floorZ() + plate.t + plate.cavity / 2 + 1.5);
          if (usbAt && usbAt.pos[2] < zTop) { const u = USB_TYPES.find((x) => x.id === usbType)!; usbAt = { ...floorWallPoint(ang(usbAt.n), floorZ() + plate.t + Math.max(5, u.h / 2 + 1.5)), rot: usbAt.rot }; }
          throw new Retry(`In der Figur war kein Platz für die Platte (${(e as Error).message.replace(/ –.*$/, '')}) – deshalb Sockel unter der Figur; Touch-Sensor und Buchse sitzen jetzt am Sockel.`);
        }
        M = r.model; plateM = r.plate; pw = r.warn ?? '';
        if (shaftDown) M = M.subtract(shaftDown);
        if (openCut) M = M.subtract(openCut);
        if (usbOk && usbAt) {
          const uc = usbBody(w, false);
          M = M.subtract(uc); if (plateM) plateM = plateM.subtract(uc);
          const top = zFloor + plate.t + plate.cavity;
          if (usbAt.pos[2] > top + 2 && !hollow) notes.push('Die Buchse sitzt über dem Hohlraum – Figur aushöhlen oder einen Kabelweg zur Elektronik vorsehen.');
        }
      } else if (usb && usbAt) { const uc = usbBody(w, false); M = M.subtract(uc); }
      if (touchCut) { M = M.subtract(touchCut); if (touchFrame) M = M.add(touchFrame); }
      // Ring im Sockel: Tasche unter der Decke (von unten zugänglich) + Lichtfenster nach oben in die Figur
      if (baseLights.length) {
        const bc: Manifold[] = [];
        for (const l of baseLights) {
          if (l.def.id === 'bambu-ring' && !plateOn) {
            // Tasche von unten im Fuß (Ring wird eingedrückt, 1,2-mm-Absatz hält ihn), Lichtfenster nach oben in die Figur.
            // Bei hohler Figur hält ein Kragen die Tasche, damit sie nicht frei im Hohlraum endet.
            const z0 = l.pos[2] - l.dims.sockH - 0.1, r = l.dims.sockD / 2, h = l.dims.sockH;
            M = M.add(w.Manifold.cylinder(h + 1.2, r + 1.6, r + 1.6, 96).translate([l.pos[0], l.pos[1], z0]));
            bc.push(w.Manifold.cylinder(h + 1, r, r, 96).translate([l.pos[0], l.pos[1], z0 - 1]));
            bc.push(w.Manifold.cylinder(didHollow ? 8 : 4, r - 3, r - 3, 72).translate([l.pos[0], l.pos[1], z0 + h - 0.2]));
            continue;
          }
          const ringLike = /ring|smd/.test(l.def.id);
          const r = l.dims.sockD / 2 + 0.5, top = l.pos[2], rw = ringLike ? Math.max(5, l.dims.sockD / 2 - 5) : Math.max(5, l.dims.bulbD / 2 + 1);
          bc.push(w.Manifold.cylinder(l.dims.sockH + 22, r, r, 96).translate([l.pos[0], l.pos[1], top + 1 - l.dims.sockH - 22]));
          // Fenster bzw. Platz für die Lampe nach oben (Glühlampenform ragt in die Figur)
          // Fenster nie durch dünne Stellen nach außen brechen (Felssockel, Füße): am Rand dünn → schmaleres
          // Fenster in der Mitte; auch in der Mitte dünn → flacheres Fenster mit 1,2 mm Haut oben
          const want = Math.max(plate.t + 12, ringLike ? 0 : l.dims.bulbL + 2), room = windowRoom(l.pos, rw);
          let wr = rw, wh = want;
          if (room.rim < want) {
            if (room.center >= want) { wr = Math.max(4, rw * 0.45); notes.push(`Lichtfenster schmaler (Ø ${fmt(wr * 2, 0)} mm), weil die Figur am Rand darüber dünn ist – sonst bräche es nach außen durch.`); }
            else { wh = Math.max(0, room.center); notes.push(`Lichtfenster nur ${fmt(wh, 0)} mm hoch, damit oben ${fmt(SKIN, 1)} mm Material bleiben (sonst Loch im dünnen Sockel) – das Licht scheint durch die dünne Schicht.`); }
          }
          if (wh > 0.5) bc.push(w.Manifold.cylinder(wh, wr, wr, 96).translate([l.pos[0], l.pos[1], top]));
        }
        M = M.subtract(w.Manifold.union(bc));
        notes.push(baseLights.some((l) => l.def.id === 'bambu-ring') && !plateOn ? 'Bambu-Ring-LED: Tasche Ø 18,4 mm unten im Fuß, von unten eindrücken (Absatz hält ihn), Lichtfenster nach oben. Schalten mit dem Magneten von unten (ca. 1 cm), zum Batteriewechsel herausziehen.' : 'LED-Ring sitzt in einer Tasche unter der Sockeldecke (von unten mit Heißkleber fixieren); darüber ein Lichtfenster in die Figur.');
      }
      if (hollow && didHollow) notes.push('Slicer: Stützen auf „nur auf Druckbett“ stellen – Stützen im geschlossenen Inneren der Figur bekommt man nicht mehr heraus.' + (plateOn ? ' Die Hohlraum-Decke im Boden ist als 45°-Dach geformt und braucht keine Stützen.' : ''));
      if (!lights.length && !strips.length) notes.push('Noch kein Leuchtmittel gesetzt – nur Figur und Bodenplatte erzeugt.');
      if (notes.length) pw = [pw, ...notes].filter(Boolean).join(' ');
      if (M.status() !== 'NoError' || M.isEmpty()) throw new Error('Ergebnis ist ungültig.');
      // auf das Druckbett stellen (Sockel ragt sonst unter z 0)
      zShift = -Math.min(M.boundingBox().min[2], plateM ? plateM.boundingBox().min[2] : Infinity, 0);
      if (zShift) { M = M.translate([0, 0, zShift]); if (plateM) plateM = plateM.translate([0, 0, zShift]); }
      if (extra.length && zShift) for (let i = 0; i < extra.length; i++) { const p = new Float32Array(extra[i].positions); for (let k = 2; k < p.length; k += 3) p[k] += zShift; extra[i] = { positions: p, indices: extra[i].indices }; }
      // Anzeige: Figur, Sockel und Rohr getrennt (zum Ein-/Ausblenden), Export bleibt ein Teil
      let parts: { figur: IndexedMesh; sockel?: IndexedMesh; rohr?: IndexedMesh } | undefined;
      try {
        let F = M; let S: Manifold | null = null, R: Manifold | null = null;
        if (plinthUsed) { const below = w.Manifold.cube([1e4, 1e4, 1e4], true).translate([0, 0, zFig + zShift + 0.05 - 5e3]); S = M.intersect(below); F = F.subtract(below); }
        if (postsU) { const pu = zShift ? postsU.translate([0, 0, zShift]) : postsU; R = F.intersect(pu); F = F.subtract(pu); }
        if (S || R) parts = { figur: toIndexed(F), sockel: S && !S.isEmpty() ? toIndexed(S) : undefined, rohr: R && !R.isEmpty() ? toIndexed(R) : undefined };
      } catch { parts = undefined; }
      result = { model: toIndexed(M), plate: plateM ? toIndexed(plateM) : null, extra, parts };
      say(`Lampe erzeugt: ${lights.length} Leuchtmittel, ${strips.length} LED-Streifen${sb ? ', Schalter-Ausschnitt' : ''}${plateOn ? `, Bodenplatte (${PLATE_JOINS.find((j) => j.id === plate.join)!.name})` : ''}.${pw ? ' ' + pw : ''}`, pw ? 'warn' : 'ok');
      if (result) { built.set(snap(), { result, zShift, plinthUsed, msg, lvl: msgLevel }); if (built.size > 12) built.delete(built.keys().next().value!); }
    } catch (e) {
      if (e instanceof Retry && !retry) { gc.end(); await busy(null); return build(e.message); }
      sayErr(e);
    }
    gc.end();
    await busy(null);
    showModel();
    panel();
  }

  // ---------- Klicks ----------
  function addLight(pos: V3, n: V3) {
    const bulb = lightDef.bulbs.find((b) => b.id === bulbId) ?? lightDef.bulbs[0];
    const dims = { sockD: lightDef.sockD, sockH: lightDef.sockH, bulbD: bulb.d, bulbL: bulb.l, colD: 20, colH: 60 };
    const nn: V3 = upright || lightDef.column ? [0, 0, 1] : n;
    const l: Light = { id: nextId++, def: lightDef, bulb, pos, n: nn, sink: lightDef.sockIn, cut: true, cable: true, dims };
    lights.push(l); sel = l.id; selX = null; mode = null;
    say(`${lightDef.name} gesetzt${upright ? ' (senkrecht)' : ''}. Mit dem Griff im Bild oder den Pfeilen unten verschieben/drehen. „Messen“ zeigt den Platz.`);
    result = null; measLines = null;
  }
  viewer.onContext((pos0, n, x, y) => {
    if (!store.model) return;
    const pos: V3 = result && zShift ? [pos0[0], pos0[1], pos0[2] - zShift] : pos0;
    const m = q('#l-ctx');
    m.style.left = `${x}px`; m.style.top = `${y}px`; m.hidden = false;
    m.innerHTML = `<button data-c="light">💡 ${esc(lightDef.name)} hier setzen</button><button data-c="floor">⬇️ Diese Fläche als Boden (Bodenplatte hier)</button>${orient ? '<button data-c="unfloor">↺ Ursprüngliche Lage</button>' : ''}<button data-c="x">Abbrechen</button>`;
    m.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => {
      m.hidden = true;
      if (b.dataset.c === 'light') { addLight(pos, n); showModel(); panel(); }
      else if (b.dataset.c === 'floor' || b.dataset.c === 'unfloor') {
        orient = b.dataset.c === 'floor' ? rot3(n, [0, 0, -1], orient) : null;
        work = null; lights = []; strips = []; swAt = null; usbAt = null; espAt = null; selX = null; plinthOff = [0, 0]; result = null; sel = null; measLines = null; plateOn = true;
        say(b.dataset.c === 'floor' ? 'Figur gedreht: die gewählte Fläche liegt jetzt unten, dort kommt die Bodenplatte hin. Leuchtmittel bitte neu setzen.' : 'Ursprüngliche Lage wiederhergestellt.');
        showModel(true); panel();
      }
    }));
  });
  root.addEventListener('pointerdown', (e) => { const m = q('#l-ctx'); if (!m.hidden && !m.contains(e.target as Node)) m.hidden = true; });
  viewer.onPick((pos0, n) => {
    if (!store.model || !mode) return;
    const pos: V3 = result && zShift ? [pos0[0], pos0[1], pos0[2] - zShift] : pos0;
    if (mode === 'light') {
      addLight(pos, n);
    } else if (mode === 'strip') {
      if (!pendingA) { pendingA = { pos, n }; say('Anfang gesetzt – jetzt den nächsten Punkt anklicken. Beliebig viele Abschnitte, zum Schluss „Fertig“.'); }
      else {
        const nn: V3 = [pendingA.n[0] + n[0], pendingA.n[1] + n[1], pendingA.n[2] + n[2]]; const l = Math.hypot(...nn) || 1;
        const prev = strips[strips.length - 1];
        const seg: Strip = { id: nextId++, def: lightDef, a: pendingA.pos, b: pos, n: nn.map((v) => v / l) as V3, type: sType, volt: sVolt, mode: sMode, wd: sWidth };
        strips.push(seg); pendingA = { pos, n };
        let hint = '';
        if (sMode === 'wall' && !hollow) { hollow = true; hint += ' Figur wird dafür ausgehöhlt (Haken unter 5).'; }
        if (prev && prev.b === seg.a) {
          const u = prev.b.map((v, i) => v - prev.a[i]), v2 = seg.b.map((v, i) => v - seg.a[i]);
          const cos = (u[0] * v2[0] + u[1] * v2[1] + u[2] * v2[2]) / ((Math.hypot(...u) * Math.hypot(...v2)) || 1);
          if (cos < 0) hint = ' Achtung: Knick über 90° – Streifen/Filament dort nicht knicken (Biegeradius ≥ 10 mm), lieber einen Zwischenpunkt setzen.';
        }
        if (stripLen(seg) < 10) hint += ' Abschnitt sehr kurz (< 10 mm).';
        say(`Abschnitt gesetzt (${fmt(stripLen(seg), 0)} mm). Nächsten Punkt anklicken oder „Fertig“.${hint}`, hint ? 'warn' : 'ok');
      }
    } else if (mode === 'switch') { swAt = { pos, n }; mode = null; selX = 'sw'; sel = null; const ho = sw.id === 'touch' && !hollow; if (ho) hollow = true; say(sw.id === 'touch' ? `Touch-Sensor gesetzt: er sitzt innen an der Wand (1,2 mm Haut bleibt außen), du berührst die Figur an dieser Stelle.${ho ? ' Figur wird dafür ausgehöhlt (Haken unter 5).' : ''} Mit Griff oder Pfeilen genau ausrichten.` : `${sw.name} gesetzt – mit Griff oder Pfeilen genau ausrichten.`); }
    else if (mode === 'usb') { usbAt = { pos, n, rot: 0 }; usb = true; mode = null; selX = 'usb'; sel = null; say('Buchse gesetzt: die Öffnung geht hier 2 mm durch die Wand, dahinter eine Tasche für die Buchsen-Platine. Mit Griff oder Pfeilen genau ausrichten.'); }
    result = null;
    showModel(); panel();
  });

  // ---------- Panel ----------
  /** Hinweis „Kugel erkannt“ (Erkennung läuft einmal je Modell/Lage im Hintergrund an). */
  let orbBusy = false;
  /** Datei mit mehreren Objekten: Lampenbau arbeitet nur mit dem gewählten – fertige Lampenteile (Fuß, Schirm, Platte) werden nicht mitbenutzt. */
  function siblingsHtml() {
    const sib = store.model?.siblings;
    if (!sib || sib.length < 2) return '';
    const others = sib.filter((_, i) => i !== store.model!.index);
    const lampish = others.filter((n) => /fu(ss|ß)|foot|base|sockel|boden|plate|platte|schirm|shade|stab|rod|pole|lamp/i.test(n));
    return `<div class="issue warn">🧩 Die Datei hat ${sib.length} Objekte – der Lampenbau arbeitet nur mit <b>${esc(store.model!.name)}</b>. ${lampish.length ? `Teile wie ${lampish.slice(0, 3).map((n) => `„${esc(n)}“`).join(', ')} sehen nach einer fertigen Lampe aus (Fuß, Schirm, Platte): diese werden <b>nicht</b> mitbenutzt, die Elektronik kommt in einen eigenen Sockel bzw. die Figur. Für das vorhandene Lampenteil es unter <a href="#repair">Prüfen &amp; Reparieren</a> oben auswählen.` : `Andere Objekte (${others.slice(0, 3).map((n) => `„${esc(n)}“`).join(', ')}${others.length > 3 ? ' …' : ''}) – z. B. eine mitgelieferte Bodenplatte – werden nicht mitbenutzt; Auswahl oben unter <a href="#repair">Prüfen &amp; Reparieren</a>.`}</div>`;
  }
  function orbHtml() {
    if (!store.model) return '';
    const pr = detectPrep();
    if (pr) {
      const g = globeFor(pr.r * 2);
      return lights.some((l) => l.prep) ? `<div class="issue ok">💡 Lampenplatz aus der 3MF wird verwendet (Kugel Ø ${fmt(pr.r * 2, 1)} mm${pr.bore ? `, Bohrung Ø ${fmt(pr.bore.d, 1)} mm` : ''}).</div>`
        : `<div class="issue ok">💡 <b>Vorbereiteter Lampenplatz in der 3MF erkannt</b>: Negativteil-Kugel Ø ${fmt(pr.r * 2, 1)} mm${pr.bore ? `, darunter Fassungsbohrung Ø ${fmt(pr.bore.d, 1)} × ${fmt(pr.bore.top - pr.bore.bottom, 0)} mm` : ''}${pr.channels ? `, ${pr.channels} ${pr.channels > 1 ? 'Kabelkanäle' : 'Kabelkanal'}${pr.exitOut ? ' (Ausgang nach außen)' : ''}` : ''}. Die Lampe sitzt außen an der Stelle der Kugel${g ? ` (passend: ${esc(g.def.name)} mit ${esc(g.bulb.name)})` : ''} – keine Elektronik-Box, nur ein flacher Deckel mit Kabelraum.
        <div class="btnrow"><button class="btn primary" id="l-prep">💡 Lampenplatz übernehmen</button></div></div>`;
    }
    if (orbFor !== getWork()) {
      if (!orbBusy) { orbBusy = true; setTimeout(async () => { await busy('Suche Kugeln an der Figur …'); detectOrb(); orbBusy = false; await busy(null); panel(); }, 50); }
      return '<p class="muted">Suche nach einer Kugel an der Figur (z. B. Kristallkugel) …</p>';
    }
    const o = orbFound;
    if (!o) return '';
    const active = lights.some((l) => l.orb);
    const g = globeFor(o.r * 2);
    return active ? `<div class="issue ok">🔮 Lampe ersetzt die Kugel (Ø ${fmt(o.r * 2, 1)} mm). Andere Lampe: unten bei der Fassung umstellen, Lage bleibt.</div>`
      : `<div class="issue ok">🔮 <b>Kugel erkannt</b>: Ø ${fmt(o.r * 2, 1)} mm, ${fmt(o.c[2] - wbox().min[2], 0)} mm über dem Boden (${fmt(o.coverage * 100)} % sichtbar). Statt der gedruckten Kugel kann eine echte Lampe sitzen${g ? ` – z. B. ${esc(g.def.name)} mit ${esc(g.bulb.name)}` : ''}. Die Figur bekommt nur Fassung, Kabelkanal und einen flachen Deckel unten, keine Elektronik-Box.
        <div class="btnrow"><button class="btn primary" id="l-orb">💡 Lampe ersetzt die Kugel</button></div></div>`;
  }

  function panel() {
    const P = q('#l-panel');
    (q('#l-3mf') as HTMLButtonElement).disabled = (q('#l-apply') as HTMLButtonElement).disabled = !result;
    if (!store.model) {
      P.innerHTML = `<h3>💡 Lampenbau</h3><div class="issue warn">⚠ ${SAFETY}</div><div class="issue warn">Zuerst unter <a href="#repair">Prüfen &amp; Reparieren</a> eine Figur laden und reparieren.</div>`;
      return;
    }
    const groups = [...new Set(LIGHTS.map((l) => l.group))];
    const v = voltOf();
    const h = heat();
    const own = MATERIALS.find((m) => m.id === store.materialId) ?? null;
    const mat: Material | null = own ?? h.rec;
    const warns = mat && (lights.length || strips.length) ? materialCheck(mat, { printer: store.printer, maxTemp: h.max, heatSource: 'Leuchtmittel' }) : [];
    const plan = v ? controlPlan(v, esp, sw, totalWatt(), ledCount(), channels()) : null;
    const sw230bad = v === 230 && !sw.v230;
    const isStrip = !!lightDef.strip && !lightDef.column;
    P.innerHTML = `<h3>💡 Lampenbau</h3>
      <div class="issue warn"><b>⚠ Sicherheitshinweis:</b> ${SAFETY}</div>
      ${msg ? `<div class="issue ${msgLevel}">${esc(msg)}</div>` : ''}
      <h4>1 · Leuchtmittel</h4>
      ${orbHtml()}
      ${siblingsHtml()}
      ${lights.length || strips.length ? '<p class="muted">Wechsel hier tauscht die ganze Beleuchtung: neu bestücken und Lampe sofort neu erzeugen.</p>' : ''}<label class="inline"><b>Art</b><select id="l-type">${groups.map((g) => `<optgroup label="${g}">${LIGHTS.filter((l) => l.group === g).map((l) => `<option value="${l.id}" ${l.id === lightDef.id ? 'selected' : ''}>${l.icon} ${l.name}</option>`).join('')}</optgroup>`).join('')}</select></label>
      ${isStrip ? '' : `<label class="inline"><b>Leuchtmittel</b><select id="l-bulb">${lightDef.bulbs.map((b) => `<option value="${b.id}" ${b.id === bulbId ? 'selected' : ''}>${b.name}</option>`).join('')}</select></label>`}
      <p class="muted">${esc(lightDef.tip)}${isStrip ? '' : ` Fassung/Modul Ø ${lightDef.sockD} × ${lightDef.sockH} mm (Richtwert).`}</p>
      ${isStrip ? `<label class="inline"><b>Streifentyp</b><select id="l-stype">${STRIP_TYPES.map((t) => `<option value="${t.id}" ${t.id === sType.id ? 'selected' : ''}>${t.name}</option>`).join('')}</select></label>
        <label class="inline"><b>Breite</b><select id="l-swd">${[...new Set([...STRIP_WIDTHS, sType.width])].sort((a, b) => a - b).map((x) => `<option value="${x}" ${x === sWidth ? 'selected' : ''}>${x} mm${x === sType.width ? ' (typisch)' : ''}</option>`).join('')}</select><span class="muted">Streifen nachmessen – gibt es mit 5, 8, 10, 12, 15 und 16 mm</span></label>
        <label class="inline"><b>Seite (Automatik)</b><select id="l-sside"><option value="belly" ${sSide === 'belly' ? 'selected' : ''}>Bauchseite (innen unten)</option><option value="back" ${sSide === 'back' ? 'selected' : ''}>Rücken (innen oben)</option></select></label>
        <label class="inline" title="Zwei L-Leisten innen an der Wand und im Einführbogen, zur LED-Seite offen"><b>Führung</b>Abstand <input id="l-gplay" type="number" step="0.1" min="2" value="${fmt(gapFor(sWidth), 1).replace(',', '.')}" style="width:56px"> Höhe <input id="l-gh" type="number" step="0.1" min="0.5" value="${gH}" style="width:52px"> Überstand <input id="l-glip" type="number" step="0.1" min="0" value="${gLip}" style="width:52px"> mm</label>
        <p class="muted">Abstand = lichte Weite zwischen den Leisten (${gGap == null ? 'automatisch Streifenbreite + 0,3 mm' : 'fest eingestellt'}${gGap != null && gGap < sWidth ? ' – ⚠ schmaler als der Streifen' : ''}). Höhe = Platz unter dem Überstand – Streifen sind 0,3–1,3 mm dick. ${gGap != null ? '<a href="#" id="l-gauto">wieder automatisch</a>' : ''}</p>
        <label class="inline"><b>Spannung</b><select id="l-svolt">${sType.volts.map((v2) => `<option value="${v2}" ${v2 === sVolt ? 'selected' : ''}>${v2} V</option>`).join('')}</select></label>
        <label class="inline"><b>Einbau</b><select id="l-sin">${STRIP_MODES.map((m) => `<option value="${m.id}" ${m.id === sMode ? 'selected' : ''}>${m.name}</option>`).join('')}</select></label>
        <table class="stats"><tr><td>Breite</td><td>${sWidth} mm (Nut ${fmt(sWidth + 0.6, 1)} mm)</td></tr><tr><td>Anschluss</td><td>${esc(sType.pins)}</td></tr>
          <tr><td>Steuerung</td><td>${sType.addr ? 'Datenleitung – ESP32 mit WLED' : `${sType.channels} PWM-Kanal${sType.channels > 1 ? 'e' : ''} (MOSFET je Kanal oder fertiger Controller)`}</td></tr>
          <tr><td>Leistung</td><td>ca. ${fmt(sType.wPerM[sVolt] ?? 0, 1)} W/m, ${sType.ledsPerM} LEDs/m</td></tr></table>
        <p class="muted">${esc(sType.tip)}${sMode === 'wall' ? ' Innen: der Weg folgt der Figur von innen (2,4 mm Wand), zwei Rippen führen den Streifen. Figur in hellem PETG/PLA (weiß/natur) drucken, dann leuchtet sie durch. Klicke außen auf die Figur, die App legt den Weg nach innen.' : sMode === 'chan' ? ' Kanal innen: Streifen an der Öffnung einschieben, Wand darüber hell und mit 100 % Füllung drucken.' : ''}</p>` : `<label class="inline"><b>Ausrichtung</b><select id="l-up"><option value="1" ${upright ? 'selected' : ''}>senkrecht (Licht nach oben)</option><option value="0" ${upright ? '' : 'selected'}>quer zur angeklickten Fläche</option></select></label>`}
      <p class="muted">Tipp: Rechtsklick auf die Figur → „Leuchtmittel hier setzen“ oder „Diese Fläche als Boden“.</p>
      ${isStrip ? '' : '<button class="btn" id="l-auto" title="Sucht im Inneren die Stelle mit dem meisten Platz">📍 Platz automatisch finden</button>'}
      <button class="btn" id="l-fill" title="Stellt Leuchtmittel, ESP32, Buchse und Touch zusammen und schlägt Positionen vor – danach alles frei änderbar">🪄 Automatisch bestücken</button>
      <button class="btn ${mode === 'light' || mode === 'strip' ? 'primary' : ''}" id="l-place">${mode === 'light' ? '👉 Jetzt auf die Figur klicken …' : mode === 'strip' ? (pendingA ? '✓ Fertig (Verlauf abschließen)' : '👉 Anfang anklicken …') : isStrip ? 'Verlauf setzen (Punkte anklicken)' : 'Setzen: auf die Figur klicken'}</button>
      ${lights.length || strips.length ? `<table class="stats">${lights.map((l) => `<tr><td><b>${l.def.icon} ${l.def.name}</b> · ${esc(l.bulb.name)}<br>
          <div class="btnrow"><select data-ldef="${l.id}" title="Leuchtmittel-Art ändern – Lage bleibt">${LIGHTS.filter((d) => !d.strip && (!d.column || l.def.column)).map((d) => `<option value="${d.id}" ${d.id === l.def.id ? 'selected' : ''}>${d.icon} ${esc(d.name)}</option>`).join('')}</select>
          ${l.def.bulbs.length > 1 ? `<select data-lbulb="${l.id}" title="Variante">${l.def.bulbs.map((b) => `<option value="${b.id}" ${b.id === l.bulb.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>` : ''}</div>
          <label class="muted">versenkt <input type="number" data-sink="${l.id}" value="${l.sink}" min="0" max="80" step="1" style="width:56px"> mm</label>
          <label class="muted"><input type="checkbox" data-cut="${l.id}" ${l.cut ? 'checked' : ''}> Platz freischneiden</label>
          ${l.def.volt !== 3 ? `<label class="muted"><input type="checkbox" data-cable="${l.id}" ${l.cable ? 'checked' : ''}> Kabelkanal Ø 9 nach unten</label>` : ''}
          ${l.bulb.halogen ? `<div class="issue error">${esc(l.bulb.note ?? '')}</div>` : l.bulb.note ? `<div class="muted">${esc(l.bulb.note)}</div>` : ''}
          ${(l.check ?? []).map((c) => `<div class="issue ${l.level === 'error' && !c.startsWith('Fassung passt') ? 'error' : 'ok'}">${esc(c)}</div>`).join('')}
          ${l.id === sel ? editBlock(l) : `<button class="linkbtn" data-sel="${l.id}">✋ Verschieben, drehen, Maße, Messen …</button>`}
        </td><td><button class="btn" data-del="${l.id}" title="Entfernen">✕</button></td></tr>`).join('')}
        ${strips.length && plateOn ? `<tr><td colspan="2">${pbtn('shaft', 'Einführung (von unten) verschieben …')}
          <label class="inline" title="Große Öffnung unten durch Sockel und Figur-Unterseite in den Hohlraum, an einer von außen verdeckten Stelle (zwischen den Beinen, unter dem Rock)"><input type="checkbox" id="l-open" ${openOn ? 'checked' : ''}> <b>Einführöffnung</b> Breite <input id="l-openw" type="number" min="0" max="60" step="2" value="${openW}" style="width:52px"> × Länge <input id="l-openl" type="number" min="0" max="80" step="2" value="${openL}" style="width:52px"> mm</label>
          <p class="muted">0 = so groß wie möglich (bis 28 × 40 mm). Nur mit Sockel und ausgehöhlter Figur; die Außenseite der Figur bleibt unberührt.</p></td></tr>` : ''}
        ${strips.map((s) => `<tr><td><b>〰️ ${s.type.name}, ${s.volt} V</b> · ${s.mode === 'wall' ? 'innen an der Wand' : s.mode === 'chan' ? 'Kanal innen' : 'Nut außen'} · ${s.wd} mm · ${fmt(stripLen(s) / 10, 1)} cm, ca. ${fmt(sWatt(s), 1)} W${s.type.addr ? `, ${Math.round((stripLen(s) * s.type.ledsPerM) / 1000)} LEDs` : ''}</td><td><button class="btn" data-sdel="${s.id}">✕</button></td></tr>`).join('')}</table>` : ''}
      <div class="btnrow"><button class="btn" id="l-check" ${lights.length ? '' : 'disabled'}>Platz, Maßstab &amp; Druckraum prüfen</button></div>
      ${scaleHint ? `<div class="issue warn">${esc(scaleHint)}</div>` : ''}

      <h4>2 · Wärme &amp; Material</h4>
      <label class="inline"><b>Belüftung</b><select id="l-vent">${VENTS.map((x, i) => `<option value="${i}" ${i === vent ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      ${h.rows.length ? `<table class="stats">${h.rows.map((r) => `<tr><td>${esc(r.name)}</td><td>Leuchtmittel ~${fmt(r.src)} °C → Kunststoff ~${fmt(r.part)} °C</td></tr>`).join('')}</table>
        <div class="issue ${warns.some((x) => x.level === 'error') ? 'error' : warns.length ? 'warn' : 'ok'}">Material: <b>${mat ? mat.name : '–'}</b>${own ? ' (deine Wahl, links unter „Mein Material“)' : ' (Empfehlung)'}${own && h.rec && h.rec.id !== own.id ? ` · Empfehlung wäre <b>${h.rec.name}</b>` : ''}${!h.rec ? ' · Kein gängiges Filament hat hier genug Reserve – Leuchtmittel mit weniger Wärme wählen oder mehr Abstand.' : ''}</div>
        ${warns.map((x) => `<div class="issue ${x.level}">⚠ ${esc(x.text)}</div>`).join('')}
        <details class="lightmat" ${lights.some((l) => l.base) ? 'open' : ''}><summary><b>Lichtdurchlässiges Filament</b> – damit die Figur selbst leuchtet</summary>
          <table class="stats">
            <tr><td><b>PETG Natur / Transluzent</b></td><td>sehr heller, warmer Schein; LED-Punkte schimmern bei dünner Wand durch → 1,6–2,4 mm Wand, Ring nicht direkt unter dünnen Stellen. Hitzefest genug für 5-V-LEDs.</td></tr>
            <tr><td><b>Weiß (PLA/PETG, „Lithophane-Weiß“)</b></td><td>gleichmäßiges, diffuses Leuchten wie ein Lithophane; braucht dünne Wände → 1,2–1,6 mm, bei 2,4 mm deutlich dunkler.</td></tr>
            <tr><td><b>PETG Klar</b></td><td>am hellsten, zeigt aber Innenleben (Führungen, Halter) → nur mit Mattierung oder innerem Diffusor.</td></tr>
            <tr><td><b>Nicht geeignet</b></td><td>dunkle und deckende Farben, Silk-PLA (glänzt, lässt kaum Licht durch), CF-gefüllte Filamente.</td></tr>
          </table>
          <p class="muted">Slicer: Figur ausgehöhlt lassen bzw. 0 % Füllung und 2–3 Wandlinien, damit die Wand dünn und gleichmäßig ist. Ein kleines Probestück (Wandstärke 1,2 / 1,6 / 2,4 mm) mit dem LED-Ring dahinter zeigt am schnellsten, welche Wand dir gefällt.</p>
        </details>
        <p class="muted">Schätzung: Oberflächentemperatur des Leuchtmittels, Zuschlag für wenig Belüftung, Abnahme mit dem Abstand. Nach dem Bau 1 Stunde laufen lassen und mit der Hand/einem Thermometer prüfen. Abstand ${lights.some((l) => l.gap != null) ? 'aus der Prüfung' : 'geschätzt – „prüfen“ misst ihn genau'}.</p>` : '<p class="muted">Erst ein Leuchtmittel setzen.</p>'}

      <h4>3 · Schalter</h4>
      <label class="inline"><b>Schalter</b><select id="l-sw">${SWITCHES.map((s) => `<option value="${s.id}" ${s.id === sw.id ? 'selected' : ''}>${s.name}${s.v230 ? '' : ' (nur Niedervolt)'}</option>`).join('')}</select></label>
      <p class="muted">${esc(sw.tip)}</p>
      ${sw.id === 'touch' ? `<label class="inline"><b>Sensor-Platine</b><input type="number" id="l-tw" value="${touchW}" min="8" max="60" step="0.5" style="width:60px"> × <input type="number" id="l-th" value="${touchH}" min="8" max="60" step="0.5" style="width:60px"><span class="muted">mm</span></label>
        <p class="muted">Klick-Halterung: Tasche von innen bis 1,2 mm unter die Oberfläche, Rahmen mit zwei Rastnasen hält die Platine (1,6 mm). Sensorfläche zur Wand. Maße deiner Platine nachmessen (TTP223-Module gibt es von ca. 15 × 11 bis 24 × 24 mm).</p>` : ''}
      ${sw230bad ? `<div class="issue error">Dieser Schalter ist nicht für 230 V zugelassen. Für Netzspannung Schnurschalter oder zugelassenen Wippschalter nehmen${esp ? ' – oder ihn als Taster am Niedervolt-Eingang eines passenden Moduls nutzen' : ''}.</div>` : ''}
      ${sw.shape !== 'none' ? `<button class="btn ${mode === 'switch' ? 'primary' : ''}" id="l-swplace">${mode === 'switch' ? '👉 Stelle anklicken …' : swAt ? 'Neu setzen (klicken)' : 'Position wählen: auf die Figur klicken'}</button>` : ''}
      ${swAt && sw.shape !== 'none' ? pbtn('sw', `${sw.id === 'touch' ? 'Touch-Sensor' : 'Schalter'} verschieben, drehen …`) : ''}

      <h4>4 · Steuerung</h4>
      <label class="inline"><b>ESP32 zwischenschalten</b><input type="checkbox" id="l-esp" ${esp ? 'checked' : ''}><span class="muted">für App, Home Assistant, WLED-Effekte, Zeitpläne</span></label>
      ${plan ? `<div class="issue ok"><b>${esc(plan.title)}</b> · Leistung ca. ${fmt(totalWatt(), 1)} W</div>
        ${diagram(plan.diagram)}
        <table class="stats">${plan.parts.map((p0) => { const p = lights.length && !strips.length && lights.every((l) => l.def.id === 'bambu-ring') && /^Batterie/.test(p0.name) ? { ...p0, name: 'Knopfzelle CR1632 (liegt dem Bambu-Ring bei)', dims: [16, 16, 3.2] as [number, number, number] } : p0; const pr = priceOf(p.name); return `<tr><td>${esc(p.name)}</td><td class="muted">${p.dims[0] ? p.dims.join(' × ') + ' mm' : p.note ?? ''}</td><td>${pr ? `${eur(pr.lo, pr.hi)}<br>${pr.links.map((l) => `<a href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`).join(' · ')}` : ''}</td></tr>`; }).join('')}</table>
        <p class="muted">Richtpreise, Stand ${PRICE_DATE}, nicht live abgefragt. Vollständige Stückliste mit Preisen und Links: „📄 Anleitung“ oben.</p>
        <ol class="muted" style="margin:4px 0 6px 18px;padding:0">${plan.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
        ${plan.cautions.map((c) => `<div class="issue warn">⚠ ${esc(c)}</div>`).join('')}
        ${(() => { const hmax = Math.max(0, ...plan.parts.filter((p) => p.dims[0]).map((p) => Math.min(...p.dims))); return hmax && plateOn && hmax + 3 > plate.cavity ? `<div class="issue warn">Hohlraum im Fuß (${plate.cavity} mm) ist für die Bauteile knapp – Hohlraum-Höhe auf mind. ${Math.ceil(hmax + 3)} mm stellen.</div>` : ''; })()}` : '<p class="muted">Erst ein Leuchtmittel setzen – die Spannung ergibt sich daraus.</p>'}

      <h4>5 · Figur &amp; Bodenplatte</h4>
      <label class="inline"><b>Figur aushöhlen</b><input type="checkbox" id="l-hollow" ${hollow ? 'checked' : ''}><span class="muted">${getWork().indices.length / 3 > HOLLOW_MAX_TRIS ? 'bei so feinen Modellen besser im Slicer: 0 % Infill, 3–4 Wände' : ''}</span> </label>
      <label class="inline" title="Weißes/transluzentes Filament leuchtet mit 1,2–1,6 mm Wand deutlich heller"><b>Wand innen</b><input type="number" id="l-hwall" value="${HOLLOW_WALL}" min="1.2" max="6" step="0.2" style="width:60px"><span class="muted">mm (hell leuchten: 1,2–1,6)</span></label>
      <label class="inline"><b>Bodenplatte</b><input type="checkbox" id="l-plate" ${plateOn ? 'checked' : ''}></label>
      ${plateOn ? `<label class="inline"><b>Boden</b><select id="l-floor"><option value="auto" ${floorMode === 'auto' ? 'selected' : ''}>automatisch</option><option value="figure" ${floorMode === 'figure' ? 'selected' : ''}>in der Figur (Standfläche)</option><option value="plinth" ${floorMode === 'plinth' ? 'selected' : ''}>Sockel unter der Figur</option></select></label>
        <p class="muted">${(() => { const r = ratioCache(); return r == null ? 'Prüfe den Platz im Fuß …' : r < 0.12 ? `Standfläche nur ${fmt(r * 100)} % der Grundfläche (z. B. liegende Figur) – automatisch kommt ein Sockel darunter, Platte und Elektronik sitzen im Sockel.` : room < FLOOR_ROOM_MIN ? `Die Figur steht auf ${fmt(r * 100)} % ihrer Grundfläche, aber auf mehreren dünnen Teilen (Beine, Hände) – der größte Innenraum im Fuß hat nur ${fmt(room, 0)} mm² (nötig ca. ${FLOOR_ROOM_MIN} mm² für Platte + ESP32). Automatisch kommt deshalb ein Sockel darunter.` : `Standfläche ${fmt(r * 100)} % der Grundfläche, Innenraum im Fuß ${fmt(room, 0)} mm² – die Platte kommt in die Figur.`; })()} Andere Seite als Boden: Rechtsklick auf die Figur.</p>
        ${plinthExpected() ? pbtn('plinth', 'Sockel verschieben, Rand ändern …') : ''}
        <label class="inline"><b>ESP32-C3-Halter</b><input type="checkbox" id="l-esph" ${espHolder ? 'checked' : ''} ${esp ? '' : 'disabled'}><span class="muted">${esp ? 'Schienen für ESP32-C3 SuperMini (22,5 × 18 mm) auf der Platte' : 'erst oben „ESP32 zwischenschalten“ wählen'}</span></label>
        ${esp && espHolder ? pbtn('esp', 'ESP32 verschieben / drehen …') : ''}
        <label class="inline"><b>Buchse</b><input type="checkbox" id="l-usb" ${usb ? 'checked' : ''}><select id="l-usbt">${USB_TYPES.map((u) => `<option value="${u.id}" ${u.id === usbType ? 'selected' : ''}>${u.name}</option>`).join('')}</select></label>
        <p class="muted">${esc(USB_TYPES.find((u) => u.id === usbType)!.tip)} Öffnung ${fmt(USB_TYPES.find((u) => u.id === usbType)!.w, 1)} × ${fmt(USB_TYPES.find((u) => u.id === usbType)!.h, 1)} mm.${v != null && v > 5 && usbType !== 'dc' ? ` ⚠ USB liefert nur 5 V – deine Lampe braucht ${v} V: Hohlstecker wählen.` : ''}</p>
        <button class="btn ${mode === 'usb' ? 'primary' : ''}" id="l-usbplace">${mode === 'usb' ? '👉 Seite anklicken (z. B. zwischen die Beine) …' : usbAt ? 'Buchse neu setzen (klicken)' : 'Stelle der Buchse wählen (klicken)'}</button>
        ${usb ? pbtn('usb', usbAt ? 'Buchse verschieben, drehen …' : 'Buchse frei platzieren (Vorschlag setzen, dann verschieben) …') : ''}` : ''}
      ${plateOn ? `<label class="inline"><b>Verbindung</b><select id="l-join">${PLATE_JOINS.map((j) => `<option value="${j.id}" ${j.id === plate.join ? 'selected' : ''}>${j.icon} ${j.name}</option>`).join('')}</select></label>
        <p class="muted">${joinText(PLATE_JOINS.find((j) => j.id === plate.join)!)} Einzeln zum Ausprobieren: <a href="#generator">Generatoren</a> → „Bodenverbindung“.</p>
        <label class="inline"><b>Hohlraum-Höhe</b><input type="number" id="l-cav" min="8" max="80" step="1" value="${plate.cavity}"><span class="muted">mm</span></label>
        <label class="inline"><b>Wand am Fuß</b><input type="number" id="l-wall" min="2.5" max="12" step="0.5" value="${plate.wall}"><span class="muted">mm</span></label>
        <label class="inline"><b>Kabelausgang</b><select id="l-exit">${['rechts', 'hinten', 'links', 'vorne'].map((x, i) => `<option value="${i}" ${i === plate.exit ? 'selected' : ''}>${x}</option>`).join('')}</select></label>` : ''}

      <h4>6 · Lampe erzeugen</h4>
      <button class="btn primary" id="l-build">Lampe erzeugen</button>
      ${result ? '<p class="muted">Fertig – oben als 3MF herunterladen (Figur und Bodenplatte als getrennte Teile). Fassungen, Leuchtmittel und Elektronik werden nicht gedruckt, sie zeigen nur die Lage.</p>' : '<p class="muted">Schneidet Fassungen, Platz für die Leuchtmittel, Kabelkanäle, LED-Nuten und Schalter aus und setzt die Bodenplatte ein.</p>'}`;

    q<HTMLSelectElement>('#l-type').onchange = (e) => { lightDef = LIGHTS.find((l) => l.id === (e.target as HTMLSelectElement).value)!; userPickedStrip = !!lightDef.strip && !lightDef.column; userPickedType = true; if (lights.length || strips.length) { swapLighting(); return; } bulbId = lightDef.bulbs[0]?.id ?? ''; mode = null; pendingA = null; panel(); };
    const bs = root.querySelector<HTMLSelectElement>('#l-bulb'); if (bs) bs.onchange = () => { bulbId = bs.value; if (lights.length || strips.length) swapLighting(); };
    q('#l-place').onclick = () => { if (mode === 'strip' && pendingA) { mode = null; pendingA = null; say('LED-Verlauf fertig.'); showModel(); panel(); return; } mode = lightDef.strip && !lightDef.column ? 'strip' : 'light'; pendingA = null; say(lightDef.strip && !lightDef.column ? 'Auf den Anfang des LED-Streifens klicken.' : 'Auf die Stelle klicken, an der die Fassung sitzen soll – das Licht zeigt von der Fläche weg.'); panel(); };
    P.querySelectorAll<HTMLSelectElement>('[data-ldef]').forEach((x) => (x.onchange = () => {
      const l = lights.find((y) => y.id === +x.dataset.ldef!)!, d = LIGHTS.find((y) => y.id === x.value)!, b = d.bulbs[0];
      const top = l.base ? l.pos[2] - l.sink : 0;
      l.def = d; l.bulb = b; l.sink = d.sockIn;
      l.dims = { ...l.dims, sockD: l.base ? Math.max(d.sockD, b.d) : d.sockD, sockH: d.sockH, bulbD: b.d, bulbL: b.l };
      if (l.base) l.pos = [l.pos[0], l.pos[1], top + l.sink]; // Unterkante bleibt
      if (l.orb) orbFit(l);
      l.check = undefined; l.meas = undefined; result = null; showModel(); panel();
      build(); // nach dem Wechsel gleich neu erzeugen
    }));
    P.querySelectorAll<HTMLSelectElement>('[data-lbulb]').forEach((x) => (x.onchange = () => {
      const l = lights.find((y) => y.id === +x.dataset.lbulb!)!, b = l.def.bulbs.find((y) => y.id === x.value)!;
      l.bulb = b; l.dims = { ...l.dims, sockD: l.base ? Math.max(l.def.sockD, b.d) : l.dims.sockD, bulbD: b.d, bulbL: b.l };
      if (l.orb) orbFit(l);
      l.check = undefined; result = null; showModel(); panel();
      build();
    }));
    P.querySelectorAll<HTMLInputElement>('[data-sink]').forEach((x) => (x.onchange = () => { const l = lights.find((y) => y.id === +x.dataset.sink!)!; l.sink = Math.max(0, +x.value); l.check = undefined; result = null; showModel(); panel(); }));
    P.querySelectorAll<HTMLInputElement>('[data-cut]').forEach((x) => (x.onchange = () => { const l = lights.find((y) => y.id === +x.dataset.cut!)!; l.cut = x.checked; l.gap = undefined; result = null; panel(); }));
    P.querySelectorAll<HTMLInputElement>('[data-cable]').forEach((x) => (x.onchange = () => { lights.find((y) => y.id === +x.dataset.cable!)!.cable = x.checked; result = null; }));
    P.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => (b.onclick = () => { lights = lights.filter((l) => l.id !== +b.dataset.del!); result = null; showModel(); panel(); }));
    P.querySelectorAll<HTMLButtonElement>('[data-sdel]').forEach((b) => (b.onclick = () => { strips = strips.filter((l) => l.id !== +b.dataset.sdel!); result = null; showModel(); panel(); }));
    const ck = root.querySelector<HTMLButtonElement>('#l-check'); if (ck) ck.onclick = () => check();
    const st = root.querySelector<HTMLSelectElement>('#l-stype'); if (st) st.onchange = () => { sType = STRIP_TYPES.find((t) => t.id === st.value)!; sWidth = sType.width; if (!sType.volts.includes(sVolt)) sVolt = sType.volts[sType.volts.length > 1 ? 1 : 0]; if (strips.length) { swapLighting(); return; } panel(); };
    for (const [id, set] of [['#l-gplay', (v: number) => (gGap = Math.max(2, v))], ['#l-gh', (v: number) => (gH = Math.max(0.5, v))], ['#l-glip', (v: number) => (gLip = Math.max(0, v))]] as [string, (v: number) => void][]) { const el = root.querySelector<HTMLInputElement>(id); if (el) el.onchange = () => { set(+el.value); result = null; panel(); }; }
    const oo = root.querySelector<HTMLInputElement>('#l-open'); if (oo) oo.onchange = () => { openOn = oo.checked; result = null; panel(); };
    for (const [id, set] of [['#l-openw', (v: number) => (openW = Math.max(0, v))], ['#l-openl', (v: number) => (openL = Math.max(0, v))]] as [string, (v: number) => void][]) { const el = root.querySelector<HTMLInputElement>(id); if (el) el.onchange = () => { set(+el.value || 0); result = null; panel(); }; }
    const ga = root.querySelector<HTMLAnchorElement>('#l-gauto'); if (ga) ga.onclick = (e) => { e.preventDefault(); gGap = null; result = null; panel(); };
    const ssd = root.querySelector<HTMLSelectElement>('#l-sside'); if (ssd) ssd.onchange = () => { sSide = ssd.value as 'belly' | 'back'; };
    const swd = root.querySelector<HTMLSelectElement>('#l-swd'); if (swd) swd.onchange = () => { sWidth = +swd.value; for (const x of strips) x.wd = sWidth; result = null; ghosts(); panel(); };
    const sv = root.querySelector<HTMLSelectElement>('#l-svolt'); if (sv) sv.onchange = () => { sVolt = +sv.value as Volt; if (strips.length) { swapLighting(); return; } panel(); };
    const si = root.querySelector<HTMLSelectElement>('#l-sin'); if (si) si.onchange = () => { sMode = si.value as StripMode; panel(); };
    const au = root.querySelector<HTMLButtonElement>('#l-auto'); if (au) au.onclick = () => autoPlace();
    const af = root.querySelector<HTMLButtonElement>('#l-fill'); if (af) af.onclick = () => autoFill();
    const ob = root.querySelector<HTMLButtonElement>('#l-orb'); if (ob) ob.onclick = () => { if (orbFound) void useOrb(orbFound); };
    const pb = root.querySelector<HTMLButtonElement>('#l-prep'); if (pb) pb.onclick = () => { const p = detectPrep(); if (p) void usePrep(p); };
    const up = root.querySelector<HTMLSelectElement>('#l-up'); if (up) up.onchange = () => (upright = up.value === '1');
    P.querySelectorAll<HTMLButtonElement>('[data-sel]').forEach((b) => (b.onclick = () => { sel = +b.dataset.sel!; selX = null; if (result) { result = null; showModel(); } else syncGizmo(); panel(); }));
    P.querySelectorAll<HTMLButtonElement>('[data-psel]').forEach((b) => (b.onclick = () => selectPart(b.dataset.psel as PartKey)));
    if (selX && P.querySelector('#p-close')) {
      const k = selX, E = (id: string) => root.querySelector<HTMLElement>(id);
      E('#p-close')!.onclick = () => { selX = null; syncGizmo(); panel(); };
      const gm = E('#p-gm'); if (gm) gm.onclick = () => { gmode = gmode === 'translate' ? 'rotate' : 'translate'; syncGizmo(); panel(); };
      E('#p-step')!.onclick = () => { step = step === 1 ? 5 : 1; panel(); };
      P.querySelectorAll<HTMLButtonElement>('[data-pmv]').forEach((b) => (b.onclick = () => { const d: V3 = [0, 0, 0]; d['xyz'.indexOf(b.dataset.pmv![0])] = (b.dataset.pmv![1] === '+' ? 1 : -1) * step; nudgePart(k, d); }));
      P.querySelectorAll<HTMLButtonElement>('[data-prot]').forEach((b) => (b.onclick = () => { const sg = b.dataset.prot![1] === '+' ? 5 : -5; nudgePart(k, [0, 0, 0], b.dataset.prot![0] === 'x' ? [sg, 0] : [0, sg]); }));
      P.querySelectorAll<HTMLButtonElement>('[data-spin]').forEach((b) => (b.onclick = () => nudgePart(k, [0, 0, 0], undefined, +b.dataset.spin!)));
      P.querySelectorAll<HTMLInputElement>('[data-ppos]').forEach((x) => (x.onchange = () => { const a = partAt(k)!; const i = +x.dataset.ppos!; const d: V3 = [0, 0, 0]; d[i] = +x.value - a.pos[i]; nudgePart(k, d); }));
      const pm = E('#p-margin') as HTMLInputElement | null; if (pm) pm.onchange = () => { plinthMargin = Math.max(0, +pm.value); result = null; ghosts(); };
      const pr = E('#p-reset'); if (pr) pr.onclick = () => { plinthOff = [0, 0]; result = null; ghosts(); syncGizmo(); panel(); };
      const pn = E('#p-norm'); if (pn) pn.onclick = () => { const a = partAt(k); if (a) { const h = Math.hypot(a.n[0], a.n[1]) || 1; setPart(k, a.pos, [a.n[0] / h, a.n[1] / h, 0]); ghosts(); syncGizmo(); panel(); } };
    }
    const cur = lights.find((l) => l.id === sel);
    if (cur) {
      const E = (id: string) => root.querySelector<HTMLElement>(id);
      E('#e-close')!.onclick = () => { sel = null; syncGizmo(); panel(); };
      E('#e-gm')!.onclick = () => { gmode = gmode === 'translate' ? 'rotate' : 'translate'; syncGizmo(); panel(); };
      E('#e-step')!.onclick = () => { step = step === 1 ? 5 : 1; panel(); };
      P.querySelectorAll<HTMLButtonElement>('[data-mv]').forEach((b) => (b.onclick = () => { const [ax, sg] = [b.dataset.mv![0], b.dataset.mv![1] === '+' ? 1 : -1]; const d: V3 = [0, 0, 0]; d['xyz'.indexOf(ax)] = sg * step; nudge(cur, d); }));
      P.querySelectorAll<HTMLButtonElement>('[data-rot]').forEach((b) => (b.onclick = () => { const [ax, sg] = [b.dataset.rot![0], b.dataset.rot![1] === '+' ? 5 : -5]; nudge(cur, [0, 0, 0], ax === 'x' ? [sg, 0] : [0, sg]); }));
      const upr = E('#e-upr'); if (upr) upr.onclick = () => { cur.n = [0, 0, 1]; nudge(cur, [0, 0, 0]); };
      P.querySelectorAll<HTMLInputElement>('[data-pos]').forEach((x) => (x.onchange = () => { const i = +x.dataset.pos!; const d: V3 = [0, 0, 0]; d[i] = +x.value - cur.pos[i]; nudge(cur, d); }));
      P.querySelectorAll<HTMLInputElement>('[data-dim]').forEach((x) => (x.onchange = () => {
        const k = x.dataset.dim!, v = Math.max(0, +x.value);
        if (k === 'total') cur.dims.bulbL = Math.max(0, v - cur.dims.sockH);
        else (cur.dims as Record<string, number>)[k] = v;
        cur.check = undefined; cur.meas = undefined; measLines = null; result = null; showModel(); panel();
      }));
      const cv = root.querySelector<HTMLSelectElement>('#e-var'); if (cv) cv.onchange = () => { cur.bulb = cur.def.bulbs.find((b) => b.id === cv.value)!; result = null; panel(); };
      E('#e-meas')!.onclick = () => measure(cur);
    }
    q<HTMLSelectElement>('#l-vent').onchange = (e) => { vent = +(e.target as HTMLSelectElement).value as 0 | 1 | 2; panel(); };
    q<HTMLSelectElement>('#l-sw').onchange = (e) => { sw = SWITCHES.find((s) => s.id === (e.target as HTMLSelectElement).value)!; if (sw.shape === 'none') swAt = null; result = null; showModel(); panel(); };
    const sp = root.querySelector<HTMLButtonElement>('#l-swplace'); if (sp) sp.onclick = () => { mode = 'switch'; say('Auf die Stelle klicken, an der der Schalter sitzen soll.'); panel(); };
    q<HTMLInputElement>('#l-esp').onchange = (e) => { esp = (e.target as HTMLInputElement).checked; panel(); };
    const hw = root.querySelector<HTMLInputElement>('#l-hwall'); if (hw) hw.onchange = () => { HOLLOW_WALL = Math.min(6, Math.max(1.2, +hw.value || 2.4)); result = null; ghosts(); panel(); };
    q<HTMLInputElement>('#l-hollow').onchange = (e) => { hollow = (e.target as HTMLInputElement).checked; result = null; };
    q<HTMLInputElement>('#l-plate').onchange = (e) => { plateOn = (e.target as HTMLInputElement).checked; result = null; panel(); };
    const jn = root.querySelector<HTMLSelectElement>('#l-join'); if (jn) jn.onchange = () => { plate.join = jn.value as PlateJoin; plate.wall = Math.max(plate.wall, PLATE_JOINS.find((j) => j.id === plate.join)!.minWall); result = null; panel(); };
    const cav = root.querySelector<HTMLInputElement>('#l-cav'); if (cav) cav.onchange = () => { plate.cavity = Math.max(8, +cav.value); result = null; panel(); };
    const wl = root.querySelector<HTMLInputElement>('#l-wall'); if (wl) wl.onchange = () => { plate.wall = Math.max(2.5, +wl.value); result = null; };
    const ex = root.querySelector<HTMLSelectElement>('#l-exit'); if (ex) ex.onchange = () => { plate.exit = +ex.value; result = null; };
    const bd = root.querySelector<HTMLButtonElement>('#l-build'); if (bd) bd.onclick = () => build();
    const fl = root.querySelector<HTMLSelectElement>('#l-floor'); if (fl) fl.onchange = () => { floorMode = fl.value as typeof floorMode; result = null; panel(); };
    const eh = root.querySelector<HTMLInputElement>('#l-esph'); if (eh) eh.onchange = () => { espHolder = eh.checked; result = null; };
    const ub = root.querySelector<HTMLInputElement>('#l-usb'); if (ub) ub.onchange = () => { usb = ub.checked; result = null; };
    const ut = root.querySelector<HTMLSelectElement>('#l-usbt'); if (ut) ut.onchange = () => { usbType = ut.value as UsbType; usb = true; result = null; panel(); };
    const upl = root.querySelector<HTMLButtonElement>('#l-usbplace'); if (upl) upl.onclick = () => { mode = 'usb'; say('Auf die Stelle klicken, auf deren Seite die Buchse sitzen soll – sie kommt in die Wand des Boden-Hohlraums.'); panel(); };
    const tw = root.querySelector<HTMLInputElement>('#l-tw'); if (tw) tw.onchange = () => { touchW = Math.max(8, +tw.value); result = null; };
    const th = root.querySelector<HTMLInputElement>('#l-th'); if (th) th.onchange = () => { touchH = Math.max(8, +th.value); result = null; };
    record();
  }

  // ---------- Verlauf (Zurück / Vor) ----------
  const hist: string[] = [];
  let hIdx = -1, restoring = false;
  /** erzeugte Varianten je Zustand, damit man beim Blättern das fertige Ergebnis vergleichen kann */
  const built = new Map<string, { result: { model: IndexedMesh; plate: IndexedMesh | null; extra?: IndexedMesh[]; parts?: { figur: IndexedMesh; sockel?: IndexedMesh; rohr?: IndexedMesh } }; zShift: number; plinthUsed: boolean; msg: string; lvl: 'ok' | 'warn' | 'error' }>();
  function snap() {
    return JSON.stringify({
      L: lights.map((l) => ({ id: l.id, d: l.def.id, b: l.bulb?.id, pos: l.pos, n: l.n, sink: l.sink, cut: l.cut, cable: l.cable, dims: l.dims })),
      S: strips.map((x) => ({ id: x.id, d: x.def.id, a: x.a, b: x.b, n: x.n, t: x.type.id, v: x.volt, m: x.mode, w: x.wd })),
      sw: sw.id, swAt, usbAt, espAt, shaftAt, openOn, openW, openL, plinthOff, plinthMargin, esp, espHolder, usb, usbType, hollow, plateOn, floorMode, plate, touchW, touchH, vent, orient,
    });
  }
  function updHist() {
    (q('#l-undo') as HTMLButtonElement).disabled = hIdx <= 0;
    (q('#l-redo') as HTMLButtonElement).disabled = hIdx >= hist.length - 1;
    q('#l-hpos').textContent = hist.length > 1 ? `${hIdx + 1} / ${hist.length}${built.has(hist[hIdx]) ? ' ✓' : ''}` : '';
    q('#l-hpos').title = built.has(hist[hIdx]) ? 'Für diesen Stand gibt es eine erzeugte Lampe' : '';
  }
  function record() {
    if (restoring || !store.model) return;
    const k = snap();
    if (hist[hIdx] !== k) { hist.splice(hIdx + 1); hist.push(k); if (hist.length > 80) hist.shift(); hIdx = hist.length - 1; }
    updHist();
  }
  function restore(i: number) {
    if (i < 0 || i >= hist.length) return;
    hIdx = i; restoring = true;
    const o = JSON.parse(hist[i]);
    lights = o.L.map((x: { id: number; d: string; b: string; pos: V3; n: V3; sink: number; cut: boolean; cable: boolean; dims: Light['dims'] }) => {
      const def = LIGHTS.find((d) => d.id === x.d)!;
      return { id: x.id, def, bulb: def.bulbs.find((b) => b.id === x.b) ?? def.bulbs[0], pos: x.pos, n: x.n, sink: x.sink, cut: x.cut, cable: x.cable, dims: { ...x.dims } };
    });
    strips = o.S.map((x: { id: number; d: string; a: V3; b: V3; n: V3; t: string; v: Volt; m: StripMode; w?: number }) => ({ id: x.id, def: LIGHTS.find((d) => d.id === x.d)!, a: x.a, b: x.b, n: x.n, type: STRIP_TYPES.find((t) => t.id === x.t)!, volt: x.v, mode: x.m, wd: x.w ?? 10 }));
    sw = SWITCHES.find((x) => x.id === o.sw) ?? sw;
    ({ swAt, usbAt, espAt, shaftAt = null, openOn = true, openW = 0, openL = 0, plinthOff, plinthMargin, esp, espHolder, usb, usbType, hollow, plateOn, floorMode, touchW, touchH, vent } = o);
    Object.assign(plate, o.plate);
    if (JSON.stringify(orient) !== JSON.stringify(o.orient)) { orient = o.orient; work = null; }
    nextId = Math.max(nextId, ...lights.map((l) => l.id + 1), ...strips.map((x) => x.id + 1));
    sel = null; selX = null; mode = null; pendingA = null; measLines = null;
    const b = built.get(hist[i]);
    if (b) { result = b.result; zShift = b.zShift; plinthUsed = b.plinthUsed; say(`Schritt ${i + 1} von ${hist.length} (erzeugt): ${b.msg}`, b.lvl); }
    else { result = null; say(`Schritt ${i + 1} von ${hist.length}. „Lampe erzeugen“ zeigt das Ergebnis – beim Blättern bleiben erzeugte Varianten gespeichert (✓).`); }
    showModel(); panel(); restoring = false; updHist();
  }
  q('#l-undo').onclick = () => restore(hIdx - 1);
  q('#l-redo').onclick = () => restore(hIdx + 1);

  // ---------- Automatisch bestücken ----------
  async function ensureFoot() {
    if (ratio != null && footPoly && ratioFor === getWork()) return;
    const w = await manifold(); const gc = gcScope(w);
    try { const M = await base(w); ratioFor = getWork(); const fl = measureFloor(M); ratio = fl.r; room = fl.rm; const f = footHull(M); footPoly = { polys: f.hull.toPolygons() as [number, number][][], z0: f.z0 }; } catch { /* egal */ }
    gc.end();
  }
  /** LED-Streifen automatisch innen im Rumpf: größten Innenraum (Rumpf) suchen, seine Längsachse über die ganze Figur abtasten
   *  und von innen senkrecht gegen die Wand gehen – nach unten (Bauch) oder nach oben (Rücken). Der Einführschacht kommt
   *  ans Ende ohne Kopf (Po/Rock). */
  async function autoStrip(type: StripType, volt: Volt, smode: StripMode, width: number, side: 'belly' | 'back') {
    const w = await manifold(); const gc = gcScope(w);
    let len = 0;
    try {
      const M = await base(w), bb = M.boundingBox(), H = bb.max[2] - bb.min[2];
      let best: { z: number; poly: [number, number][]; area: number } | null = null;
      for (let z = bb.min[2] + H * 0.15; z < bb.max[2] - H * 0.1; z += Math.max(2, H / 40)) {
        for (const c of M.slice(z).offset(-(HOLLOW_WALL + 2), 'Round', 2, 24).decompose()) {
          const a2 = c.area();
          if (!best || a2 > best.area) best = { z, area: a2, poly: (c.toPolygons() as [number, number][][]).flat() };
        }
      }
      if (best && best.poly.length > 2) {
        const P = best.poly, n = P.length, bz = best.z;
        const mx = P.reduce((s2, q) => s2 + q[0], 0) / n, my = P.reduce((s2, q) => s2 + q[1], 0) / n;
        let sxx = 0, syy = 0, sxy = 0; for (const q of P) { const x = q[0] - mx, y = q[1] - my; sxx += x * x; syy += y * y; sxy += x * y; }
        const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), e = [Math.cos(ang), Math.sin(ang)];
        const m = getWork(), sd = signedDistFn(m);
        const corners = [[bb.min[0], bb.min[1]], [bb.max[0], bb.min[1]], [bb.min[0], bb.max[1]], [bb.max[0], bb.max[1]]].map((q) => (q[0] - mx) * e[0] + (q[1] - my) * e[1]);
        const tmin = Math.min(...corners), tmax = Math.max(...corners);
        type Smp = { t: number; hit: SurfPt; ridge: number };
        const smp: (Smp | null)[] = [];
        for (let t = tmin + 3; t <= tmax - 3; t += 5) {
          const x = mx + e[0] * t, y = my + e[1] * t;
          // innerer Punkt an dieser Stelle, möglichst auf Rumpfhöhe
          let zIn: number | null = null, dz = Infinity;
          for (let z = bb.min[2] + 2; z < bb.max[2]; z += 2) if (Math.abs(z - bz) < dz && sd([x, y, z]) > HOLLOW_WALL + 1.5) { dz = Math.abs(z - bz); zIn = z; }
          if (zIn == null || dz > H * 0.35) { smp.push(null); continue; }
          const hit = rayHit(m, [x, y, zIn], [0, 0, side === 'belly' ? -1 : 1], H);
          const top = rayHit(m, [x, y, zIn], [0, 0, 1], H);
          smp.push(hit ? { t, hit, ridge: top ? top.pos[2] : zIn } : null);
        }
        // zusammenhängender Abschnitt um die Rumpfmitte (t ≈ 0)
        let i0 = -1, bt = Infinity;
        smp.forEach((q, k) => { if (q && Math.abs(q.t) < bt) { bt = Math.abs(q.t); i0 = k; } });
        const run: Smp[] = [];
        if (i0 >= 0) {
          let a = i0, b = i0;
          while (a > 0 && smp[a - 1]) a--;
          while (b < smp.length - 1 && smp[b + 1]) b++;
          for (let k = a; k <= b; k++) run.push(smp[k]!);
        }
        if (run.length >= 2) {
          // Kopf-Ende = höhere Oberkante → Streifen läuft vom Kopf-Ende zum anderen Ende (Po/Rock), dort der Schacht
          const third = Math.max(1, Math.floor(run.length / 3));
          const hiA = Math.max(...run.slice(0, third).map((r) => r.ridge)), hiB = Math.max(...run.slice(-third).map((r) => r.ridge));
          if (hiB > hiA) run.reverse();
          const step = Math.max(1, Math.ceil(run.length / 9));
          const pts = run.filter((_, k) => k % step === 0 || k === run.length - 1).map((r) => r.hit);
          const def = LIGHTS.find((l) => l.id === 'strip')!;
          for (let k = 0; k + 1 < pts.length; k++) {
            const s2: Strip = { id: nextId++, def, a: pts[k].pos, b: pts[k + 1].pos, n: pts[k].n, type, volt, mode: smode, wd: width };
            strips.push(s2); len += stripLen(s2);
          }
          const end = pts[pts.length - 1], pre = pts[Math.max(0, pts.length - 2)];
          shaftAt = { x: end.pos[0] * 0.7 + pre.pos[0] * 0.3, y: end.pos[1] * 0.7 + pre.pos[1] * 0.3 };
        }
      }
    } catch { /* kein Weg */ }
    gc.end();
    // keine Mini-Streifen: unter 3 cm lohnt sich kein Streifen
    if (len > 0 && len < 30) { strips = []; shaftAt = null; len = 0; }
    return len;
  }
  /** Leuchtmittel gewechselt, obwohl schon bestückt: neu bestücken (Live-Vorschau) und gleich neu erzeugen. */
  async function swapLighting() {
    if (!store.model) return;
    userPickedType = true;
    await autoFill();
    const fill = msg.replace(/^Automatisch bestückt: /, '').split(' · ')[0];
    await build();
    if (msgLevel !== 'error') { say(`Beleuchtung gewechselt: ${fill}. ${msg}`, msgLevel); panel(); }
  }
  async function autoFill() {
    if (!store.model) return;
    await ensureSimple();
    // Lage prüfen: Modelle liegen oft in Drucklage (kopfüber, auf dem Rücken) – vorher aufstellen
    let turned = '';
    if (!orient) {
      const si = standInfo(store.model.mesh);
      if (si.wallPicture) {
        say('Flaches Wandbild erkannt (kaum Tiefe, glatte Rückseite) – innen ist kein Platz für Licht, und eine Bodenplatte passt nicht. Besser hinterleuchten: unter „Lithophane-Maker“ → „LED-Rahmen (Leuchtbild)“ einen Rahmen mit LED-Streifen bauen, oder hier unter Leuchtmittel einen LED-Streifen „offene Nut außen“ von Hand auf die Rückseite legen. Soll das Bild stehen: Rechtsklick auf eine Kante → „Diese Fläche als Boden“.', 'warn');
        showModel(); panel(); return;
      }
      if (si.down && !si.sure && !standAsked.has(store.model.mesh)) {
        // Nur Verdacht (liegend): einmal nachfragen statt raten – beim nächsten Klick wird so bestückt, wie die Figur liegt
        standAsked.add(store.model.mesh);
        say('Die Figur liegt vermutlich in Drucklage (auf dem Rücken) – als Lampe soll sie aber stehen. Bitte die Standfläche wählen: Rechtsklick auf die Unterseite des Fußes → „⬇️ Diese Fläche als Boden“, danach noch einmal „Automatisch bestücken“. Soll sie so liegen bleiben, einfach gleich noch einmal „Automatisch bestücken“ klicken.', 'warn');
        showModel(); panel(); return;
      }
      if (si.down && si.sure) { orient = rot3(si.down, [0, 0, -1], null); work = null; ratioFor = null; turned = `Figur ${si.why} → automatisch aufgestellt (Rechtsklick → „↺ Ursprüngliche Lage“ macht das rückgängig)`; }
    }
    if (!userPickedType && !orient) {
      const p = detectPrep(); if (p) { await usePrep(p); return; }
      const o = detectOrb(); if (o) { await useOrb(o); return; }
    }
    await busy('Bestücke automatisch …');
    restoring = true;
    lights = []; strips = []; shaftAt = null; sel = null; selX = null; result = null; measLines = null; mode = null; pendingA = null;
    const done: string[] = [turned, simpleNote()].filter(Boolean), miss: string[] = [];
    if (getWork().indices.length / 3 <= HOLLOW_MAX_TRIS) hollow = true;
    else miss.push('Figur ist zu fein zum Aushöhlen im Browser – im Slicer 0 % Infill und 3–4 Wände einstellen');
    const chosen = lightDef, chosenBulb = bulbId;
    const stripType = sType.volts.includes(sVolt) ? sType : STRIP_TYPES[0];
    const at0 = (v: Volt) => (sType.volts.includes(v) ? sType : STRIP_TYPES.find((t) => t.volts.includes(v)) ?? STRIP_TYPES[0]);
    // Figurform: schlank und hoch (stehende Figur auf kleinem Fuß) → LED-Ring im Sockel leuchtet sie von unten durch
    const wb = wbox(), hh = wb.max[2] - wb.min[2], ww = Math.max(wb.max[0] - wb.min[0], wb.max[1] - wb.min[1]);
    const slim = hh >= 1.6 * ww, lying = hh < 0.8 * ww;
    let wantBase = false;
    // Ohne eigene Wahl entscheidet die Form: schlank → Ring im Sockel, liegend/breit → LED-Streifen innen, sonst Ring innen
    const stripMode = userPickedType ? !!chosen.strip && !chosen.column : lying;
    if (!userPickedType && !lying) { lightDef = LIGHTS.find((l) => l.id === 'ring')!; bulbId = lightDef.bulbs[0].id; }
    const bambu = userPickedType && chosen.id === 'bambu-ring';
    if (bambu) { /* unten im Fuß, siehe unten */ }
    else if (slim && !(userPickedType && stripMode)) { wantBase = true; }
    else if (stripMode) {
      // deine Wahl: LED-Streifen → innen verlegen, kein Ring
      // ohne eigene Wahl: 5 V (USB) – passt zu USB-C im Sockel
      const av: Volt = userPickedType ? sVolt : 5, at = at0(av);
      const len = await autoStrip(at, av, sMode, sWidth, sSide);
      if (len > 0) done.push(`${at.name}, ${av} V, ${STRIP_MODES.find((x) => x.id === sMode)!.name.split(',')[0]}, ${sSide === 'belly' ? 'an der Bauchseite' : 'am Rücken'} (${fmt(len / 10)} cm), Einführschacht von unten am Po/Rock`);
      else { wantBase = true; done.push('kein Weg für einen LED-Streifen (mind. 3 cm) – stattdessen LED-Ring im Sockel'); }
    } else if (await autoPlace()) {
      done.push(`${lightDef.name.replace(/ \(.*\)/, '')} im größten Innenraum`);
    } else {
      miss.push(`${lightDef.name.replace(/ \(.*\)/, '')} passt nicht hinein: ${msg.replace(/^Kein Platz für [^:]*: /, '').replace(/\. Figur größer.*$/, '')}`);
      // deine Wahl gilt: passt sie innen nicht, kommt sie in den Sockel (leuchtet von unten hinein) – kein Ausweichen auf Streifen
      if (userPickedType) { wantBase = true; }
      else for (const id of ['ring', 'column']) {
        if (id === lightDef.id) continue;
        lightDef = LIGHTS.find((l) => l.id === id)!; bulbId = id === 'column' ? 'c5' : lightDef.bulbs[0].id;
        if (await autoPlace()) { done.push(`stattdessen ${lightDef.name.replace(/ \(.*\)/, '')} im größten Innenraum`); break; }
      }
      lightDef = chosen; bulbId = chosenBulb;
      if (!lights.length && !wantBase) { const ft = STRIP_TYPES[0], fv: Volt = 5; const len = await autoStrip(ft, fv, 'wall', ft.width, sSide); if (len > 0) done.push(`stattdessen ${ft.name} ${fv} V innen ${sSide === 'belly' ? 'an der Bauchseite' : 'am Rücken'} (${fmt(len / 10)} cm), Einführschacht von unten`); else wantBase = true; }
    }
    if (wantBase) floorMode = 'plinth';
    if (bambu) {
      // Batterie-Ring: kein ESP, keine Buchse, keine Bodenplatte – nur Tasche unten im Fuß
      lightDef = chosen; bulbId = chosenBulb;
      const bulb = chosen.bulbs.find((b) => b.id === chosenBulb) ?? chosen.bulbs[0];
      floorMode = 'figure'; ratioFor = null; await ensureFoot();
      let [cx, cy] = midXY(); const zb = wbox().min[2];
      // Mitte der Standfläche (Schwerpunkt der Fuß-Hülle), nicht der Gesamtbox – Arme/Rosen verschieben die Box
      const fp = footPoly?.polys[0];
      if (fp && fp.length > 2) { let A = 0, X = 0, Y = 0; for (let i = 0; i < fp.length; i++) { const [x1, y1] = fp[i], [x2, y2] = fp[(i + 1) % fp.length], c = x1 * y2 - x2 * y1; A += c; X += (x1 + x2) * c; Y += (y1 + y2) * c; } if (Math.abs(A) > 1e-6) { cx = X / (3 * A); cy = Y / (3 * A); } } plateOn = false; esp = false; usb = false; usbAt = null; espAt = null; swAt = null; sw = SWITCHES.find((x) => x.shape === 'none') ?? sw;
      lights.push({ id: nextId++, def: chosen, bulb, pos: [cx, cy, zb + chosen.sockH + 0.1], n: [0, 0, 1], sink: chosen.sockIn, cut: false, cable: false, base: true, dims: { sockD: chosen.sockD, sockH: chosen.sockH, bulbD: bulb.d, bulbL: bulb.l, colD: 20, colH: 60 } });
      await busy(null); restoring = false;
      say(`Automatisch bestückt: Bambu-Ring-LED (${bulb.name}) in einer Tasche unten mittig im Fuß, leuchtet durch ein Lichtfenster nach oben in die Figur · Figur ausgehöhlt · ohne Kabel, ESP und Bodenplatte (Knopfzelle CR1632, Magnetschalter). Lichtdurchlässiges Filament empfohlen – „💡 Licht an“ zeigt die Wirkung.`, 'ok');
      showModel(); panel(); return;
    }
    // Elektronik in den Boden (Fuß oder Sockel): ESP32, Buchse, Touch an der Bodenwand
    esp = true; espHolder = true; espAt = null; plateOn = true;
    plate.cavity = Math.max(plate.cavity, Math.ceil(touchH + 6));
    ratioFor = null; await ensureFoot();
    const pl = plinthExpected();
    if (wantBase && footPoly) {
      // Ring so groß wie der Sockel-Hohlraum erlaubt
      const xs = footPoly.polys.flat().map((q) => q[0]), ys = footPoly.polys.flat().map((q) => q[1]);
      const inner = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 2 * plinthMargin - 2 * plate.wall - 8;
      const own = userPickedType && !chosen.strip && !chosen.column;
      const rdef = own ? chosen : LIGHTS.find((d) => d.id === 'ring')!;
      const bulbs = [...rdef.bulbs].sort((a, b) => b.d - a.d);
      const bulb = own ? (rdef.bulbs.find((b) => b.id === chosenBulb) ?? rdef.bulbs[0]) : bulbs.find((b) => b.d <= inner) ?? bulbs[bulbs.length - 1];
      const cx = (Math.max(...xs) + Math.min(...xs)) / 2 + plinthOff[0], cy = (Math.max(...ys) + Math.min(...ys)) / 2 + plinthOff[1];
      lights.push({ id: nextId++, def: rdef, bulb, pos: [cx, cy, floorZ() + plate.t + plate.cavity], n: [0, 0, 1], sink: rdef.sockIn, cut: false, cable: false, base: true, dims: { sockD: Math.max(rdef.sockD, bulb.d), sockH: rdef.sockH, bulbD: bulb.d, bulbL: bulb.l, colD: 20, colH: 60 } });
      done.unshift(`${slim && !own ? 'Schlanke, stehende Figur → ' : ''}${own ? rdef.name.replace(/ \(.*\)/, '') : 'LED-Ring'} ${bulb.name} im Sockel, leuchtet von unten durch ein Lichtfenster in die Figur (lichtdurchlässiges Filament empfohlen)`);
    }
    done.push(pl && wantBase ? 'Sockel unter der Figur (Platz für LED-Ring, ESP32 und Buchse)' : pl ? (ratio != null && ratio < 0.12 ? 'Sockel unter der Figur (sie liegt nur mit kleinen Flächen auf)' : `Sockel unter der Figur (im Fuß nur ${fmt(room, 0)} mm² zusammenhängender Platz, nötig ca. ${FLOOR_ROOM_MIN})`) : 'Bodenplatte im Fuß der Figur');
    const v = voltOf() ?? sVolt;
    usb = true; usbType = v <= 5 ? 'usbc' : 'dc'; usbAt = usbDefault();
    done.push(`ESP32-C3 auf der Bodenplatte${pl ? ' im Sockel' : ''}`, `${usbType === 'usbc' ? 'USB-C-Buchse' : 'Hohlstecker-Buchse'} hinten am ${pl ? 'Sockel' : 'Fuß'}`);
    sw = SWITCHES.find((x) => x.id === 'touch')!;
    swAt = floorWallPoint(exitAng() + 180, floorZ() + plate.t + plate.cavity / 2 + 1.5);
    done.push(`Touch-Sensor innen an der Vorderwand des ${pl ? 'Sockels' : 'Fußes'} (flache Wand – an gewölbten Stellen wie dem Po steht die flache Platine sonst heraus)`);
    await busy(null); restoring = false;
    say(`Automatisch bestückt: ${done.join(' · ')}.${miss.length ? ' ⚠ ' + miss.join(' ⚠ ') + '.' : ''} Alles ist ein Vorschlag – mit „✋ verschieben“ änderbar, „↶ Zurück“ holt den vorigen Stand.`, miss.length ? 'warn' : 'ok');
    showModel(); panel();
  }

  /** Knopf zum Auswählen eines Teils bzw. – wenn ausgewählt – sein Bearbeiten-Block. */
  function pbtn(k: PartKey, label: string) {
    return selX === k ? partBlock(k) : `<button class="linkbtn" data-psel="${k}">✋ ${label}</button>`;
  }
  function partBlock(k: PartKey) {
    const a = partAt(k); if (!a) return '';
    const flat = k === 'esp' || k === 'plinth' || k === 'shaft';
    const title = { shaft: 'Einführschacht für den LED-Streifen', sw: sw.id === 'touch' ? 'Touch-Sensor' : 'Schalter', usb: `Buchse ${USB_TYPES.find((u) => u.id === usbType)!.name}`, esp: 'ESP32-C3-Halter', plinth: 'Sockel' }[k];
    const hint = {
      shaft: 'Einführung von unten (Sockel, z. B. zwischen den Beinen unter dem Rock) bis innen an den Streifen. Mit Sockel und ausgehöhlter Figur wird daraus eine große Öffnung, die sich an der nächsten verdeckten Stelle ausrichtet. Bodenplatte abnehmen und den Streifen von unten einschieben. Nur in X/Y verschiebbar.',
      sw: 'Griff im Bild ziehen oder Pfeile nutzen. „Kippen“ richtet ihn zur Fläche aus.',
      usb: 'Der Punkt ist die Außenseite der Buchse: Öffnung 2 mm durch die Wand, dahinter Tasche für die Platine (14 mm tief). Mit „Z −“ tiefer, mit „waagerecht“ gerade zur Seite.',
      esp: 'Halteschienen auf der Bodenplatte. Passt er an der Stelle nicht, warnt die Lampe beim Erzeugen.',
      plinth: 'Sockel in X/Y verschieben und den Rand um die Auflagepunkte einstellen. Er muss die Auflagepunkte der Figur abdecken.',
    }[k];
    return `<div class="lampedit">
      <div class="btnrow"><b>${esc(title)}</b>
        ${flat ? '' : `<button class="btn" id="p-gm">${gmode === 'translate' ? '✥ Griff: Verschieben' : '⟳ Griff: Drehen'}</button>`}
        <button class="btn" id="p-step">Schritt ${step} mm</button>
        <button class="btn" id="p-close">Fertig</button></div>
      <div class="btnrow">${(flat ? ['x', 'y'] : ['x', 'y', 'z']).map((x) => `<button class="btn" data-pmv="${x}-">${x.toUpperCase()} −</button><button class="btn" data-pmv="${x}+">${x.toUpperCase()} +</button>`).join('')}</div>
      ${flat ? '' : `<div class="btnrow"><button class="btn" data-prot="x-">kippen ↑ −5°</button><button class="btn" data-prot="x+">kippen ↓ +5°</button><button class="btn" data-prot="y-">kippen ← −5°</button><button class="btn" data-prot="y+">kippen → +5°</button>${k === 'usb' ? '<button class="btn" id="p-norm">waagerecht</button>' : ''}</div>`}
      ${k === 'esp' ? `<div class="btnrow"><button class="btn" data-spin="-15">⟲ 15°</button><button class="btn" data-spin="15">⟳ 15°</button><button class="btn" data-spin="90">90° drehen</button><span class="muted">${fmt(espP().ang, 0)}°</span></div>` : ''}
      ${k === 'usb' ? '<div class="btnrow"><button class="btn" data-spin="90">Buchse 90° drehen (quer ↔ hochkant)</button></div>' : ''}
      ${k === 'plinth' ? `<div class="btnrow"><label class="muted">Rand <input type="number" id="p-margin" value="${plinthMargin}" min="0" max="60" step="1" style="width:60px"> mm</label><button class="btn" id="p-reset">mittig</button></div>` : ''}
      <div>${(flat ? [0, 1] : [0, 1, 2]).map((i) => `<label class="muted">${'XYZ'[i]} <input type="number" data-ppos="${i}" value="${Math.round(a.pos[i] * 10) / 10}" step="0.5" style="width:70px"></label>`).join(' ')}</div>
      <p class="muted">${hint}</p>
    </div>`;
  }

  /** Bearbeiten-Block für das ausgewählte Leuchtmittel. */
  function editBlock(l: Light) {
    const D = l.dims;
    const num = (k: string, label: string, v: number, unit = 'mm') => `<label class="muted">${label} <input type="number" data-dim="${k}" value="${Math.round(v * 10) / 10}" min="0" step="0.1" style="width:64px"> ${unit}</label>`;
    const ok = (r: NonNullable<Light['meas']>[number]) => Number.isFinite(r.free) ? (r.free >= r.need + (r.mat ? 4 : 1) ? '✓' : '✗') : '–';
    return `<div class="lampedit">
      <div class="btnrow"><b>Lage</b>
        <button class="btn" id="e-gm" title="Griff im 3D-Bild umschalten">${gmode === 'translate' ? '✥ Griff: Verschieben' : '⟳ Griff: Drehen'}</button>
        <button class="btn" id="e-step">Schritt ${step} mm</button>
        <button class="btn" id="e-close">Fertig</button></div>
      <div class="btnrow">${['x', 'y', 'z'].map((a) => `<button class="btn" data-mv="${a}-">${a.toUpperCase()} −</button><button class="btn" data-mv="${a}+">${a.toUpperCase()} +</button>`).join('')}</div>
      ${l.def.column ? '' : `<div class="btnrow"><button class="btn" data-rot="x-">kippen ↑ −5°</button><button class="btn" data-rot="x+">kippen ↓ +5°</button><button class="btn" data-rot="y-">kippen ← −5°</button><button class="btn" data-rot="y+">kippen → +5°</button><button class="btn" id="e-upr">senkrecht</button></div>`}
      <div>${['X', 'Y', 'Z'].map((a, i) => `<label class="muted">${a} <input type="number" data-pos="${i}" value="${Math.round(l.pos[i] * 10) / 10}" step="0.5" style="width:70px"></label>`).join(' ')}</div>
      <b>Maße</b>
      <div class="dimgrid">${l.def.column
        ? `<label class="muted">Streifen <select id="e-var">${l.def.bulbs.map((b) => `<option value="${b.id}" ${b.id === l.bulb.id ? 'selected' : ''}>${b.name}</option>`).join('')}</select></label> ${num('colD', 'Säule Ø', D.colD)} ${num("colH", "Höhe", D.colH)}<div class="muted" style="grid-column:1/-1">Streifen ca. ${fmt(colLen(l) / 10, 0)} cm, ${fmt(colWatt(l), 1)} W</div>`
        : `${num('sockD', 'Fassung Ø', D.sockD)} ${num('sockH', 'Fassung hoch', D.sockH)} ${num('bulbD', 'Lampe oben Ø', D.bulbD)} ${num('total', 'gesamt hoch', D.sockH + D.bulbL)}`}</div>
      <button class="btn primary" id="e-meas">📏 Platz an dieser Stelle messen</button>
      ${l.meas ? `<table class="stats"><tr><th>Höhe</th><th>Ø hier</th><th>Umfang</th><th>nötig Ø</th><th></th></tr>${l.meas.map((r) => `<tr><td>${fmt(r.h, 1)}</td><td>${Number.isFinite(r.free) ? `${fmt(r.free, 1)} ${r.mat ? '<span class="muted">voll</span>' : '<span class="muted">hohl</span>'}` : 'außerhalb'}</td><td>${Number.isFinite(r.per) ? fmt(r.per, 0) : '–'}</td><td>${fmt(r.need, 1)}</td><td>${ok(r)}</td></tr>`).join('')}</table>
        <p class="muted">Höhe ab Fassungsunterkante in mm. „Ø hier“ = doppelter kleinster Abstand von der Achse zur nächsten Wand: <i>voll</i> = Figur ist dort massiv (Außenmaß, braucht nötig Ø + 2 × 2 mm Wand), <i>hohl</i> = freier Innenraum. „Umfang“ = Länge der Kontur um die Achse, „außerhalb“ = Fassung ragt dort aus der Figur. ✗: zu eng – verschieben, Versenkung ändern oder Figur größer skalieren.</p>` : ''}
    </div>`;
  }

  /** Schaltplan als einfache Kette von Kästen. */
  function diagram(chain: string[]) {
    const bw = 118, gap = 26, hgt = 40, rows = Math.ceil(chain.length / 3);
    const W = 3 * bw + 2 * gap + 4, H = rows * (hgt + 30);
    let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px;margin:6px 0" role="img" aria-label="Schaltplan">`;
    chain.forEach((t, i) => {
      const r = Math.floor(i / 3), c = r % 2 ? 2 - (i % 3) : i % 3;
      const x = 2 + c * (bw + gap), y = 2 + r * (hgt + 30);
      const hot = /230|Steckdose|Shelly/.test(t) && voltOf() === 230;
      s += `<rect x="${x}" y="${y}" width="${bw}" height="${hgt}" rx="7" fill="${hot ? '#3a2222' : '#1f2a33'}" stroke="${hot ? '#ff5a5a' : '#2fbf71'}"/><text x="${x + bw / 2}" y="${y + hgt / 2 + 4}" fill="#e6e9ee" font-size="11" text-anchor="middle">${esc(t.length > 20 ? t.slice(0, 19) + '…' : t)}</text>`;
      if (i < chain.length - 1) {
        const nr = Math.floor((i + 1) / 3);
        if (nr === r) { const x2 = r % 2 ? x - gap : x + bw; s += `<line x1="${x2}" y1="${y + hgt / 2}" x2="${x2 + gap}" y2="${y + hgt / 2}" stroke="#8b95a3" stroke-width="2" marker-end="url(#ar)"/>`; }
        else s += `<line x1="${x + bw / 2}" y1="${y + hgt}" x2="${x + bw / 2}" y2="${y + hgt + 30}" stroke="#8b95a3" stroke-width="2"/>`;
      }
    });
    return s + `<defs><marker id="ar" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#8b95a3"/></marker></defs></svg>`;
  }

  q<HTMLButtonElement>('#l-glow').onclick = () => {
    glowOn = !glowOn; q('#l-glow').textContent = glowOn ? '🌙 Licht aus' : '💡 Licht an';
    if (glowOn && xray) { xray = false; q<HTMLInputElement>('#l-xray').checked = false; viewer.xray(false); }
    if (glowOn && !lights.length && !strips.length) say('Licht-Vorschau: erst ein Leuchtmittel setzen oder „Automatisch bestücken“.', 'warn');
    ghosts(); panel();
  };
  q<HTMLSelectElement>('#l-glowmat').onchange = (e) => { glowMat = (e.target as HTMLSelectElement).value as typeof glowMat; if (glowOn) ghosts(); };
  q<HTMLInputElement>('#l-xray').onchange = (e) => { xray = (e.target as HTMLInputElement).checked; viewer.xray(xray); };
  function guideCtx(): GuideCtx {
    const v = voltOf(), W = totalWatt();
    const plan = v ? controlPlan(v, esp, sw, W, ledCount(), channels()) : null;
    const I = v ? W / v : 0;
    const parts: GuideCtx['parts'] = [];
    for (const l of lights) { if (l.def.column) parts.push({ name: `LED-Streifen für Lichtsäule: ${l.bulb.name}`, note: `ca. ${fmt(colLen(l) / 10)} cm`, meters: colLen(l) / 1000 }); else { if (l.def.sockD > 0 && (/^(Netzspannung|Röhren)/.test(l.def.group) || /G4|GU5|GY6|G9/.test(l.def.name))) parts.push({ name: `Fassung ${l.def.name}`, note: `Ø ${l.dims.sockD} × ${l.dims.sockH} mm` }); parts.push({ name: `${l.def.name} – ${l.bulb.name}`, note: l.bulb.halogen ? '⚠ kein Halogen – LED verwenden' : `${l.bulb.watt} W` }); } }
    { const byType = new Map<string, { x: Strip; mm: number }>(); for (const x of strips) { const k = `${x.type.id}/${x.volt}`; const e = byType.get(k); if (e) e.mm += stripLen(x); else byType.set(k, { x, mm: stripLen(x) }); }
      for (const { x, mm } of byType.values()) parts.push({ name: `LED-Streifen ${x.type.name}, ${x.volt} V`, note: `${fmt(mm / 10)} cm, ${x.type.pins}`, meters: mm / 1000 }); }
    if (sw.shape !== 'none' || sw.id === 'cord') parts.push({ name: sw.name, note: sw.id === 'touch' ? `Platine ${touchW} × ${touchH} mm, Ausgang an GPIO 4` : '' });
    const onlyBambu = lights.length > 0 && lights.every((l) => l.def.id === 'bambu-ring') && !strips.length;
    if (plan) for (const p of plan.parts) parts.push(onlyBambu && /^Batterie/.test(p.name) ? { name: 'Knopfzelle CR1632 (eine liegt dem Bambu-Ring bei)', note: 'Ersatz' } : { name: p.name, note: p.note ?? '' });
    if (v && v !== 230) parts.push({ name: 'Sicherung (Feinsicherung mit Kabelhalter oder Polyfuse)', note: 'hinter der Buchse' });
    if (usb) parts.push({ name: `Einbaubuchse ${USB_TYPES.find((u) => u.id === usbType)!.name}`, note: 'mit Heißkleber fixieren' });
    if (plate.join === 'screw') parts.push({ name: 'Gewindeeinsatz M3 + Senkkopfschraube M3 × 8', qty: plate.hooks });
    if (plate.join === 'magnet') parts.push({ name: 'Magnet 6 × 2 mm', qty: plate.hooks * 2 });
    parts.push({ name: `Litze ${wireFor(I, v).text.split(',')[0]}`, note: 'Versorgung' }, { name: 'Schrumpfschlauch, Kabelbinder', note: '' });
    return {
      title: `${(store.model?.name ?? 'Lampe').replace(/\.[^.]+$/, '')} Lampe`, volt: v, watt: W,
      lights: lights.map((l) => ({ name: l.def.name, bulb: l.bulb.name, volt: lvolt(l), watt: lwatt(l) })),
      strips: [...strips.map((x) => ({ name: x.type.name, volt: x.volt, lenMm: stripLen(x), leds: x.type.addr ? Math.round((stripLen(x) * x.type.ledsPerM) / 1000) : 0, addr: x.type.addr, channels: x.type.channels, rgbw: /rgbw|sk6812/i.test(x.type.id), chip: x.type.id === 'sk6812' ? 'SK6812 RGBW' : x.type.id === 'ws2815' ? 'WS2815' : 'WS2812B' })),
        ...lights.filter((l) => l.def.column).map((l) => ({ name: `Lichtsäule ${l.bulb.name}`, volt: lvolt(l), lenMm: colLen(l), leds: lvolt(l) === 5 ? Math.round(colLen(l) * 0.06) : 0, addr: lvolt(l) === 5, channels: 1, rgbw: false, chip: 'WS2812B' })),
        ...lights.filter((l) => l.def.id === 'ring').map((l) => ({ name: l.bulb.name, volt: 5, lenMm: 0, leds: +(l.bulb.id.slice(1)), addr: true, channels: 0, rgbw: false, chip: 'WS2812B' }))],
      switchName: sw.shape === 'none' && sw.id !== 'cord' ? null : sw.name, touch: sw.id === 'touch' && !!swAt,
      esp, usb: usb ? USB_TYPES.find((u) => u.id === usbType)!.name : null, join: PLATE_JOINS.find((j) => j.id === plate.join)!.name,
      material: (MATERIALS.find((m) => m.id === store.materialId) ?? heat().rec)?.name ?? '–', plinth: plinthUsed,
      parts, steps: plan?.steps ?? [], cautions: plan?.cautions ?? [],
    };
  }
  const nameBase = () => (store.model?.name ?? 'lampe').replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_');
  q('#l-guide').onclick = () => { if (!store.model) return; download(new TextEncoder().encode(makeGuide(guideCtx())), `${nameBase()}-bauanleitung.md`, 'text/markdown'); };
  q('#l-yaml').onclick = () => { if (!store.model) return; if (!esp) { say('Für das ESP-Programm erst unter 4 · Steuerung „ESP32 zwischenschalten“ wählen.', 'warn'); panel(); return; } download(new TextEncoder().encode(makeEsphome(guideCtx())), `${nameBase()}-esphome.yaml`, 'text/yaml'); };

  q('#l-apply').onclick = () => {
    if (!result || !store.model) return;
    const mesh = mergeMeshes([result.model, ...(result.plate ? [result.plate] : []), ...(result.extra ?? [])]);
    srcMesh = mesh;
    store.setModel({ index: store.model.index, name: store.model.name, mesh, report: analyze(mesh), repaired: true });
    say('Übernommen – Stützen, Slicer usw. arbeiten jetzt mit der Lampe.');
    panel();
  };
  q('#l-3mf').onclick = () => {
    if (!result || !store.model) return;
    const name = store.model.name.replace(/\.[^.]+$/, '');
    download(to3MFMulti([{ mesh: result.model, name: `${name} Lampe` }, ...(result.plate ? [{ mesh: result.plate, name: 'Bodenplatte' }] : []), ...(result.extra ?? []).map((mesh, i) => ({ mesh, name: `Lichtsäule ${i + 1}` }))]), `${name}-lampe.3mf`);
  };

  let lastModel: IndexedMesh | null = null;
  return {
    refresh() {
      viewer.setPlate(store.printer.type === 'FDM' ? store.printer.volume : [256, 256, 256]);
      const m = store.model;
      if (m && m.mesh !== lastModel && m.mesh !== srcMesh) {
        lastModel = m.mesh; hist.length = 0; hIdx = -1; built.clear(); lights = []; strips = []; swAt = null; usbAt = null; espAt = null; selX = null; plinthOff = [0, 0]; result = null; msg = ''; scaleHint = ''; orient = null; work = null; sel = null; measLines = null; forcedFor = null; showModel(true);
        if (m.mesh.indices.length / 3 > SIMPLIFY_ABOVE) void ensureSimple().then(() => { if (store.model === m) { showModel(); panel(); } });
      }
      else if (m) showModel();
      panel();
    },
  };
}
