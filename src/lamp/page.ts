import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { LIGHTS, SWITCHES, VENTS, SAFETY, controlPlan, partTemp, type LightDef, type Bulb, type SwitchDef, type Volt } from './data';
import { frame, basePlate, PLATE_DEFAULT, PLATE_JOINS, type PlateOpts, type PlateJoin } from '../connect/connectors';
import { modelOp } from '../edit/cad';
import { manifold, toIndexed, gcScope } from '../wasm';
import { mergeMeshes } from '../io/parse';
import { Viewer } from '../viewer';
import { store } from '../state';
import { analyze } from '../mesh/analyze';
import { to3MFMulti } from '../io/export';
import { download } from '../io/project3mf';
import { MATERIALS, materialCheck, type Material } from '../filament/data';
import type { IndexedMesh } from '../mesh/types';

type V3 = [number, number, number];
type Mat4 = Parameters<Manifold['transform']>[0];
const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

interface Light { id: number; def: LightDef; bulb: Bulb; pos: V3; n: V3; sink: number; cut: boolean; cable: boolean; check?: string[]; level?: 'ok' | 'warn' | 'error'; gap?: number }
interface Strip { id: number; def: LightDef; a: V3; b: V3; n: V3 }

/** Modul „Lampenbau“: aus einer Figur eine Lampe machen. */
export function mountLamp(root: HTMLElement) {
  let lightDef = LIGHTS[0], bulbId = LIGHTS[0].bulbs[0].id;
  let lights: Light[] = [];
  let strips: Strip[] = [];
  let pendingA: { pos: V3; n: V3 } | null = null;
  let sw: SwitchDef = SWITCHES[1];
  let swAt: { pos: V3; n: V3 } | null = null;
  let mode: 'light' | 'strip' | 'switch' | null = null;
  let esp = false, vent: 0 | 1 | 2 = 1, hollow = false, plateOn = true;
  const plate: PlateOpts = { ...PLATE_DEFAULT, cavity: 25, wall: 4, join: 'snap' };
  let nextId = 1;
  let result: { model: IndexedMesh; plate: IndexedMesh | null } | null = null;
  let msg = '', msgLevel: 'ok' | 'warn' | 'error' = 'ok';
  let srcMesh: IndexedMesh | null = null;
  let scaleHint = '';

  root.innerHTML = `
    <div class="toolbar">
      <b>💡 Lampenbau</b><span class="muted" style="margin-left:10px">Leuchtmittel setzen, prüfen, Lampe erzeugen</span>
      <span class="spacer"></span>
      <button id="l-apply" class="btn" disabled>Für alle Module übernehmen</button>
      <button id="l-3mf" class="btn primary" disabled>3MF herunterladen</button>
    </div>
    <div class="work">
      <div id="l-viewer" class="viewer"><div id="l-busy" class="busy" hidden><div class="spinner"></div><span id="l-busy-msg">Berechne …</span></div>
        <div class="legend"><i style="background:#9aa3b2"></i> Fassung/Modul (nicht gedruckt) <i style="background:#ffd84d"></i> Leuchtmittel <i style="background:#ff9f43"></i> LED-Streifen <i style="background:#3d9bff"></i> Schalter</div></div>
      <div id="l-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#l-viewer'));
  const busy = async (m: string | null) => { q('#l-busy').hidden = !m; if (m) { q('#l-busy-msg').textContent = m; await new Promise((r) => setTimeout(r, 30)); } };
  const say = (t: string, l: typeof msgLevel = 'ok') => { msg = t; msgLevel = l; };

  const voltOf = (): Volt | null => {
    const v = [...lights.map((l) => l.def.volt), ...strips.map((s) => s.def.volt)];
    return v.length ? (Math.max(...v) as Volt) : null;
  };
  const stripLen = (s: Strip) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]);
  const totalWatt = () => lights.reduce((s, l) => s + l.bulb.watt, 0) + strips.reduce((s, x) => s + (x.def.strip!.wPerM * stripLen(x)) / 1000, 0);
  const ledCount = () => lights.reduce((s, l) => s + (l.def.id === 'ring' ? +(l.bulb.id.slice(1)) : 0), 0) + strips.filter((s) => s.def.id === 'strip5').reduce((s, x) => s + Math.round(stripLen(x) * 0.06), 0);

  // ---------- Geometrie ----------
  /** Fassung, Leuchtmittel und Kabelkanal im lokalen System (Fläche = z 0, Licht zeigt nach +z). */
  function lightBodies(w: ManifoldToplevel, l: Light, c = 0.4) {
    const d = l.def, z0 = -l.sink;
    const sock = d.sockD > 0 ? w.Manifold.cylinder(d.sockH + 0.6, d.sockD / 2 + c, d.sockD / 2 + c, 72).translate([0, 0, z0]) : null;
    const top = z0 + d.sockH;
    const round = /kugel|globe|g45|g95|tropfen|p45|a60|st64/i.test(l.bulb.name);
    let bulb = w.Manifold.cylinder(Math.max(0.5, l.bulb.l), l.bulb.d / 2 + c, l.bulb.d / 2 + c, 72).translate([0, 0, top]);
    if (round && l.bulb.l > l.bulb.d * 0.8) bulb = w.Manifold.cylinder(l.bulb.l - l.bulb.d / 2, l.bulb.d * 0.28 + c, l.bulb.d * 0.28 + c, 48).translate([0, 0, top]).add(w.Manifold.sphere(l.bulb.d / 2 + c, 72).translate([0, 0, top + l.bulb.l - l.bulb.d / 2]));
    return { sock, bulb, top };
  }
  const place = (m: Manifold, l: { pos: V3; n: V3 }) => m.transform(frame(l.pos, l.n) as Mat4);
  function cableLen(M: Manifold, l: Light) {
    const zmin = M.boundingBox().min[2];
    return l.n[2] > 0.7 ? Math.max(5, l.pos[2] - l.sink - zmin + 1) : 40;
  }
  function stripGroove(w: ManifoldToplevel, s: Strip, depth = 2.5) {
    const wd = s.def.strip!.width + 0.6, n = s.n;
    let x = [s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]];
    const len = Math.hypot(x[0], x[1], x[2]);
    const dn = x[0] * n[0] + x[1] * n[1] + x[2] * n[2];
    x = [x[0] - dn * n[0], x[1] - dn * n[1], x[2] - dn * n[2]];
    const xl = Math.hypot(x[0], x[1], x[2]) || 1; x = x.map((v) => v / xl);
    const y = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
    const T = [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, n[0], n[1], n[2], 0, s.a[0], s.a[1], s.a[2], 1] as Mat4;
    return w.Manifold.cube([len + wd, wd, depth + 1]).translate([-wd / 2, -wd / 2, -depth]).transform(T);
  }
  function switchBody(w: ManifoldToplevel) {
    if (!swAt || sw.shape === 'none' || sw.depth <= 0 || sw.id === 'touch') return null;
    const body = sw.shape === 'round' ? w.Manifold.cylinder(sw.depth + 1, sw.a / 2, sw.a / 2, 48) : w.Manifold.cube([sw.a, sw.b, sw.depth + 1], true).translate([0, 0, (sw.depth + 1) / 2]);
    return place(body.translate([0, 0, -sw.depth]), swAt);
  }

  async function base(w: ManifoldToplevel) {
    const m = store.model!;
    const mm = new w.Mesh({ numProp: 3, vertProperties: m.mesh.positions, triVerts: m.mesh.indices });
    mm.merge();
    const M = new w.Manifold(mm);
    if (M.status() !== 'NoError') throw new Error('Das Modell ist nicht geschlossen. Bitte zuerst unter „Prüfen & Reparieren“ reparieren.');
    return M;
  }

  // ---------- Vorschau ----------
  async function ghosts() {
    viewer.clearOverlays();
    if (!store.model) return;
    const w = await manifold();
    const gc = gcScope(w);
    try {
      const socks: IndexedMesh[] = [], bulbs: IndexedMesh[] = [], st: IndexedMesh[] = [], sws: IndexedMesh[] = [];
      for (const l of lights) { const b = lightBodies(w, l, 0); if (b.sock) socks.push(toIndexed(place(b.sock, l))); bulbs.push(toIndexed(place(b.bulb, l))); }
      for (const s of strips) st.push(toIndexed(stripGroove(w, s, 0.2).translate([s.n[0] * 1.2, s.n[1] * 1.2, s.n[2] * 1.2])));
      if (pendingA) st.push(toIndexed(w.Manifold.sphere(2, 16).translate(pendingA.pos)));
      const sb = switchBody(w) ?? (swAt && sw.id === 'touch' ? place(w.Manifold.cube([sw.a, sw.b, 2], true), swAt) : null);
      if (sb) sws.push(toIndexed(sb));
      if (socks.length) viewer.addOverlay(socks, 0x9aa3b2, 0.85);
      if (bulbs.length) viewer.addOverlay(bulbs, 0xffd84d, 0.55);
      if (st.length) viewer.addOverlay(st, 0xff9f43, 0.9);
      if (sws.length) viewer.addOverlay(sws, 0x3d9bff, 0.8);
    } catch (e) { say((e as Error).message, 'error'); }
    gc.end();
  }
  function showModel(recenter = false) {
    if (!store.model) return;
    const m = result ? (result.plate ? mergeMeshes([result.model, result.plate]) : result.model) : store.model.mesh;
    viewer.show(m, undefined, undefined, recenter);
    ghosts();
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
        const out: string[] = [];
        let level: Light['level'] = 'ok';
        const b = lightBodies(w, l, 0);
        // Platz um die Fassung: Modell in das Fassungssystem drehen und quer schneiden
        if (b.sock && l.sink > 0) {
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
          const r = l.def.sockD / 2 + 0.4 + 2;
          if (Number.isFinite(avail)) {
            if (avail < r) {
              const s = r / avail;
              need = Math.max(need, s);
              out.push(`Zu wenig Platz für die ${l.def.name}-Fassung: ${avail < l.def.sockD / 2 + 0.4 ? 'sie bricht seitlich durch die Wand' : `um sie herum bleiben nur ${fmt(avail - l.def.sockD / 2 - 0.4, 1)} mm Wand (mind. 2 mm)`}. Figur auf mindestens ${fmt(Math.ceil(s * 100))} % vergrößern oder eine kleinere Fassung nehmen.`);
              level = 'error';
            } else out.push(`Fassung passt: ${fmt(avail - l.def.sockD / 2 - 0.4, 1)} mm Wand ringsum.`);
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
    } catch (e) { say((e as Error).message, 'error'); }
    gc.end();
    await busy(null);
    panel();
  }

  // ---------- Wärme ----------
  function heat() {
    const rows: { name: string; src: number; part: number }[] = [];
    for (const l of lights) rows.push({ name: `${l.def.name} – ${l.bulb.name}`, src: l.bulb.temp, part: partTemp(l.bulb.temp, l.gap ?? (l.cut ? 0.4 : 5), vent) });
    for (const s of strips) rows.push({ name: `${s.def.name} (${fmt(stripLen(s) / 10, 0)} cm)`, src: s.def.strip!.tempFull, part: partTemp(s.def.strip!.tempFull, 0, vent) });
    const max = rows.reduce((m, r) => Math.max(m, r.part), 0);
    const fdm = MATERIALS.filter((m) => m.kind === 'FDM' && !m.abrasive);
    const order = ['pla', 'petg', 'asa', 'abs', 'pc'];
    const rec = order.map((id) => fdm.find((m) => m.id === id)!).find((m) => m && m.hdt >= max + 15) ?? null;
    return { rows, max, rec };
  }

  // ---------- Erzeugen ----------
  async function build() {
    if (!store.model) return;
    await busy('Lampe wird erzeugt …');
    const w = await manifold();
    const gc = gcScope(w);
    try {
      let M = await base(w);
      if (hollow) {
        if (store.model.mesh.indices.length / 3 > 300000) throw new Error('Aushöhlen ist für so feine Modelle im Browser zu aufwendig. Stattdessen im Slicer 0 % Infill und 3–4 Wände einstellen – wirkt genauso.');
        await busy('Höhle die Figur aus …');
        M = modelOp(w, M, { op: 'hollow', wall: 2.4, drain: 0 });
      }
      const cuts: Manifold[] = [];
      for (const l of lights) {
        const b = lightBodies(w, l);
        if (b.sock) cuts.push(place(b.sock, l));
        if (l.cut) cuts.push(place(b.bulb, l));
        if (l.cable && l.def.volt !== 3) {
          const L = cableLen(M, l);
          cuts.push(place(w.Manifold.cylinder(L + 0.6, 4.5, 4.5, 32).translate([0, 0, -l.sink - L]), l));
        }
      }
      for (const s of strips) cuts.push(stripGroove(w, s));
      const sb = switchBody(w); if (sb) cuts.push(sb);
      if (cuts.length) M = M.subtract(w.Manifold.union(cuts));
      let plateM: Manifold | null = null, pw = '';
      if (plateOn) {
        await busy('Bodenplatte …');
        const r = basePlate(w, M, plate);
        M = r.model; plateM = r.plate; pw = r.warn ?? '';
      }
      if (M.status() !== 'NoError' || M.isEmpty()) throw new Error('Ergebnis ist ungültig.');
      result = { model: toIndexed(M), plate: plateM ? toIndexed(plateM) : null };
      say(`Lampe erzeugt: ${lights.length} Leuchtmittel, ${strips.length} LED-Streifen${sb ? ', Schalter-Ausschnitt' : ''}${plateOn ? `, Bodenplatte (${PLATE_JOINS.find((j) => j.id === plate.join)!.name})` : ''}.${pw ? ' ' + pw : ''}`, pw ? 'warn' : 'ok');
    } catch (e) { say((e as Error).message, 'error'); }
    gc.end();
    await busy(null);
    showModel();
    panel();
  }

  // ---------- Klicks ----------
  viewer.onPick((pos, n) => {
    if (!store.model || !mode) return;
    if (mode === 'light') {
      const bulb = lightDef.bulbs.find((b) => b.id === bulbId) ?? lightDef.bulbs[0];
      lights.push({ id: nextId++, def: lightDef, bulb, pos, n, sink: lightDef.sockIn, cut: true, cable: true });
      say(`${lightDef.name} gesetzt. Noch eins? Weiter klicken – oder unten prüfen.`);
    } else if (mode === 'strip') {
      if (!pendingA) { pendingA = { pos, n }; say('Anfang gesetzt – jetzt auf das Ende des LED-Streifens klicken.'); }
      else {
        const nn: V3 = [pendingA.n[0] + n[0], pendingA.n[1] + n[1], pendingA.n[2] + n[2]]; const l = Math.hypot(...nn) || 1;
        strips.push({ id: nextId++, def: lightDef, a: pendingA.pos, b: pos, n: nn.map((v) => v / l) as V3 }); pendingA = null; mode = null;
        say('LED-Streifen gesetzt (Nut 2,5 mm tief).');
      }
    } else if (mode === 'switch') { swAt = { pos, n }; mode = null; say(`${sw.name} gesetzt.`); }
    result = null;
    showModel(); panel();
  });

  // ---------- Panel ----------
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
    const plan = v ? controlPlan(v, esp, sw, totalWatt(), ledCount()) : null;
    const sw230bad = v === 230 && !sw.v230;
    const isStrip = !!lightDef.strip;
    P.innerHTML = `<h3>💡 Lampenbau</h3>
      <div class="issue warn"><b>⚠ Sicherheitshinweis:</b> ${SAFETY}</div>
      ${msg ? `<div class="issue ${msgLevel}">${esc(msg)}</div>` : ''}
      <h4>1 · Leuchtmittel</h4>
      <label class="inline"><b>Art</b><select id="l-type">${groups.map((g) => `<optgroup label="${g}">${LIGHTS.filter((l) => l.group === g).map((l) => `<option value="${l.id}" ${l.id === lightDef.id ? 'selected' : ''}>${l.icon} ${l.name}</option>`).join('')}</optgroup>`).join('')}</select></label>
      ${isStrip ? '' : `<label class="inline"><b>Leuchtmittel</b><select id="l-bulb">${lightDef.bulbs.map((b) => `<option value="${b.id}" ${b.id === bulbId ? 'selected' : ''}>${b.name}</option>`).join('')}</select></label>`}
      <p class="muted">${esc(lightDef.tip)}${isStrip ? ` Breite ${lightDef.strip!.width} mm, ${fmt(lightDef.strip!.wPerM, 1)} W/m.` : ` Fassung/Modul Ø ${lightDef.sockD} × ${lightDef.sockH} mm (Richtwert).`}</p>
      <button class="btn ${mode === 'light' || mode === 'strip' ? 'primary' : ''}" id="l-place">${mode === 'light' ? '👉 Jetzt auf die Figur klicken …' : mode === 'strip' ? (pendingA ? '👉 Ende anklicken …' : '👉 Anfang anklicken …') : isStrip ? 'LED-Streifen setzen (2 Klicks)' : 'Setzen: auf die Figur klicken'}</button>
      ${lights.length || strips.length ? `<table class="stats">${lights.map((l) => `<tr><td><b>${l.def.icon} ${l.def.name}</b> · ${esc(l.bulb.name)}<br>
          <label class="muted">versenkt <input type="number" data-sink="${l.id}" value="${l.sink}" min="0" max="80" step="1" style="width:56px"> mm</label>
          <label class="muted"><input type="checkbox" data-cut="${l.id}" ${l.cut ? 'checked' : ''}> Platz freischneiden</label>
          ${l.def.volt !== 3 ? `<label class="muted"><input type="checkbox" data-cable="${l.id}" ${l.cable ? 'checked' : ''}> Kabelkanal Ø 9 nach unten</label>` : ''}
          ${l.bulb.halogen ? `<div class="issue error">${esc(l.bulb.note ?? '')}</div>` : l.bulb.note ? `<div class="muted">${esc(l.bulb.note)}</div>` : ''}
          ${(l.check ?? []).map((c) => `<div class="issue ${l.level === 'error' && !c.startsWith('Fassung passt') ? 'error' : 'ok'}">${esc(c)}</div>`).join('')}
        </td><td><button class="btn" data-del="${l.id}" title="Entfernen">✕</button></td></tr>`).join('')}
        ${strips.map((s) => `<tr><td><b>〰️ ${s.def.name}</b> · ${fmt(stripLen(s) / 10, 1)} cm, ca. ${fmt((s.def.strip!.wPerM * stripLen(s)) / 1000, 1)} W</td><td><button class="btn" data-sdel="${s.id}">✕</button></td></tr>`).join('')}</table>` : ''}
      <div class="btnrow"><button class="btn" id="l-check" ${lights.length ? '' : 'disabled'}>Platz, Maßstab &amp; Druckraum prüfen</button></div>
      ${scaleHint ? `<div class="issue warn">${esc(scaleHint)}</div>` : ''}

      <h4>2 · Wärme &amp; Material</h4>
      <label class="inline"><b>Belüftung</b><select id="l-vent">${VENTS.map((x, i) => `<option value="${i}" ${i === vent ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
      ${h.rows.length ? `<table class="stats">${h.rows.map((r) => `<tr><td>${esc(r.name)}</td><td>Leuchtmittel ~${fmt(r.src)} °C → Kunststoff ~${fmt(r.part)} °C</td></tr>`).join('')}</table>
        <div class="issue ${warns.some((x) => x.level === 'error') ? 'error' : warns.length ? 'warn' : 'ok'}">Material: <b>${mat ? mat.name : '–'}</b>${own ? ' (deine Wahl, links unter „Mein Material“)' : ' (Empfehlung)'}${own && h.rec && h.rec.id !== own.id ? ` · Empfehlung wäre <b>${h.rec.name}</b>` : ''}${!h.rec ? ' · Kein gängiges Filament hat hier genug Reserve – Leuchtmittel mit weniger Wärme wählen oder mehr Abstand.' : ''}</div>
        ${warns.map((x) => `<div class="issue ${x.level}">⚠ ${esc(x.text)}</div>`).join('')}
        <p class="muted">Schätzung: Oberflächentemperatur des Leuchtmittels, Zuschlag für wenig Belüftung, Abnahme mit dem Abstand. Nach dem Bau 1 Stunde laufen lassen und mit der Hand/einem Thermometer prüfen. Abstand ${lights.some((l) => l.gap != null) ? 'aus der Prüfung' : 'geschätzt – „prüfen“ misst ihn genau'}.</p>` : '<p class="muted">Erst ein Leuchtmittel setzen.</p>'}

      <h4>3 · Schalter</h4>
      <label class="inline"><b>Schalter</b><select id="l-sw">${SWITCHES.map((s) => `<option value="${s.id}" ${s.id === sw.id ? 'selected' : ''}>${s.name}${s.v230 ? '' : ' (nur Niedervolt)'}</option>`).join('')}</select></label>
      <p class="muted">${esc(sw.tip)}</p>
      ${sw230bad ? `<div class="issue error">Dieser Schalter ist nicht für 230 V zugelassen. Für Netzspannung Schnurschalter oder zugelassenen Wippschalter nehmen${esp ? ' – oder ihn als Taster am Niedervolt-Eingang eines passenden Moduls nutzen' : ''}.</div>` : ''}
      ${sw.shape !== 'none' ? `<button class="btn ${mode === 'switch' ? 'primary' : ''}" id="l-swplace">${mode === 'switch' ? '👉 Stelle anklicken …' : swAt ? 'Position ändern (klicken)' : 'Position wählen: auf die Figur klicken'}</button>` : ''}

      <h4>4 · Steuerung</h4>
      <label class="inline"><b>ESP32 zwischenschalten</b><input type="checkbox" id="l-esp" ${esp ? 'checked' : ''}><span class="muted">für App, Home Assistant, WLED-Effekte, Zeitpläne</span></label>
      ${plan ? `<div class="issue ok"><b>${esc(plan.title)}</b> · Leistung ca. ${fmt(totalWatt(), 1)} W</div>
        ${diagram(plan.diagram)}
        <table class="stats">${plan.parts.map((p) => `<tr><td>${esc(p.name)}</td><td class="muted">${p.dims[0] ? p.dims.join(' × ') + ' mm' : p.note ?? ''}</td></tr>`).join('')}</table>
        <ol class="muted" style="margin:4px 0 6px 18px;padding:0">${plan.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
        ${plan.cautions.map((c) => `<div class="issue warn">⚠ ${esc(c)}</div>`).join('')}
        ${(() => { const hmax = Math.max(0, ...plan.parts.filter((p) => p.dims[0]).map((p) => Math.min(...p.dims))); return hmax && plateOn && hmax + 3 > plate.cavity ? `<div class="issue warn">Hohlraum im Fuß (${plate.cavity} mm) ist für die Bauteile knapp – Hohlraum-Höhe auf mind. ${Math.ceil(hmax + 3)} mm stellen.</div>` : ''; })()}` : '<p class="muted">Erst ein Leuchtmittel setzen – die Spannung ergibt sich daraus.</p>'}

      <h4>5 · Figur &amp; Bodenplatte</h4>
      <label class="inline"><b>Figur aushöhlen</b><input type="checkbox" id="l-hollow" ${hollow ? 'checked' : ''}><span class="muted">${store.model.mesh.indices.length / 3 > 300000 ? 'bei so feinen Modellen besser im Slicer: 0 % Infill, 3–4 Wände' : '2,4 mm Wand'}</span></label>
      <label class="inline"><b>Bodenplatte</b><input type="checkbox" id="l-plate" ${plateOn ? 'checked' : ''}></label>
      ${plateOn ? `<label class="inline"><b>Verbindung</b><select id="l-join">${PLATE_JOINS.map((j) => `<option value="${j.id}" ${j.id === plate.join ? 'selected' : ''}>${j.name}</option>`).join('')}</select></label>
        <p class="muted">${PLATE_JOINS.find((j) => j.id === plate.join)!.tip}</p>
        <label class="inline"><b>Hohlraum-Höhe</b><input type="number" id="l-cav" min="8" max="80" step="1" value="${plate.cavity}"><span class="muted">mm</span></label>
        <label class="inline"><b>Wand am Fuß</b><input type="number" id="l-wall" min="2.5" max="12" step="0.5" value="${plate.wall}"><span class="muted">mm</span></label>
        <label class="inline"><b>Kabelausgang</b><select id="l-exit">${['rechts', 'hinten', 'links', 'vorne'].map((x, i) => `<option value="${i}" ${i === plate.exit ? 'selected' : ''}>${x}</option>`).join('')}</select></label>` : ''}

      <h4>6 · Lampe erzeugen</h4>
      <button class="btn primary" id="l-build" ${lights.length || strips.length ? '' : 'disabled'}>Lampe erzeugen</button>
      ${result ? '<p class="muted">Fertig – oben als 3MF herunterladen (Figur und Bodenplatte als getrennte Teile). Fassungen, Leuchtmittel und Elektronik werden nicht gedruckt, sie zeigen nur die Lage.</p>' : '<p class="muted">Schneidet Fassungen, Platz für die Leuchtmittel, Kabelkanäle, LED-Nuten und Schalter aus und setzt die Bodenplatte ein.</p>'}`;

    q<HTMLSelectElement>('#l-type').onchange = (e) => { lightDef = LIGHTS.find((l) => l.id === (e.target as HTMLSelectElement).value)!; bulbId = lightDef.bulbs[0]?.id ?? ''; mode = null; pendingA = null; panel(); };
    const bs = root.querySelector<HTMLSelectElement>('#l-bulb'); if (bs) bs.onchange = () => (bulbId = bs.value);
    q('#l-place').onclick = () => { mode = lightDef.strip ? 'strip' : 'light'; pendingA = null; say(lightDef.strip ? 'Auf den Anfang des LED-Streifens klicken.' : 'Auf die Stelle klicken, an der die Fassung sitzen soll – das Licht zeigt von der Fläche weg.'); panel(); };
    P.querySelectorAll<HTMLInputElement>('[data-sink]').forEach((x) => (x.onchange = () => { const l = lights.find((y) => y.id === +x.dataset.sink!)!; l.sink = Math.max(0, +x.value); l.check = undefined; result = null; showModel(); panel(); }));
    P.querySelectorAll<HTMLInputElement>('[data-cut]').forEach((x) => (x.onchange = () => { const l = lights.find((y) => y.id === +x.dataset.cut!)!; l.cut = x.checked; l.gap = undefined; result = null; panel(); }));
    P.querySelectorAll<HTMLInputElement>('[data-cable]').forEach((x) => (x.onchange = () => { lights.find((y) => y.id === +x.dataset.cable!)!.cable = x.checked; result = null; }));
    P.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => (b.onclick = () => { lights = lights.filter((l) => l.id !== +b.dataset.del!); result = null; showModel(); panel(); }));
    P.querySelectorAll<HTMLButtonElement>('[data-sdel]').forEach((b) => (b.onclick = () => { strips = strips.filter((l) => l.id !== +b.dataset.sdel!); result = null; showModel(); panel(); }));
    const ck = root.querySelector<HTMLButtonElement>('#l-check'); if (ck) ck.onclick = () => check();
    q<HTMLSelectElement>('#l-vent').onchange = (e) => { vent = +(e.target as HTMLSelectElement).value as 0 | 1 | 2; panel(); };
    q<HTMLSelectElement>('#l-sw').onchange = (e) => { sw = SWITCHES.find((s) => s.id === (e.target as HTMLSelectElement).value)!; if (sw.shape === 'none') swAt = null; result = null; showModel(); panel(); };
    const sp = root.querySelector<HTMLButtonElement>('#l-swplace'); if (sp) sp.onclick = () => { mode = 'switch'; say('Auf die Stelle klicken, an der der Schalter sitzen soll.'); panel(); };
    q<HTMLInputElement>('#l-esp').onchange = (e) => { esp = (e.target as HTMLInputElement).checked; panel(); };
    q<HTMLInputElement>('#l-hollow').onchange = (e) => { hollow = (e.target as HTMLInputElement).checked; result = null; };
    q<HTMLInputElement>('#l-plate').onchange = (e) => { plateOn = (e.target as HTMLInputElement).checked; result = null; panel(); };
    const jn = root.querySelector<HTMLSelectElement>('#l-join'); if (jn) jn.onchange = () => { plate.join = jn.value as PlateJoin; if (plate.join === 'screw' || plate.join === 'magnet') plate.wall = Math.max(plate.wall, 8); result = null; panel(); };
    const cav = root.querySelector<HTMLInputElement>('#l-cav'); if (cav) cav.onchange = () => { plate.cavity = Math.max(8, +cav.value); result = null; panel(); };
    const wl = root.querySelector<HTMLInputElement>('#l-wall'); if (wl) wl.onchange = () => { plate.wall = Math.max(2.5, +wl.value); result = null; };
    const ex = root.querySelector<HTMLSelectElement>('#l-exit'); if (ex) ex.onchange = () => { plate.exit = +ex.value; result = null; };
    const bd = root.querySelector<HTMLButtonElement>('#l-build'); if (bd) bd.onclick = () => build();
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

  q('#l-apply').onclick = () => {
    if (!result || !store.model) return;
    const mesh = result.plate ? mergeMeshes([result.model, result.plate]) : result.model;
    srcMesh = mesh;
    store.setModel({ index: store.model.index, name: store.model.name, mesh, report: analyze(mesh), repaired: true });
    say('Übernommen – Stützen, Slicer usw. arbeiten jetzt mit der Lampe.');
    panel();
  };
  q('#l-3mf').onclick = () => {
    if (!result || !store.model) return;
    const name = store.model.name.replace(/\.[^.]+$/, '');
    download(to3MFMulti([{ mesh: result.model, name: `${name} Lampe` }, ...(result.plate ? [{ mesh: result.plate, name: 'Bodenplatte' }] : [])]), `${name}-lampe.3mf`);
  };

  let lastModel: IndexedMesh | null = null;
  return {
    refresh() {
      viewer.setPlate(store.printer.type === 'FDM' ? store.printer.volume : [256, 256, 256]);
      const m = store.model;
      if (m && m.mesh !== lastModel && m.mesh !== srcMesh) { lastModel = m.mesh; lights = []; strips = []; swAt = null; result = null; msg = ''; scaleHint = ''; showModel(true); }
      else if (m) showModel();
      panel();
    },
  };
}
