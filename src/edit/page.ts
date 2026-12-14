import { Viewer } from '../viewer';
import { store } from '../state';
import { manifold, toIndexed, gcScope } from '../wasm';
import { analyze } from '../mesh/analyze';
import { weld } from '../mesh/weld';
import { toBinarySTL, to3MF, to3MFMulti } from '../io/export';
import { download } from '../io/project3mf';
import { mergeMeshes } from '../io/parse';
import type { IndexedMesh } from '../mesh/types';
import { triNeighbors, triNormals, grow, growRing, deleteTris, keepTris, fillSmart, openEdges } from './ops';

const fmt = (n: number, d = 1) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type SelMode = 'angle' | 'smooth' | 'brush' | 'single';
const AXES: [string, [number, number, number]][] = [['X (links/rechts)', [1, 0, 0]], ['Y (vorne/hinten)', [0, 1, 0]], ['Z (waagerecht)', [0, 0, 1]]];

/** Modul „Bearbeiten“: Flächen auswählen, löschen, Löcher schließen, an einer Ebene teilen. */
export function mountEdit(root: HTMLElement) {
  let mesh: IndexedMesh | null = null;
  let source: IndexedMesh | null = null;
  let name = 'modell';
  let nb: Int32Array | null = null, nrm: Float32Array | null = null;
  let sel = new Uint8Array(0);
  const history: IndexedMesh[] = [];
  let tool: 'select' | 'split' = 'select';
  let mode: SelMode = 'angle', deg = 12, radius = 5, op: 'add' | 'sub' | 'new' = 'add';
  const cut = { axis: 2 as number, pos: 0, keep: 'both' as 'both' | 'upper' | 'lower', flat: true, custom: null as null | { n: [number, number, number]; p: [number, number, number] } };
  let parts: IndexedMesh[] = [];
  let msg = '', msgLevel: 'ok' | 'warn' | 'error' = 'ok';
  let busyOn = false;

  root.innerHTML = `
    <div class="toolbar">
      <div class="seg tabs" style="margin-top:0"><button data-tool="select">Flächen auswählen</button><button data-tool="split">Teilen an Ebene</button></div>
      <span class="spacer"></span>
      <button id="e-undo" class="btn" disabled>↶ Rückgängig</button>
      <button id="e-apply" class="btn" disabled>Für alle Module übernehmen</button>
      <button id="e-stl" class="btn" disabled>STL</button><button id="e-3mf" class="btn primary" disabled>3MF herunterladen</button>
    </div>
    <div class="work">
      <div id="e-viewer" class="viewer"><div id="e-busy" class="busy" hidden><div class="spinner"></div><span id="e-busy-msg">Berechne …</span></div></div>
      <div id="e-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#e-viewer'));
  const busy = async (m: string | null) => { busyOn = !!m; q('#e-busy').hidden = !m; if (m) { q('#e-busy-msg').textContent = m; await new Promise((r) => setTimeout(r, 30)); } };
  const say = (t: string, l: typeof msgLevel = 'ok') => { msg = t; msgLevel = l; };
  const nTri = () => (mesh ? mesh.indices.length / 3 : 0);
  const selCount = () => { let n = 0; for (let i = 0; i < sel.length; i++) n += sel[i]; return n; };

  function bbox(m: IndexedMesh) {
    const p = m.positions, mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { if (p[i + k] < mn[k]) mn[k] = p[i + k]; if (p[i + k] > mx[k]) mx[k] = p[i + k]; }
    return { mn, mx };
  }

  function setMesh(m: IndexedMesh, pushHistory: boolean, recenter = false) {
    if (pushHistory && mesh) { history.push(mesh); if (history.length > 5) history.shift(); }
    mesh = m; nb = null; nrm = null; sel = new Uint8Array(nTri()); parts = [];
    viewer.show(mesh, undefined, undefined, recenter);
    if (tool === 'split') showPlane();
    panel();
  }

  function ensureTopo() {
    if (!mesh) return;
    if (!nb) nb = triNeighbors(mesh.indices);
    if (!nrm) nrm = triNormals(mesh);
  }

  // ---------- Ebene ----------
  function plane(): { n: [number, number, number]; d: number } {
    if (cut.custom) { const n = cut.custom.n, p = cut.custom.p; return { n, d: n[0] * p[0] + n[1] * p[1] + n[2] * p[2] }; }
    return { n: AXES[cut.axis][1], d: cut.pos };
  }
  function showPlane() {
    viewer.clearOverlays();
    if (!mesh || tool !== 'split') return;
    const { mn, mx } = bbox(mesh);
    const size = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) * 0.75 + 10;
    const { n, d } = plane();
    const c = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
    const off = d - (n[0] * c[0] + n[1] * c[1] + n[2] * c[2]);
    const o = [c[0] + n[0] * off, c[1] + n[1] * off, c[2] + n[2] * off];
    let u = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [-n[1], n[0], 0];
    const ul = Math.hypot(u[0], u[1], u[2]); u = u.map((x) => x / ul);
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const P = (a: number, b: number) => [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b];
    const pos = new Float32Array([...P(-size, -size), ...P(size, -size), ...P(size, size), ...P(-size, size)]);
    viewer.addOverlay([{ positions: pos, indices: new Uint32Array([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) }], 0xff4d4d, 0.3);
  }

  async function doSplit() {
    if (!mesh) return;
    await busy('Teile …');
    const w = await manifold();
    const gc = gcScope(w);
    try {
      const mm = new w.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices });
      mm.merge();
      const M = gc.add(new w.Manifold(mm));
      if (M.status() !== 'NoError') throw new Error('Das Modell ist nicht geschlossen. Erst „Löcher schließen“ oder unter Prüfen & Reparieren reparieren.');
      const { n, d } = plane();
      const [up, lo] = M.splitByPlane(n, d);
      const keep = cut.keep === 'upper' ? [up] : cut.keep === 'lower' ? [lo] : [lo, up];
      const live = keep.filter((x) => !x.isEmpty());
      if (!live.length) throw new Error('Die Ebene liegt außerhalb des Modells.');
      // Schnittfläche aufs Bett: Teil so drehen, dass die Schnittnormale nach unten zeigt
      const out = live.map((x) => {
        if (!cut.flat) return x;
        const down: [number, number, number] = x === up ? [-n[0], -n[1], -n[2]] : n;
        const r = rotTo(down, [0, 0, -1]);
        let y = x.transform(r);
        const b = y.boundingBox();
        y = y.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]);
        return y;
      });
      // nebeneinander legen
      let x0 = 0;
      const placed = out.map((m) => { const b = m.boundingBox(); const r = m.translate([x0 - b.min[0], 0, 0]); x0 += b.max[0] - b.min[0] + 10; return r; });
      parts = placed.map((m) => toIndexed(m));
      const merged = mergeMeshes(parts);
      const keepParts = parts;
      setMesh(merged, true, true);
      parts = keepParts;
      say(`Geteilt: ${parts.length} Teil${parts.length > 1 ? 'e' : ''}${cut.flat ? ', Schnittflächen liegen auf dem Bett' : ''}. Passstifte zum Ausrichten gibt es unter „Verbindungen einsetzen → Teilen mit Passstiften“.`);
    } catch (e) { say((e as Error).message, 'error'); }
    gc.end();
    await busy(null);
    panel();
  }

  // ---------- Auswahl ----------
  viewer.onPickTri(async (t, pos, _n, ev) => {
    if (!mesh || busyOn) return;
    if (tool === 'split') {
      ensureTopo();
      cut.custom = { n: [nrm![t * 3], nrm![t * 3 + 1], nrm![t * 3 + 2]], p: pos };
      showPlane(); panel();
      return;
    }
    ensureTopo();
    const tris = mode === 'single' ? [t] : grow(mesh, nb!, nrm!, t, mode === 'brush' ? 'brush' : mode, deg, radius, pos);
    const o = ev.altKey || ev.ctrlKey ? 'sub' : ev.shiftKey ? 'add' : op;
    if (o === 'new') sel.fill(0);
    for (const x of tris) sel[x] = o === 'sub' ? 0 : 1;
    viewer.paint(sel);
    panel();
  });

  const act = async (label: string, f: () => IndexedMesh | null) => {
    if (!mesh) return;
    await busy(label);
    try { const r = f(); if (r) setMesh(r, true); } catch (e) { say((e as Error).message, 'error'); }
    await busy(null);
    panel();
  };

  function panel() {
    root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
    q<HTMLButtonElement>('#e-undo').disabled = !history.length;
    q<HTMLButtonElement>('#e-apply').disabled = q<HTMLButtonElement>('#e-stl').disabled = q<HTMLButtonElement>('#e-3mf').disabled = !mesh || mesh === source;
    const P = q('#e-panel');
    if (!mesh) {
      P.innerHTML = `<h3>✏️ Bearbeiten</h3><div class="issue warn">Zuerst unter <a href="#repair">Prüfen &amp; Reparieren</a> ein Modell laden.</div>
        <p class="muted">Hier wählst du Flächen per Klick aus, löschst sie, schließt Löcher und teilst Modelle an einer beliebigen Ebene. Weitere Etappen: CAD-Grundkörper, Text-Befehle, Flächen ersetzen.</p>`;
      return;
    }
    const n = selCount();
    const info = `<p class="muted">${esc(name)} · ${fmt(nTri(), 0)} Dreiecke${history.length ? ` · ${history.length} Schritt${history.length > 1 ? 'e' : ''} rückgängig möglich` : ''}</p>${msg ? `<div class="issue ${msgLevel}">${esc(msg)}</div>` : ''}`;
    if (tool === 'split') {
      const { mn, mx } = bbox(mesh);
      const ax = cut.axis;
      P.innerHTML = `<h3>✂️ Teilen an Ebene</h3>${info}
        <label class="inline"><b>Ebene quer zu</b><select id="s-axis">${AXES.map((a, i) => `<option value="${i}" ${!cut.custom && i === ax ? 'selected' : ''}>${a[0]}</option>`).join('')}<option value="-1" ${cut.custom ? 'selected' : ''}>angeklickte Fläche</option></select></label>
        ${cut.custom ? '<p class="muted">Ebene geht durch den angeklickten Punkt, parallel zur Fläche. Neu klicken zum Verschieben.</p>' : `<label class="inline"><b>Position</b><input type="range" id="s-pos" min="${mn[ax].toFixed(1)}" max="${mx[ax].toFixed(1)}" step="0.1" value="${cut.pos}"><input type="number" id="s-posn" step="0.1" value="${cut.pos.toFixed(1)}"><span class="muted">mm</span></label>`}
        <label class="inline"><b>Behalten</b><select id="s-keep"><option value="both" ${cut.keep === 'both' ? 'selected' : ''}>beide Teile</option><option value="upper" ${cut.keep === 'upper' ? 'selected' : ''}>nur Seite in Pfeilrichtung (oben)</option><option value="lower" ${cut.keep === 'lower' ? 'selected' : ''}>nur Gegenseite (unten)</option></select></label>
        <label class="inline"><b>Schnittfläche aufs Bett</b><input type="checkbox" id="s-flat" ${cut.flat ? 'checked' : ''}></label>
        <button class="btn primary" id="s-go">Teilen</button>
        <p class="muted">Tipp: Auf eine Fläche klicken legt die Ebene genau dorthin. Das Modell muss geschlossen sein.</p>`;
      q<HTMLSelectElement>('#s-axis').onchange = (e) => {
        const v = +(e.target as HTMLSelectElement).value;
        if (v < 0) { say('Jetzt auf eine Fläche klicken.', 'ok'); cut.custom = cut.custom ?? { n: [0, 0, 1], p: [0, 0, (mn[2] + mx[2]) / 2] }; }
        else { cut.custom = null; cut.axis = v; cut.pos = +((mn[v] + mx[v]) / 2).toFixed(1); }
        showPlane(); panel();
      };
      const r = root.querySelector<HTMLInputElement>('#s-pos'), nn = root.querySelector<HTMLInputElement>('#s-posn');
      if (r && nn) { r.oninput = () => { cut.pos = +r.value; nn.value = r.value; showPlane(); }; nn.onchange = () => { cut.pos = +nn.value; r.value = nn.value; showPlane(); }; }
      q<HTMLSelectElement>('#s-keep').onchange = (e) => (cut.keep = (e.target as HTMLSelectElement).value as typeof cut.keep);
      q<HTMLInputElement>('#s-flat').onchange = (e) => (cut.flat = (e.target as HTMLInputElement).checked);
      q('#s-go').onclick = () => doSplit();
      return;
    }
    P.innerHTML = `<h3>🖱️ Flächen auswählen</h3>${info}
      <label class="inline"><b>Auswahl per Klick</b><select id="f-mode">
        <option value="angle" ${mode === 'angle' ? 'selected' : ''}>ebene Fläche (Winkel zum Startpunkt)</option>
        <option value="smooth" ${mode === 'smooth' ? 'selected' : ''}>bis zur nächsten Kante (folgt Rundungen)</option>
        <option value="brush" ${mode === 'brush' ? 'selected' : ''}>Pinsel (Umkreis)</option>
        <option value="single" ${mode === 'single' ? 'selected' : ''}>einzelnes Dreieck</option></select></label>
      ${mode === 'angle' || mode === 'smooth' ? `<label class="inline"><b>Winkel</b><input type="number" id="f-deg" min="1" max="89" step="1" value="${deg}"><span class="muted">°</span></label>` : ''}
      ${mode === 'brush' ? `<label class="inline"><b>Pinsel-Radius</b><input type="number" id="f-rad" min="0.5" max="100" step="0.5" value="${radius}"><span class="muted">mm</span></label>` : ''}
      <label class="inline"><b>Klick</b><select id="f-op"><option value="add" ${op === 'add' ? 'selected' : ''}>hinzufügen</option><option value="new" ${op === 'new' ? 'selected' : ''}>neu auswählen</option><option value="sub" ${op === 'sub' ? 'selected' : ''}>abwählen</option></select></label>
      <p class="muted">Umschalt + Klick = hinzufügen, Alt/Strg + Klick = abwählen. Ziehen dreht die Ansicht.</p>
      <h4>Auswahl: ${fmt(n, 0)} Dreiecke</h4>
      <div class="btnrow">
        <button class="btn" id="f-grow" ${n ? '' : 'disabled'}>Erweitern</button>
        <button class="btn" id="f-inv">Umkehren</button>
        <button class="btn" id="f-clear" ${n ? '' : 'disabled'}>Leeren</button>
      </div>
      <h4>Mit der Auswahl</h4>
      <div class="btnrow">
        <button class="btn" id="f-del" ${n ? '' : 'disabled'}>Löschen</button>
        <button class="btn primary" id="f-delfill" ${n ? '' : 'disabled'}>Löschen + Loch schließen</button>
        <button class="btn" id="f-keep" ${n ? '' : 'disabled'}>Nur Auswahl behalten</button>
      </div>
      <h4>Ganzes Modell</h4>
      <div class="btnrow"><button class="btn" id="f-fill">Alle Löcher schließen</button></div>
      <p class="muted">„Loch schließen“ füllt offene Ränder – liegen alle Ränder in einer Ebene, entsteht eine saubere ebene Fläche und Bohrungen bleiben offen.</p>`;
    q<HTMLSelectElement>('#f-mode').onchange = (e) => { mode = (e.target as HTMLSelectElement).value as SelMode; panel(); };
    const d = root.querySelector<HTMLInputElement>('#f-deg'); if (d) d.onchange = () => (deg = Math.min(89, Math.max(1, +d.value)));
    const rr = root.querySelector<HTMLInputElement>('#f-rad'); if (rr) rr.onchange = () => (radius = Math.max(0.5, +rr.value));
    q<HTMLSelectElement>('#f-op').onchange = (e) => (op = (e.target as HTMLSelectElement).value as typeof op);
    q('#f-grow').onclick = () => { ensureTopo(); growRing(nb!, sel); viewer.paint(sel); panel(); };
    q('#f-inv').onclick = () => { for (let i = 0; i < sel.length; i++) sel[i] = sel[i] ? 0 : 1; viewer.paint(sel); panel(); };
    q('#f-clear').onclick = () => { sel.fill(0); viewer.paint(sel); panel(); };
    q('#f-del').onclick = () => act('Lösche …', () => { const r = deleteTris(mesh!, sel); say(`${fmt(selCount(), 0)} Dreiecke gelöscht – ${fmt(openEdges(r), 0)} offene Kanten.`, 'warn'); return r; });
    q('#f-delfill').onclick = async () => { const w = await manifold(); act('Lösche und schließe …', () => { const r = fillSmart(weld(deleteTris(mesh!, sel)), w.triangulate as never); say(`${fmt(selCount(), 0)} Dreiecke gelöscht, ${r.planar ? 'Fläche eben neu geschlossen (Bohrungen bleiben offen)' : `${r.holes} Loch/Löcher geschlossen`}.`); return r.mesh; }); };
    q('#f-keep').onclick = () => act('Behalte Auswahl …', () => { const r = keepTris(mesh!, sel); say('Nur die Auswahl behalten (offene Fläche – zum Drucken wieder schließen).', 'warn'); return r; });
    q('#f-fill').onclick = async () => { const w = await manifold(); act('Schließe Löcher …', () => { const r = fillSmart(weld(mesh!), w.triangulate as never); say(r.holes ? `${r.holes} Rand/Ränder geschlossen${r.planar ? ' (eben)' : ''}.` : 'Keine offenen Löcher gefunden.'); return r.holes ? r.mesh : null; }); };
  }

  root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => (b.onclick = () => {
    tool = b.dataset.tool as typeof tool;
    if (tool === 'split' && mesh && !cut.custom) { const { mn, mx } = bbox(mesh); cut.pos = +((mn[cut.axis] + mx[cut.axis]) / 2).toFixed(1); }
    if (tool === 'split') showPlane(); else viewer.clearOverlays();
    msg = ''; panel();
  }));
  q('#e-undo').onclick = () => { const m = history.pop(); if (m) { mesh = m; nb = null; nrm = null; sel = new Uint8Array(nTri()); parts = []; viewer.show(mesh, undefined, undefined, false); if (tool === 'split') showPlane(); say('Rückgängig gemacht.'); panel(); } };
  q('#e-apply').onclick = async () => {
    if (!mesh || !store.model) return;
    await busy('Prüfe Ergebnis …');
    const report = analyze(mesh);
    source = mesh;
    store.setModel({ index: store.model.index, name: store.model.name, mesh, report, repaired: store.model.repaired });
    say('Übernommen – Stützen, Infill, Verbindungen und Slicer arbeiten jetzt mit diesem Stand.');
    await busy(null); panel();
  };
  const fname = (ext: string) => `${name.replace(/\.[^.]+$/, '')}-bearbeitet.${ext}`;
  q('#e-stl').onclick = () => mesh && download(toBinarySTL(mesh), fname('stl'), 'model/stl');
  q('#e-3mf').onclick = () => mesh && download(parts.length > 1 ? to3MFMulti(parts.map((m, i) => ({ mesh: m, name: `${name} Teil ${i + 1}` }))) : to3MF(mesh, name), fname('3mf'));

  let lastModel: IndexedMesh | null = null;
  return {
    refresh() {
      viewer.setPlate(store.printer.type === 'FDM' ? store.printer.volume : [256, 256, 256]);
      const m = store.model;
      if (m && m.mesh !== lastModel && m.mesh !== source) {
        lastModel = m.mesh; source = m.mesh; name = m.name; history.length = 0; msg = '';
        setMesh(m.mesh, false, true);
      } else if (mesh) { viewer.show(mesh, undefined, undefined, false); viewer.paint(sel); if (tool === 'split') showPlane(); panel(); }
      else panel();
    },
  };
}

/** Drehmatrix (spaltenweise, 4×3 für manifold), die Vektor a auf b dreht. */
function rotTo(a: [number, number, number], b: [number, number, number]) {
  const la = Math.hypot(...a), lb = Math.hypot(...b);
  const x = a.map((v) => v / la), y = b.map((v) => v / lb);
  const v = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const c = x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  let R: number[][];
  if (c < -0.9999) {
    // 180°: um eine zu a senkrechte Achse drehen
    const ax = Math.abs(x[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    let k = [x[1] * ax[2] - x[2] * ax[1], x[2] * ax[0] - x[0] * ax[2], x[0] * ax[1] - x[1] * ax[0]];
    const l = Math.hypot(k[0], k[1], k[2]); k = k.map((t) => t / l);
    R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => 2 * k[i] * k[j] - (i === j ? 1 : 0)));
  } else {
    const K = [[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]];
    const K2 = K.map((r, i) => r.map((_, j) => K[i][0] * K[0][j] + K[i][1] * K[1][j] + K[i][2] * K[2][j]));
    const f = 1 / (1 + c);
    R = [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? 1 : 0) + K[i][j] + K2[i][j] * f));
  }
  return [R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, 0, 0, 0, 1] as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
}
