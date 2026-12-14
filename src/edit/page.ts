import { Viewer } from '../viewer';
import { store } from '../state';
import { manifold, toIndexed, gcScope } from '../wasm';
import { analyze } from '../mesh/analyze';
import { weld } from '../mesh/weld';
import { toBinarySTL, to3MF, to3MFMulti } from '../io/export';
import { download } from '../io/project3mf';
import { mergeMeshes } from '../io/parse';
import type { IndexedMesh } from '../mesh/types';
import { SHAPES, shapeLocal, placeShape, modelOp, type ModelOp } from './cad';
import { parseCommands, EXAMPLES, type Action } from './commands';
import { runSolid, isSolid } from './run';
import { triNeighbors, triNormals, grow, growRing, deleteTris, keepTris, fillSmart, openEdges, flattenSel, smoothSel } from './ops';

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
  type Step = { mesh: IndexedMesh; label: string };
  const history: Step[] = [];
  const future: Step[] = [];
  let pending = 'Bearbeitung';
  let rep = { d: 1, iter: 5 };
  let tool: 'select' | 'split' | 'cad' | 'cmd' = 'select';
  let cmdText = '';
  let cmdLog: string[] = [];
  const cad = { shape: 'cyl', vals: {} as Record<string, Record<string, number>>, text: 'Koschi', op: 'sub' as 'add' | 'sub' | 'inter', sink: 10, rot: 0, at: null as null | { pos: [number, number, number]; n: [number, number, number] }, dir: 0 };
  const mo = { move: [0, 0, 0], rot: [0, 0, 0], scale: [100, 100, 100], wall: 2, drain: 4 };
  let mode: SelMode = 'angle', deg = 12, radius = 5, op: 'add' | 'sub' | 'new' = 'add';
  const cut = { axis: 2 as number, pos: 0, keep: 'both' as 'both' | 'upper' | 'lower', flat: true, custom: null as null | { n: [number, number, number]; p: [number, number, number] } };
  let parts: IndexedMesh[] = [];
  let msg = '', msgLevel: 'ok' | 'warn' | 'error' = 'ok';
  let busyOn = false;
  let histOpen = false;

  root.innerHTML = `
    <div class="toolbar">
      <div class="seg tabs" style="margin-top:0"><button data-tool="select">Flächen auswählen</button><button data-tool="split">Teilen an Ebene</button><button data-tool="cad">Formen &amp; Werkzeuge</button><button data-tool="cmd">Text-Befehle</button></div>
      <span class="spacer"></span>
      <button id="e-undo" class="btn" disabled>↶ Rückgängig</button><button id="e-redo" class="btn" disabled title="Wiederholen">↷</button>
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
    if (pushHistory && mesh) {
      history.push({ mesh, label: pending }); future.length = 0;
      // Speicher begrenzen: höchstens 15 Schritte und zusammen ~12 Mio. Dreiecke
      let tri = 0; for (const h of history) tri += h.mesh.indices.length / 3;
      while (history.length > 15 || (history.length > 1 && tri > 12e6)) tri -= history.shift()!.mesh.indices.length / 3;
    }
    pending = 'Bearbeitung';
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
      pending = 'Geteilt'; setMesh(merged, true, true);
      parts = keepParts;
      say(`Geteilt: ${parts.length} Teil${parts.length > 1 ? 'e' : ''}${cut.flat ? ', Schnittflächen liegen auf dem Bett' : ''}. Passstifte zum Ausrichten gibt es unter „Verbindungen einsetzen → Teilen mit Passstiften“.`);
    } catch (e) { say((e as Error).message, 'error'); }
    gc.end();
    await busy(null);
    panel();
  }

  // ---------- Formen ----------
  const DIRS: [string, [number, number, number]][] = [['nach oben (+Z)', [0, 0, 1]], ['nach unten (−Z)', [0, 0, -1]], ['nach rechts (+X)', [1, 0, 0]], ['nach links (−X)', [-1, 0, 0]], ['nach hinten (+Y)', [0, 1, 0]], ['nach vorne (−Y)', [0, -1, 0]]];
  const sp = () => { const d = SHAPES.find((x) => x.id === cad.shape)!; return (cad.vals[d.id] ??= Object.fromEntries(d.params.map((x) => [x.key, x.def]))); };
  let prevSeq = 0;
  async function previewShape() {
    viewer.clearOverlays();
    if (!mesh || tool !== 'cad' || !cad.at) return;
    const my = ++prevSeq;
    const w = await manifold();
    const gc = gcScope(w);
    try {
      const body = placeShape(await shapeLocal(w, cad.shape, sp(), cad.text, cad.op === 'sub' ? 1 : 0), cad.at.pos, cad.at.n, cad.sink, cad.rot);
      if (my === prevSeq) { viewer.clearOverlays(); viewer.addOverlay([toIndexed(body)], cad.op === 'add' ? 0x3ddc84 : cad.op === 'sub' ? 0xff4d4d : 0x3d9bff, 0.45); }
    } catch (e) { say((e as Error).message, 'error'); }
    gc.end();
  }
  async function withModel(label: string, f: (w: Awaited<ReturnType<typeof manifold>>, M: import('manifold-3d').Manifold) => Promise<import('manifold-3d').Manifold> | import('manifold-3d').Manifold, done: string): Promise<boolean> {
    if (!mesh) return false;
    let ok = false;
    await busy(label);
    const w = await manifold();
    const gc = gcScope(w);
    try {
      const mm = new w.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices });
      mm.merge();
      const M = gc.add(new w.Manifold(mm));
      if (M.status() !== 'NoError') throw new Error('Das Modell ist nicht geschlossen. Erst „Löcher schließen“ oder unter Prüfen & Reparieren reparieren.');
      const r = await f(w, M);
      if (r.status() !== 'NoError' || r.isEmpty()) throw new Error('Ergebnis ist leer oder ungültig.');
      const out = toIndexed(r);
      gc.end();
      pending = done.replace(/\.$/, ''); setMesh(out, true);
      say(done);
      if (tool === 'cad') previewShape();
      ok = true;
    } catch (e) { gc.end(); say((e as Error).message, 'error'); }
    await busy(null);
    panel();
    return ok;
  }

  // ---------- Text-Befehle ----------
  function showMarker() {
    viewer.clearOverlays();
    if (!mesh || tool !== 'cmd' || !cad.at) return;
    const { mn, mx } = bbox(mesh);
    const r = Math.max(0.8, Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 80);
    const [x, y, z] = cad.at.pos, [a, b, c] = cad.at.n;
    // kleiner Pfeil (Tetraeder) an der Klickstelle in Normalenrichtung
    const pos = new Float32Array([x + a * r * 4, y + b * r * 4, z + c * r * 4, x + r, y, z, x - r / 2, y + r * 0.87, z, x - r / 2, y - r * 0.87, z]);
    viewer.addOverlay([{ positions: pos, indices: new Uint32Array([0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2]) }], 0xff4d4d, 0.9);
  }
  async function runCommands(list: Action[]) {
    cmdLog = [];
    for (const a of list) {
      if (!mesh) break;
      let ok = true;
      if (isSolid(a)) {
        const ctx = { mesh, click: cad.at, sel };
        ok = await withModel(a.label + ' …', (w, M) => runSolid(w, M, a, ctx), a.label);
      } else if (a.kind === 'split') {
        const { mn, mx } = bbox(mesh);
        cut.custom = null; cut.axis = a.axis; cut.keep = 'both';
        cut.pos = a.pos ?? mn[a.axis] + ((a.pct ?? 50) / 100) * (mx[a.axis] - mn[a.axis]);
        if (cut.pos <= mn[a.axis] || cut.pos >= mx[a.axis]) { say(`Teilen: ${fmt(cut.pos)} mm liegt außerhalb des Modells (${fmt(mn[a.axis])} … ${fmt(mx[a.axis])} mm).`, 'error'); ok = false; }
        else { const before = mesh; await doSplit(); ok = mesh !== before; }
      } else if (a.kind === 'delsel' || a.kind === 'fill') {
        if (a.kind === 'delsel' && !selCount()) { say('Keine Fläche ausgewählt – erst auf das Modell klicken.', 'error'); ok = false; }
        else {
          const w = await manifold();
          const base = a.kind === 'delsel' ? deleteTris(mesh, sel) : mesh;
          pending = a.label;
          if (a.kind === 'delsel' && !a.fill) setMesh(base, true);
          else { const r = fillSmart(weld(base), w.triangulate as never); setMesh(r.mesh, true); }
          say(a.label + '.');
        }
      } else if (a.kind === 'undo') { ok = undo(); if (!ok) say('Nichts zum Rückgängigmachen.', 'warn'); }
      cmdLog.push(`${ok ? '✓' : '✗'} ${a.label}${ok ? '' : ` – ${msg}`}`);
      if (!ok) { cmdLog.push('Abgebrochen – die folgenden Befehle wurden nicht ausgeführt.'); break; }
    }
    if (cmdLog.every((x) => x.startsWith('✓'))) say(`${list.length} Befehl${list.length > 1 ? 'e' : ''} ausgeführt.`);
    if (tool === 'cmd') showMarker();
    panel();
  }

  // ---------- Auswahl ----------
  viewer.onPickTri(async (t, pos, _n, ev) => {
    if (!mesh || busyOn) return;
    if (tool === 'cad') {
      ensureTopo();
      cad.at = { pos, n: [nrm![t * 3], nrm![t * 3 + 1], nrm![t * 3 + 2]] };
      previewShape(); panel();
      return;
    }
    if (tool === 'cmd') {
      ensureTopo();
      cad.at = { pos, n: [nrm![t * 3], nrm![t * 3 + 1], nrm![t * 3 + 2]] };
      sel.fill(0);
      for (const x of grow(mesh, nb!, nrm!, t, 'angle', deg, radius, pos)) sel[x] = 1;
      viewer.paint(sel); showMarker(); panel();
      return;
    }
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
    try { const r = f(); if (r) { pending = label.replace(/ …$/, ''); setMesh(r, true); } } catch (e) { say((e as Error).message, 'error'); }
    await busy(null);
    panel();
  };

  function panel() {
    root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
    q<HTMLButtonElement>('#e-undo').disabled = !history.length;
    q<HTMLButtonElement>('#e-redo').disabled = !future.length;
    q<HTMLButtonElement>('#e-apply').disabled = q<HTMLButtonElement>('#e-stl').disabled = q<HTMLButtonElement>('#e-3mf').disabled = !mesh || mesh === source;
    const P = q('#e-panel');
    if (!mesh) {
      P.innerHTML = `<h3>✏️ Bearbeiten</h3><div class="issue warn">Zuerst unter <a href="#repair">Prüfen &amp; Reparieren</a> ein Modell laden.</div>
        <p class="muted">Hier wählst du Flächen per Klick aus, löschst sie, schließt Löcher und teilst Modelle an einer beliebigen Ebene. Weitere Etappen: CAD-Grundkörper, Text-Befehle, Flächen ersetzen.</p>`;
      return;
    }
    const n = selCount();
    const steps = history.length || future.length ? `<details class="hist" ${histOpen ? 'open' : ''}><summary>Verlauf: ${history.length} Schritt${history.length === 1 ? '' : 'e'}${future.length ? `, ${future.length} wiederholbar` : ''}</summary><ol style="margin:4px 0 0 18px;padding:0">
        <li><button class="linkbtn" data-back="0">Ausgangsmodell</button></li>
        ${history.map((h, i) => `<li>${i === history.length - 1 ? `<b>${esc(h.label)}</b> (aktuell)` : `<button class="linkbtn" data-back="${i + 1}">${esc(h.label)}</button>`}</li>`).join('')}
        ${future.slice().reverse().map((f) => `<li class="muted"><s>${esc(f.label)}</s></li>`).join('')}</ol>
        <p class="muted">Auf einen Schritt klicken = zurück zu diesem Stand. Durchgestrichenes kommt mit ↷ wieder.</p></details>` : '';
    const info = `<p class="muted">${esc(name)} · ${fmt(nTri(), 0)} Dreiecke</p>${steps}${msg ? `<div class="issue ${msgLevel}">${esc(msg)}</div>` : ''}`;
    setTimeout(() => {
      P.querySelectorAll<HTMLButtonElement>('[data-back]').forEach((b) => (b.onclick = () => backTo(+b.dataset.back!)));
      const d = P.querySelector<HTMLDetailsElement>('details.hist'); if (d) d.ontoggle = () => (histOpen = d.open);
    });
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
    if (tool === 'cmd') {
      const pr = cmdText.trim() ? parseCommands(cmdText) : { actions: [], errors: [] };
      const at = cad.at;
      P.innerHTML = `<h3>⌨️ Text-Befehle</h3>${info}
        <p class="muted">Schreib, was passieren soll – eine Anweisung pro Zeile. Wird direkt hier im Browser ausgewertet, ohne Online-Dienst.</p>
        <textarea id="t-in" rows="5" style="width:100%;font:inherit" placeholder="z. B. Bohrung 8 mm tief 10 hier">${esc(cmdText)}</textarea>
        <div class="issue ${at ? 'ok' : 'warn'}">${at ? `„hier“ = ${at.pos.map((x) => fmt(x)).join(' / ')}, angeklickte Fläche ist markiert (${fmt(selCount(), 0)} Dreiecke).` : '👉 Für „hier“ und „Fläche … absenken“ erst auf das Modell klicken. „oben“, „vorne“, „links“ … oder „bei x 10 y 20 z 5“ geht ohne Klick.'}</div>
        ${pr.actions.length ? `<h4>So verstanden</h4><ol class="muted" style="margin:0 0 8px 18px;padding:0">${pr.actions.map((a) => `<li>${esc(a.label)}</li>`).join('')}</ol>` : ''}
        ${pr.errors.map((e) => `<div class="issue warn">${esc(e)}</div>`).join('')}
        <div class="btnrow"><button class="btn primary" id="t-run" ${pr.actions.length ? '' : 'disabled'}>Ausführen (${pr.actions.length})</button><button class="btn" id="t-clear" ${cmdText ? '' : 'disabled'}>Leeren</button></div>
        ${cmdLog.length ? `<h4>Ergebnis</h4><ul class="muted" style="margin:0 0 8px 18px;padding:0">${cmdLog.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        <details><summary>Beispiele (anklicken zum Übernehmen)</summary><div class="chips">${EXAMPLES.map((x) => `<button class="chip" data-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div></details>
        <p class="muted">Verstanden werden u. a.: Bohrung, Senkung M3, Tasche, Zapfen, Quader, Kugel, Text gravieren/prägen, Magnet 6x2, Gewindeeinsatz M3, Mutter, Schraube, drehe/verschiebe/skaliere/spiegle, teile bei z 30 oder 50 %, Fläche absenken/anheben, Auswahl löschen und schließen, Löcher schließen, hohl, aufs Bett, rückgängig. Jeder Schritt kann einzeln rückgängig gemacht werden.</p>`;
      const ta = q<HTMLTextAreaElement>('#t-in');
      let tmr = 0;
      ta.oninput = () => { cmdText = ta.value; clearTimeout(tmr); tmr = window.setTimeout(() => { const pos = ta.selectionStart; panel(); const t2 = q<HTMLTextAreaElement>('#t-in'); t2.focus(); t2.setSelectionRange(pos, pos); }, 400); };
      P.querySelectorAll<HTMLButtonElement>('[data-ex]').forEach((b) => (b.onclick = () => { cmdText = (cmdText.trim() ? cmdText.trimEnd() + '\n' : '') + b.dataset.ex; panel(); }));
      q('#t-clear').onclick = () => { cmdText = ''; cmdLog = []; panel(); };
      q('#t-run').onclick = () => runCommands(pr.actions);
      return;
    }
    if (tool === 'cad') {
      const d = SHAPES.find((x) => x.id === cad.shape)!;
      const v = sp();
      const at = cad.at;
      P.innerHTML = `<h3>🧊 Formen &amp; Werkzeuge</h3>${info}
        <h4>Form einfügen</h4>
        <div class="chips">${SHAPES.map((x) => `<button class="chip ${x.id === cad.shape ? 'on' : ''}" data-shape="${x.id}">${x.icon} ${x.name}</button>`).join('')}</div>
        ${d.text ? `<label class="inline"><b>Text</b><input class="txt" id="c-text" maxlength="40" value="${esc(cad.text)}"></label>` : ''}
        ${d.params.map((x) => `<label class="inline"><b>${x.label}</b><input type="number" data-sp="${x.key}" min="${x.min}" max="${x.max}" step="${x.step}" value="${v[x.key]}">${x.unit ? `<span class="muted">${x.unit}</span>` : ''}</label>`).join('')}
        <label class="inline"><b>Wirkung</b><select id="c-op"><option value="add" ${cad.op === 'add' ? 'selected' : ''}>hinzufügen (anbauen)</option><option value="sub" ${cad.op === 'sub' ? 'selected' : ''}>abziehen (Bohrung, Tasche, Gravur)</option><option value="inter" ${cad.op === 'inter' ? 'selected' : ''}>nur Schnittmenge behalten</option></select></label>
        <label class="inline"><b>Eintauchen</b><input type="number" id="c-sink" step="0.1" value="${cad.sink}"><span class="muted">mm in die Fläche</span></label>
        <label class="inline"><b>Drehen um Normale</b><input type="number" id="c-rot" step="5" value="${cad.rot}"><span class="muted">°</span></label>
        <div class="issue ${at ? 'ok' : 'warn'}">${at ? `Position ${at.pos.map((x) => fmt(x)).join(' / ')} – neu klicken zum Versetzen.` : '👉 Auf die Modelloberfläche klicken, um die Form dort zu setzen.'}</div>
        <details><summary>Position genau eingeben</summary>
          <label class="inline"><b>X / Y / Z</b><input type="number" step="0.1" id="c-x" value="${(at?.pos[0] ?? 0).toFixed(1)}" style="width:70px"><input type="number" step="0.1" id="c-y" value="${(at?.pos[1] ?? 0).toFixed(1)}" style="width:70px"><input type="number" step="0.1" id="c-z" value="${(at?.pos[2] ?? 0).toFixed(1)}" style="width:70px"></label>
          <label class="inline"><b>Richtung</b><select id="c-dir">${DIRS.map((x, i) => `<option value="${i}" ${i === cad.dir ? 'selected' : ''}>${x[0]}</option>`).join('')}</select><button class="btn" id="c-set">Setzen</button></label></details>
        <button class="btn primary" id="c-apply" ${at ? '' : 'disabled'}>Anwenden</button>
        <p class="muted">Bohrung: Zylinder, „abziehen“, Eintauchen = Tiefe. Senkung: Kegel abziehen. Gravur: Text abziehen mit 0,6–1 mm Tiefe. Prägung: Text hinzufügen mit Eintauchen 0,2.</p>
        <h4>Ganzes Modell</h4>
        <label class="inline"><b>Verschieben X/Y/Z</b>${[0, 1, 2].map((i) => `<input type="number" step="0.5" data-mv="${i}" value="${mo.move[i]}" style="width:62px">`).join('')}<button class="btn" id="m-move">OK</button></label>
        <label class="inline"><b>Drehen X/Y/Z °</b>${[0, 1, 2].map((i) => `<input type="number" step="15" data-rt="${i}" value="${mo.rot[i]}" style="width:62px">`).join('')}<button class="btn" id="m-rot">OK</button></label>
        <label class="inline"><b>Skalieren X/Y/Z %</b>${[0, 1, 2].map((i) => `<input type="number" step="5" data-sc="${i}" value="${mo.scale[i]}" style="width:62px">`).join('')}<button class="btn" id="m-scale">OK</button></label>
        <div class="btnrow"><button class="btn" data-mirror="0">Spiegeln X</button><button class="btn" data-mirror="1">Spiegeln Y</button><button class="btn" data-mirror="2">Spiegeln Z</button><button class="btn" id="m-bed">Aufs Bett legen</button></div>
        <label class="inline"><b>Hohl machen</b><input type="number" id="m-wall" step="0.5" min="0.8" value="${mo.wall}" style="width:62px"><span class="muted">mm Wand,</span><input type="number" id="m-drain" step="0.5" min="0" value="${mo.drain}" style="width:62px"><span class="muted">mm Abflussloch</span><button class="btn" id="m-hollow">OK</button></label>
        <p class="muted">Hohl machen ist vor allem für Resin gedacht (Abflussloch unten gegen Saugnapf-Effekt). Bei sehr großen Modellen (über ca. 300.000 Dreiecke) dauert es lange.</p>`;
      P.querySelectorAll<HTMLButtonElement>('[data-shape]').forEach((b) => (b.onclick = () => { cad.shape = b.dataset.shape!; previewShape(); panel(); }));
      const tx = root.querySelector<HTMLInputElement>('#c-text'); if (tx) tx.onchange = () => { cad.text = tx.value; previewShape(); };
      P.querySelectorAll<HTMLInputElement>('[data-sp]').forEach((el) => (el.onchange = () => { const x = d.params.find((k) => k.key === el.dataset.sp)!; sp()[x.key] = Math.min(x.max, Math.max(x.min, +el.value)); previewShape(); }));
      q<HTMLSelectElement>('#c-op').onchange = (e) => {
        cad.op = (e.target as HTMLSelectElement).value as typeof cad.op;
        // sinnvolle Eintauchtiefe vorschlagen
        cad.sink = cad.op === 'add' ? 0.2 : (sp().z ?? sp().d ?? 10);
        previewShape(); panel();
      };
      q<HTMLInputElement>('#c-sink').onchange = (e) => { cad.sink = +(e.target as HTMLInputElement).value; previewShape(); };
      q<HTMLInputElement>('#c-rot').onchange = (e) => { cad.rot = +(e.target as HTMLInputElement).value; previewShape(); };
      q('#c-set').onclick = () => { cad.dir = +q<HTMLSelectElement>('#c-dir').value; cad.at = { pos: [+q<HTMLInputElement>('#c-x').value, +q<HTMLInputElement>('#c-y').value, +q<HTMLInputElement>('#c-z').value], n: DIRS[cad.dir][1] }; previewShape(); panel(); };
      q('#c-apply').onclick = () => withModel('Wende Form an …', async (w, M) => {
        const body = placeShape(await shapeLocal(w, cad.shape, sp(), cad.text, cad.op === 'sub' ? 1 : 0), cad.at!.pos, cad.at!.n, cad.sink, cad.rot);
        return cad.op === 'add' ? M.add(body) : cad.op === 'sub' ? M.subtract(body) : M.intersect(body);
      }, `${d.name} ${cad.op === 'add' ? 'hinzugefügt' : cad.op === 'sub' ? 'abgezogen' : 'geschnitten'}.`);
      const num = (sel: string) => [0, 1, 2].map((i) => +q<HTMLInputElement>(`[${sel}="${i}"]`).value) as [number, number, number];
      const mop = (o: ModelOp, done: string) => withModel('Berechne …', (w, M) => modelOp(w, M, o), done);
      q('#m-move').onclick = () => { const v = num('data-mv'); mo.move = v; mop({ op: 'move', v }, 'Verschoben.'); };
      q('#m-rot').onclick = () => { const v = num('data-rt'); mo.rot = v; mop({ op: 'rotate', v }, 'Gedreht.'); };
      q('#m-scale').onclick = () => { const v = num('data-sc'); mo.scale = v; mop({ op: 'scale', v: v.map((x) => x / 100) as [number, number, number] }, 'Skaliert.'); };
      P.querySelectorAll<HTMLButtonElement>('[data-mirror]').forEach((b) => (b.onclick = () => mop({ op: 'mirror', axis: +b.dataset.mirror! as 0 | 1 | 2 }, 'Gespiegelt.')));
      q('#m-bed').onclick = () => mop({ op: 'bed' }, 'Liegt jetzt auf dem Bett (Z = 0).');
      q('#m-hollow').onclick = () => { mo.wall = Math.max(0.8, +q<HTMLInputElement>('#m-wall').value); mo.drain = Math.max(0, +q<HTMLInputElement>('#m-drain').value); mop({ op: 'hollow', wall: mo.wall, drain: mo.drain }, `Hohl gemacht (${fmt(mo.wall)} mm Wand).`); };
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
      <h4>Auswahl ersetzen</h4>
      <div class="btnrow">
        <button class="btn" id="r-fit" ${n ? '' : 'disabled'} title="Ecken auf eine mittlere Ebene schieben">Eben machen</button>
        <button class="btn" id="r-high" ${n ? '' : 'disabled'} title="Ebene durch den höchsten Punkt – Mulden werden aufgefüllt">Mulden füllen</button>
        <button class="btn" id="r-low" ${n ? '' : 'disabled'} title="Ebene durch den tiefsten Punkt – Buckel werden abgetragen">Buckel abtragen</button>
      </div>
      <label class="inline"><b>Glätten</b><input type="number" id="r-iter" min="1" max="50" step="1" value="${rep.iter}"><span class="muted">Durchgänge</span><button class="btn" id="r-smooth" ${n ? '' : 'disabled'}>Glätten</button></label>
      <label class="inline"><b>Versetzen</b><input type="number" id="r-d" min="0.1" max="100" step="0.1" value="${rep.d}"><span class="muted">mm</span><button class="btn" id="r-down" ${n ? '' : 'disabled'}>absenken</button><button class="btn" id="r-up" ${n ? '' : 'disabled'}>anheben</button></label>
      <p class="muted">Eben machen/Glätten verschiebt nur Ecken – die Fläche bleibt geschlossen. Absenken/Anheben (nur ebene Auswahl) setzt eine Tasche bzw. einen Sockel mit senkrechten Wänden in Form der Auswahl.</p>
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
    const flat = (wh: 'fit' | 'high' | 'low', lbl: string) => act(lbl + ' …', () => { const r = flattenSel(mesh!, sel, wh); if (r.moved) say(`${lbl}: ${fmt(r.moved, 0)} Ecken verschoben, höchstens ${fmt(r.maxShift, 2)} mm.`); else say('Die Auswahl ist schon eben.', 'warn'); return r.moved ? r.mesh : null; });
    q('#r-fit').onclick = () => flat('fit', 'Eben gemacht');
    q('#r-high').onclick = () => flat('high', 'Mulden gefüllt');
    q('#r-low').onclick = () => flat('low', 'Buckel abgetragen');
    q<HTMLInputElement>('#r-iter').onchange = (e) => (rep.iter = Math.min(50, Math.max(1, +(e.target as HTMLInputElement).value)));
    q<HTMLInputElement>('#r-d').onchange = (e) => (rep.d = Math.max(0.1, +(e.target as HTMLInputElement).value));
    q('#r-smooth').onclick = () => act('Geglättet …', () => { const r = smoothSel(mesh!, sel, rep.iter); if (!r.moved) say('Auswahl ist zu klein – Ecken am Rand der Auswahl bleiben fest. Auswahl erweitern.', 'warn'); else say(`Geglättet (${rep.iter} Durchgänge, ${fmt(r.moved, 0)} Ecken).`); return r.moved ? r.mesh : null; });
    const shift = (d: number) => { const ctx = { mesh: mesh!, click: cad.at, sel }; const a: Action = { kind: 'offsetSel', d, label: `Fläche ${fmt(Math.abs(d))} mm ${d < 0 ? 'abgesenkt' : 'angehoben'}` }; withModel(a.label + ' …', (w, M) => runSolid(w, M, a, ctx), a.label + '.'); };
    q('#r-down').onclick = () => shift(-rep.d);
    q('#r-up').onclick = () => shift(rep.d);
    q('#f-fill').onclick = async () => { const w = await manifold(); act('Schließe Löcher …', () => { const r = fillSmart(weld(mesh!), w.triangulate as never); say(r.holes ? `${r.holes} Rand/Ränder geschlossen${r.planar ? ' (eben)' : ''}.` : 'Keine offenen Löcher gefunden.'); return r.holes ? r.mesh : null; }); };
  }

  root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => (b.onclick = () => {
    tool = b.dataset.tool as typeof tool;
    if (tool === 'split' && mesh && !cut.custom) { const { mn, mx } = bbox(mesh); cut.pos = +((mn[cut.axis] + mx[cut.axis]) / 2).toFixed(1); }
    if (tool === 'split') showPlane(); else if (tool === 'cad') previewShape(); else if (tool === 'cmd') showMarker(); else viewer.clearOverlays();
    msg = ''; panel();
  }));
  function restore(m: IndexedMesh) { mesh = m; nb = null; nrm = null; sel = new Uint8Array(nTri()); parts = []; viewer.show(mesh, undefined, undefined, false); if (tool === 'split') showPlane(); if (tool === 'cmd') showMarker(); }
  function redo() { const f = future.pop(); if (!f || !mesh) return false; history.push({ mesh, label: f.label }); restore(f.mesh); say(`Wiederholt: ${f.label}.`); panel(); return true; }
  function backTo(i: number) { while (history.length > i) { const h = history.pop()!; future.push({ mesh: mesh!, label: h.label }); mesh = h.mesh; } restore(mesh!); say(i ? `Zurück zum Stand nach „${history[i - 1].label}“.` : 'Zurück zum Ausgangsmodell.'); panel(); }
  function undo() { const h = history.pop(); if (!h) return false; future.push({ mesh: mesh!, label: h.label }); const m = h.mesh; mesh = m; nb = null; nrm = null; sel = new Uint8Array(nTri()); parts = []; viewer.show(mesh, undefined, undefined, false); if (tool === 'split') showPlane(); if (tool === 'cmd') showMarker(); say('Rückgängig gemacht.'); panel(); return true; }
  q('#e-undo').onclick = () => undo();
  q('#e-redo').onclick = () => redo();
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
        lastModel = m.mesh; source = m.mesh; name = m.name; history.length = 0; future.length = 0; msg = '';
        setMesh(m.mesh, false, true);
      } else if (mesh) { viewer.show(mesh, undefined, undefined, false); viewer.paint(sel); if (tool === 'split') showPlane(); if (tool === 'cad') previewShape(); if (tool === 'cmd') showMarker(); panel(); }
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
