import { estimate, fmtDuration, type Timing } from './progress';
import { propose, type Proposal } from './auto';
import { store } from '../state';
import { Viewer } from '../viewer';
import { triNeighbors, triNormals, grow } from '../edit/ops';
import { toBinarySTL, to3MF } from '../io/export';
import { parseSTL } from '../io/parse';
import { weld } from '../mesh/weld';
import { analyze } from '../mesh/analyze';
import { download } from '../io/project3mf';
import type { IndexedMesh } from '../mesh/types';

/** Server-Dienst (Docker „koschi-topo“ hinter nginx, nur mit Login). */
const API = (import.meta.env.VITE_TOPO_API as string | undefined) ?? '/koschiprint-api/topo';

const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type Mode = 'keep' | 'fixed' | 'load' | 'erase';
type Dir = 'normal' | '-z' | '+z' | '-x' | '+x' | '-y' | '+y';
interface Load { id: number; newton: number; dir: Dir }
interface Job { id: string; state: 'queued' | 'running' | 'done' | 'error'; position: number; step: string; iteration: number; mass: number | null; elements: number | null; message: string; result: Record<string, unknown> | null }

const MATERIALS: [string, string][] = [['pla', 'PLA'], ['petg', 'PETG'], ['pctg', 'PCTG'], ['abs', 'ABS'], ['asa', 'ASA'], ['pa', 'PA (Nylon)'], ['placf', 'PLA-CF'], ['pacf', 'PA-CF']];
const DIRS: [Dir, string][] = [['normal', 'senkrecht in die Fläche (Druck)'], ['-z', 'nach unten (−Z)'], ['+z', 'nach oben (+Z)'], ['-x', '−X'], ['+x', '+X'], ['-y', '−Y'], ['+y', '+Y']];
const COL = { keep: [0.25, 0.8, 0.45] as [number, number, number], fixed: [0.3, 0.55, 0.98] as [number, number, number], load: [0.95, 0.3, 0.2] as [number, number, number] };
// Markierung je Dreieck: 0 frei, 1 erhalten, 2 fest, 10+k Kraft k
const KEEP = 1, FIXED = 2, LOAD0 = 10;
const JOB_KEY = 'kp-topo-job';
const remember = (id: string | null) => { try { if (id) sessionStorage.setItem(JOB_KEY, id); else sessionStorage.removeItem(JOB_KEY); } catch { /* egal */ } };

/** Modul „Topologie-Optimierung“: Funktionsteil markieren, auf dem Server optimieren, glatte STL zurück. */
export function mountTopo(root: HTMLElement) {
  let mesh: IndexedMesh | null = null;
  let nb: Int32Array | null = null, nrm: Float32Array | null = null;
  let tag = new Uint16Array(0);
  let mode: Mode = 'fixed';
  let pick: 'angle' | 'smooth' | 'brush' = 'angle';
  let deg = 15, radius = 6;
  let loads: Load[] = [{ id: 0, newton: 100, dir: 'normal' }];
  let activeLoad = 0;
  let nextLoad = 1;
  const params = { material: 'petg', massRatio: 40, resolution: 'grob', smooth: 20 };
  let job: Job | null = null;
  /** Zeitpunkte für die Fortschrittsanzeige und die Zielmasse, mit der der Auftrag gestartet wurde */
  let timing: Timing | null = null, jobTarget = 40;
  let poll = 0;
  let result: IndexedMesh | null = null;
  let showResult = false;
  let msg = '', msgLevel: 'ok' | 'warn' | 'error' = 'ok';
  let lastModel: unknown = null;
  /** Automatische Vorschläge (erst beim ersten Bedarf berechnet) und der gewählte */
  let proposals: Proposal[] | null = null, chosen = -1;
  /** Unterlegscheiben-Ringe des gewählten Vorschlags; fallen weg, sobald von Hand markiert wird */
  let rings: { fixed: Proposal['fixedRings']; load: Proposal['loadRings'] } | null = null;

  root.innerHTML = `
    <div class="toolbar">
      <div class="seg" id="t-mode"><button data-m="fixed">🔵 Lager (fest)</button><button data-m="load">🔴 Kraft</button><button data-m="keep">🟢 Bleibt erhalten</button><button data-m="erase">✖ Radieren</button></div>
      <span class="spacer"></span>
      <button id="t-view" class="btn" disabled>Vorher / Nachher</button>
      <button id="t-apply" class="btn" disabled>Für alle Module übernehmen</button>
      <button id="t-stl" class="btn" disabled>STL</button><button id="t-3mf" class="btn primary" disabled>3MF herunterladen</button>
    </div>
    <div class="work">
      <div id="t-viewer" class="viewer"><div id="t-empty" class="drop">Noch kein Modell geladen.<br><small><a href="#repair">Unter „Prüfen &amp; Reparieren“ ein Funktionsteil laden</a></small></div>
        <div class="legend"><i class="b"></i> Lager &nbsp; <i class="r"></i> Kraft &nbsp; <i class="g"></i> bleibt erhalten</div></div>
      <div id="t-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#t-viewer'));

  const say = (t: string, l: typeof msgLevel = 'ok') => { msg = t; msgLevel = l; };
  const count = (pred: (v: number) => boolean) => { let n = 0; for (const v of tag) if (pred(v)) n++; return n; };
  const busy = () => !!job && (job.state === 'queued' || job.state === 'running');

  function colorOf(t: number): [number, number, number] | null {
    const v = tag[t];
    if (v === KEEP) return COL.keep;
    if (v === FIXED) return COL.fixed;
    if (v >= LOAD0) return loads[v - LOAD0]?.id === loads[activeLoad]?.id && mode === 'load' ? [1, 0.45, 0.3] : COL.load;
    return null;
  }

  function loadVector(i: number): [number, number, number] {
    const ld = loads[i];
    const n = ld.newton;
    switch (ld.dir) {
      case '-z': return [0, 0, -n]; case '+z': return [0, 0, n];
      case '-x': return [-n, 0, 0]; case '+x': return [n, 0, 0];
      case '-y': return [0, -n, 0]; case '+y': return [0, n, 0];
    }
    // senkrecht in die Fläche: gegen die flächengewichtete mittlere Außennormale
    let x = 0, y = 0, z = 0;
    const p = mesh!.positions, ix = mesh!.indices;
    for (let t = 0; t < tag.length; t++) if (tag[t] === LOAD0 + i) {
      const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      x += uy * vz - uz * vy; y += uz * vx - ux * vz; z += ux * vy - uy * vx;
    }
    const l = Math.hypot(x, y, z) || 1;
    return [(-x / l) * n, (-y / l) * n, (-z / l) * n];
  }

  function groupCenter(i: number): [number, number, number] | null {
    let x = 0, y = 0, z = 0, k = 0;
    const p = mesh!.positions, ix = mesh!.indices;
    for (let t = 0; t < tag.length; t++) if (tag[t] === LOAD0 + i) {
      for (let j = 0; j < 3; j++) { const v = ix[t * 3 + j] * 3; x += p[v]; y += p[v + 1]; z += p[v + 2]; }
      k += 3;
    }
    return k ? [x / k, y / k, z / k] : null;
  }

  /** Pfeile für die Kräfte (Länge 15 % der Bauteilgröße). */
  function drawArrows() {
    viewer.clearOverlays();
    if (!mesh || showResult) return;
    const r = store.model!.report.bbox.size;
    const L = Math.max(r[0], r[1], r[2]) * 0.18;
    const segs: number[] = [];
    loads.forEach((_ld, i) => {
      const c = groupCenter(i);
      if (!c) return;
      const f = loadVector(i);
      const n = Math.hypot(...f) || 1;
      const d = [f[0] / n, f[1] / n, f[2] / n];
      const s = [c[0] - d[0] * L, c[1] - d[1] * L, c[2] - d[2] * L];
      segs.push(...s, ...c);
      // Pfeilspitze
      const side = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const px = [d[1] * side[2] - d[2] * side[1], d[2] * side[0] - d[0] * side[2], d[0] * side[1] - d[1] * side[0]];
      for (const sg of [1, -1]) segs.push(...c, c[0] - d[0] * L * 0.25 + px[0] * L * 0.12 * sg, c[1] - d[1] * L * 0.25 + px[1] * L * 0.12 * sg, c[2] - d[2] * L * 0.25 + px[2] * L * 0.12 * sg);
    });
    if (segs.length) viewer.addLines(new Float32Array(segs), 0xff5533);
  }

  function repaint() { viewer.paintBy(colorOf); drawArrows(); }

  function loadModel() {
    const m = store.model;
    mesh = m ? m.mesh : null;
    nb = nrm = null;
    tag = new Uint16Array(mesh ? mesh.indices.length / 3 : 0);
    loads = [{ id: 0, newton: 100, dir: 'normal' }]; activeLoad = 0; nextLoad = 1;
    proposals = null; chosen = -1; rings = null;
    result = null; showResult = false;
    say('');
  }

  function render3d(recenter: boolean) {
    q('#t-empty').hidden = !!mesh || !!result;
    if (showResult && result) { viewer.showColored(result, [], !mesh); viewer.clearOverlays(); return; }
    if (!mesh) return;
    viewer.show(mesh, undefined, undefined, recenter);
    repaint();
  }

  viewer.onPickTri((t, pos, _n, ev) => {
    if (!mesh || showResult || busy()) return;
    if (!nb) { nb = triNeighbors(mesh.indices); nrm = triNormals(mesh); }
    const tris = ev.altKey ? [t] : grow(mesh, nb, nrm!, t, pick, deg, radius, pos);
    const v = mode === 'keep' ? KEEP : mode === 'fixed' ? FIXED : mode === 'load' ? LOAD0 + activeLoad : 0;
    for (const x of tris) tag[x] = ev.shiftKey ? 0 : v;
    rings = null;
    repaint();
    panel();
  });

  /** Laufender Auftrag, Startknopf und Ergebnis. */
  function statusHtml(canRun: boolean, hasFixed: boolean, hasLoad: boolean, notReady: boolean) {
    if (job && busy()) {
      const pg = estimate(job.state, job.step, job.iteration ?? 0, jobTarget, timing ?? { start: Date.now() }, Date.now());
      const st = job.state === 'queued' ? (job.position ? `Wartet in der Warteschlange (Platz ${job.position}) …` : 'Verbinde …') : esc(pg.phase);
      const pct = Math.round(pg.frac * 100);
      const time = `läuft seit ${fmtDuration(pg.elapsed)}${pg.remaining != null ? ` · noch ca. ${fmtDuration(pg.remaining)}` : job.state === 'running' ? ' · Restzeit wird nach den ersten Iterationen geschätzt' : ''}`;
      return `<div class="topo-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="${st}, ${pct} %${pg.remaining != null ? `, noch ca. ${fmtDuration(pg.remaining)}` : ''}" aria-label="Fortschritt der Optimierung">
          <div class="tp-head"><span class="spinner inline" aria-hidden="true"></span> <b>${st}</b><span class="tp-pct">${pct} %</span></div>
          <div class="tp-bar"><div class="tp-fill" style="width:${pct}%"></div></div>
          <div class="tp-meta muted">${time}${job.elements ? ` · ${fmt(job.elements)} Elemente` : ''}</div>
        </div><button class="btn" id="t-cancel">Abbrechen</button>`;
    }
    let h = mesh ? `<button class="btn primary" id="t-run" ${canRun ? '' : 'disabled'}>⚙️ Optimieren (CalculiX + beso + Glätten)</button>` : '';
    // Fehler auch hier zeigen – oben im Panel sieht man sie nicht, wenn man unten beim Knopf ist
    if (msg && msgLevel === 'error') h += `<div class="issue error">${msg}</div>`;
    if (mesh && !canRun && !notReady) h += `<p class="muted">${hasFixed ? '' : 'Es fehlt noch ein Lager. '}${hasLoad ? '' : 'Es fehlt noch eine Kraft.'}</p>`;
    const r = job?.result as Record<string, number | string> | null | undefined;
    if (result && r) {
      h += `<div class="issue ok">Fertig nach ${r.iterations} Iterationen: ${fmt(Number(r.resultElements))} von ${fmt(Number(r.elements))} Elementen bleiben (${esc(String(r.material))}). Mit „Vorher / Nachher“ vergleichen, dann herunterladen oder übernehmen und unter <a href="#repair">Prüfen</a> kontrollieren.</div>`;
      const got = Number(r.achievedMass), want = Number(r.massRatio);
      if (got && want && got > want + 0.05) h += `<div class="issue warn">Die Zielmasse von ${fmt(want * 100)} % wurde nicht erreicht (übrig: ${fmt(got * 100)} %). Leichter ginge es nur, wenn die zulässige Spannung im Werkstoff überschritten würde. Kraft verringern oder einen festeren Werkstoff wählen.</div>`;
    }
    return h;
  }

  function panel() {
    const m = store.model;
    const toolbarOff = !result;
    (q('#t-view') as HTMLButtonElement).disabled = toolbarOff;
    (q('#t-apply') as HTMLButtonElement).disabled = toolbarOff;
    (q('#t-stl') as HTMLButtonElement).disabled = toolbarOff;
    (q('#t-3mf') as HTMLButtonElement).disabled = toolbarOff;
    root.querySelectorAll<HTMLButtonElement>('#t-mode button').forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    if (!m || !mesh) {
      q('#t-panel').innerHTML = `<h3>Topologie-Optimierung</h3>${msg ? `<div class="issue ${msgLevel}">${msg}</div>` : ''}<p class="muted">Für Funktionsteile: Du markierst, wo das Teil befestigt ist, wo Kräfte angreifen und was auf jeden Fall bleiben muss. Der Server rechnet mit <b>CalculiX</b> und <b>beso</b>, welches Material wirklich trägt, entfernt den Rest und liefert eine geglättete, druckbare STL.</p>${statusHtml(false, false, false, false)}`;
      bind();
      return;
    }
    const notReady = !m.report.watertight && !m.repaired;
    const nFixed = count((v) => v === FIXED), nKeep = count((v) => v === KEEP);
    const nLoad = loads.map((_l, i) => count((v) => v === LOAD0 + i));
    const canRun = !notReady && nFixed > 0 && nLoad.some((n) => n > 0) && !busy();
    q('#t-panel').innerHTML = `
      <h3>${esc(m.name)}</h3>
      ${notReady ? '<div class="issue error">Das Modell ist nicht wasserdicht. Bitte erst unter <a href="#repair">Prüfen &amp; Reparieren</a> reparieren – sonst lässt es sich nicht vernetzen.</div>' : ''}
      ${msg ? `<div class="issue ${msgLevel}">${msg}</div>` : ''}
      <h4>1. Markieren</h4>
      ${proposals === null
        ? '<button class="btn" id="t-detect">🪄 Flächen automatisch erkennen</button>'
        : proposals.length
          ? `<label class="inline"><b>Vorschlag</b><select id="t-auto" style="max-width:100%;min-width:0;flex:1"><option value="-1">– wählen –</option>${proposals.map((p, i) => `<option value="${i}" ${i === chosen ? 'selected' : ''}>${i + 1}. ${esc(p.label)}</option>`).join('')}</select></label>`
          : '<p class="muted">Keine Bohrungen oder Auflageflächen erkannt – bitte von Hand markieren.</p>'}
      ${chosen >= 0 && proposals?.[chosen] ? `<p class="muted small">${esc(proposals[chosen].why)} Bohrungen, die weder Lager noch Kraft sind, bleiben erhalten.</p><p class="muted small"><b>Automatischer Vorschlag, kein geprüftes Ergebnis.</b> Lager, Kraft, Richtung und Betrag bitte selbst kontrollieren. Teile nicht ohne eigene Prüfung für sicherheitsrelevante Zwecke verwenden.</p>` : ''}
      <p class="muted">Oder von Hand: Modus oben wählen und auf Flächen klicken. <b>Umschalt</b>+Klick entfernt, <b>Alt</b>+Klick wählt nur ein Dreieck.</p>
      <label class="inline"><b>Auswahl</b><select id="t-pick">
        <option value="angle" ${pick === 'angle' ? 'selected' : ''}>ebene Fläche</option>
        <option value="smooth" ${pick === 'smooth' ? 'selected' : ''}>gewölbte Fläche bis zur Kante (z. B. Bohrung)</option>
        <option value="brush" ${pick === 'brush' ? 'selected' : ''}>Pinsel (Radius)</option></select></label>
      ${pick === 'brush' ? `<label class="inline"><b>Radius</b><input type="number" id="t-rad" min="1" max="100" value="${radius}"><span class="muted">mm</span></label>` : `<label class="inline"><b>Winkel</b><input type="number" id="t-deg" min="1" max="89" value="${deg}"><span class="muted">°</span></label>`}
      <div class="zone"><label class="zname">🔵 Lager (fest eingespannt)</label><span class="muted">${nFixed ? `${fmt(nFixed)} Dreiecke` : 'noch nichts markiert – z. B. Schraubenlöcher oder Auflagefläche'}</span>${nFixed ? '<button class="btn" data-clear="fixed">Lager löschen</button>' : ''}</div>
      ${loads.map((ld, i) => `<div class="zone ${i === activeLoad ? '' : 'off'}">
        <label class="zname"><input type="radio" name="t-load" data-act="${i}" ${i === activeLoad ? 'checked' : ''}> 🔴 Kraft ${i + 1}</label>
        <span class="muted">${nLoad[i] ? `${fmt(nLoad[i])} Dreiecke` : 'Kraft-Modus wählen und Fläche anklicken'}</span>
        <label>Betrag <input type="number" min="1" max="1000000" step="10" value="${ld.newton}" data-ln="${i}"> N <span class="muted">(10 N ≈ 1 kg)</span></label>
        <label>Richtung <select data-ld="${i}">${DIRS.map(([v, l]) => `<option value="${v}" ${v === ld.dir ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${loads.length > 1 || nLoad[i] ? `<button class="btn" data-del="${i}">Kraft entfernen</button>` : ''}
      </div>`).join('')}
      <button class="btn" id="t-addload">+ weitere Kraft</button>
      <div class="zone"><label class="zname">🟢 Bleibt erhalten</label><span class="muted">${nKeep ? `${fmt(nKeep)} Dreiecke` : 'optional – z. B. Sichtflächen, Gewinde, Passungen'}</span>${nKeep ? '<button class="btn" data-clear="keep">Erhalten löschen</button>' : ''}</div>
      <p class="muted">Lager- und Kraftflächen bleiben automatisch erhalten, ebenso eine Schicht Material darunter.</p>
      <h4>2. Einstellungen</h4>
      <label class="inline"><b>Werkstoff</b><select id="t-mat">${MATERIALS.map(([v, l]) => `<option value="${v}" ${v === params.material ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="inline"><b>Zielmasse</b><input type="range" id="t-mass" min="15" max="80" step="5" value="${params.massRatio}"><b>${params.massRatio} %</b></label>
      <label class="inline"><b>Auflösung</b><select id="t-res"><option value="grob" ${params.resolution === 'grob' ? 'selected' : ''}>grob (empfohlen, ~5–15 min)</option><option value="mittel" ${params.resolution === 'mittel' ? 'selected' : ''}>mittel (~20–60 min, viel Speicher)</option><option value="fein" ${params.resolution === 'fein' ? 'selected' : ''}>fein (über 1 h, nur kleine Teile)</option></select></label>
      <label class="inline"><b>Glättung</b><input type="range" id="t-smooth" min="0" max="60" step="5" value="${params.smooth}"><b>${params.smooth}</b></label>
      <h4>3. Optimieren</h4>
      ${statusHtml(canRun, nFixed > 0, nLoad.some((n) => n > 0), notReady)}
      <p class="muted small">Datenschutz: Beim Optimieren wird das Modell mit deinen Markierungen an den koschi-tester.de-Server übertragen, nur für diese Berechnung genutzt und nach dem Abholen, spätestens nach einer Stunde gelöscht. Sonst bleibt KoschiPrint komplett im Browser.</p>
      <h4>Hinweise</h4>
      <ul class="log">
        <li>Das Ergebnis ist ein Vorschlag, kein Festigkeitsnachweis, und wird ohne Gewähr geliefert (vereinfachtes Rechenmodell, Annahmen zum Werkstoff und zur Druckqualität). Bei sicherheitsrelevanten Teilen (z. B. tragende Halter, Fahrzeug- und Kletterteile) selbst nachrechnen und testen; die Nutzung erfolgt auf eigene Verantwortung.</li>
        <li>FDM-Teile sind in Schichtrichtung (Z) deutlich schwächer. Das Teil so ausrichten, dass die Hauptlast nicht die Schichten auseinanderzieht.</li>
        <li>Pfeile zeigen die Richtung der Kräfte. Die Lagerflächen werden in alle Richtungen festgehalten.</li>
      </ul>`;
    bind();
  }

  /** Vorschlag übernehmen: ersetzt alle Markierungen und setzt eine Kraft mit der vorgeschlagenen Richtung. */
  function applyProposal(i: number) {
    const p = proposals?.[i];
    chosen = p ? i : -1;
    if (p) {
      tag.fill(0);
      for (const t of p.keep) tag[t] = KEEP;
      for (const t of p.fixed) tag[t] = FIXED;
      loads = [{ id: nextLoad++, newton: loads[0]?.newton ?? 100, dir: p.dir }]; activeLoad = 0;
      for (const t of p.load) tag[t] = LOAD0;
      rings = { fixed: p.fixedRings, load: p.loadRings };
      say(`Vorschlag ${i + 1} übernommen. Markierungen lassen sich wie gewohnt von Hand ändern.`);
    }
    repaint(); panel();
  }

  function bind() {
    const on = (s: string, ev: string, f: (el: HTMLInputElement) => void) => root.querySelectorAll<HTMLInputElement>(s).forEach((el) => el.addEventListener(ev, () => f(el)));
    on('#t-detect', 'click', () => { if (!mesh) return; proposals = propose(mesh); if (proposals.length) applyProposal(0); else panel(); });
    on('#t-auto', 'change', (el) => applyProposal(+el.value));
    on('#t-pick', 'change', (el) => { pick = el.value as typeof pick; panel(); });
    on('#t-deg', 'change', (el) => { deg = Math.min(89, Math.max(1, +el.value || 15)); });
    on('#t-rad', 'change', (el) => { radius = Math.max(1, +el.value || 6); });
    on('[data-clear]', 'click', (el) => { rings = null; const v = el.dataset.clear === 'fixed' ? FIXED : KEEP; tag.forEach((x, i) => { if (x === v) tag[i] = 0; }); repaint(); panel(); });
    on('[data-act]', 'change', (el) => { activeLoad = +el.dataset.act!; mode = 'load'; repaint(); panel(); });
    on('[data-ln]', 'change', (el) => { loads[+el.dataset.ln!].newton = Math.max(1, Math.min(1e6, +el.value || 1)); repaint(); });
    on('[data-ld]', 'change', (el) => { loads[+el.dataset.ld!].dir = el.value as Dir; repaint(); });
    on('[data-del]', 'click', (el) => {
      const i = +el.dataset.del!;
      tag.forEach((x, t) => { if (x === LOAD0 + i) tag[t] = 0; else if (x > LOAD0 + i) tag[t] = x - 1; });
      loads.splice(i, 1);
      if (!loads.length) loads.push({ id: nextLoad++, newton: 100, dir: 'normal' });
      activeLoad = Math.min(activeLoad, loads.length - 1);
      repaint(); panel();
    });
    on('#t-addload', 'click', () => { loads.push({ id: nextLoad++, newton: 100, dir: 'normal' }); activeLoad = loads.length - 1; mode = 'load'; repaint(); panel(); });
    on('#t-mat', 'change', (el) => { params.material = el.value; });
    on('#t-mass', 'input', (el) => { params.massRatio = +el.value; (el.nextElementSibling as HTMLElement).textContent = `${el.value} %`; });
    on('#t-res', 'change', (el) => { params.resolution = el.value; });
    on('#t-smooth', 'input', (el) => { params.smooth = +el.value; (el.nextElementSibling as HTMLElement).textContent = el.value; });
    on('#t-run', 'click', () => void start());
    on('#t-cancel', 'click', () => void cancel());
  }

  async function api(path: string, init?: RequestInit): Promise<Response> {
    return fetch(API + path, { credentials: 'same-origin', ...init });
  }

  async function errorText(r: Response) {
    if (r.status === 401) return 'Bitte bei koschi-tester.de anmelden – die Optimierung läuft auf dem Server und braucht ein Konto.';
    if (r.status === 404 || r.status === 502 || r.status === 503 || r.status === 504) return `Der Optimierungsdienst auf dem Server ist gerade nicht erreichbar (Fehler ${r.status}). Bitte später noch einmal versuchen.`;
    try { return esc(String((await r.json()).error ?? `Fehler ${r.status}`)); } catch { return `Der Server antwortet nicht richtig (Fehler ${r.status}).`; }
  }

  async function start() {
    if (!mesh || busy()) return;
    const stl = toBinarySTL(mesh);
    let bin = '';
    for (let i = 0; i < stl.length; i += 0x8000) bin += String.fromCharCode(...stl.subarray(i, i + 0x8000));
    const marks = {
      keep: [] as number[], fixed: [] as number[],
      loads: loads.map((_l, i) => ({ tris: [] as number[], force: loadVector(i) })),
    };
    tag.forEach((v, t) => { if (v === KEEP) marks.keep.push(t); else if (v === FIXED) marks.fixed.push(t); else if (v >= LOAD0) marks.loads[v - LOAD0].tris.push(t); });
    // Ringe nur, solange die Markierung des Vorschlags unverändert ist (eine Kraft, Lager/Kraft vorhanden)
    const withRings = rings && loads.length === 1 && marks.fixed.length && marks.loads[0].tris.length;
    marks.loads = marks.loads.filter((l) => l.tris.length);
    if (withRings) { Object.assign(marks, { fixedRings: rings!.fixed }); Object.assign(marks.loads[0], { rings: rings!.load }); }
    result = null; showResult = false;
    say('');
    try {
      const r = await api('/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stl: btoa(bin), marks, params: { ...params, massRatio: params.massRatio / 100 } }) });
      if (!r.ok) { say(await errorText(r), 'error'); panel(); return; }
      job = await r.json();
      timing = { start: Date.now() }; jobTarget = params.massRatio;
      remember(job!.id);
      panel();
      schedule();
    } catch {
      say('Der Optimierungs-Dienst ist gerade nicht erreichbar.', 'error');
      panel();
    }
  }

  function schedule() { clearTimeout(poll); poll = window.setTimeout(() => void refreshJob(), 2000); }

  async function refreshJob() {
    if (!job) return;
    try {
      const r = await api(`/jobs/${job.id}`);
      if (!r.ok) { say(await errorText(r), 'error'); job = null; remember(null); panel(); return; }
      job = await r.json();
      // Fortschritt: Zeitpunkte der Iterationen merken (für die Restzeit)
      const now = Date.now();
      if (!timing) { timing = { start: now }; jobTarget = params.massRatio; }
      const it = job!.iteration ?? 0;
      if (it > 0) { if (!timing.firstIt) timing.firstIt = { it, t: now }; if (!timing.lastIt || it > timing.lastIt.it) timing.lastIt = { it, t: now }; }
    } catch { schedule(); return; }
    if (job!.state === 'done') {
      const r = await api(`/jobs/${job!.id}/result.stl`);
      if (r.ok) {
        result = weld(parseSTL(await r.arrayBuffer()));
        showResult = true;
        say('');
        render3d(false);
      } else say(await errorText(r), 'error');
      void api(`/jobs/${job!.id}`, { method: 'DELETE' }); // Datenschutz: sofort auf dem Server löschen
      remember(null);
    } else if (job!.state === 'error') {
      say(esc(job!.message || 'Die Optimierung ist fehlgeschlagen.'), 'error');
      remember(null);
    } else schedule();
    panel();
  }

  async function cancel() {
    if (!job) return;
    clearTimeout(poll);
    try { await api(`/jobs/${job.id}`, { method: 'DELETE' }); } catch { /* egal */ }
    job = null;
    remember(null);
    say('Abgebrochen.', 'warn');
    panel();
  }

  root.querySelectorAll<HTMLButtonElement>('#t-mode button').forEach((b) => (b.onclick = () => { mode = b.dataset.m as Mode; if (showResult) { showResult = false; render3d(false); } else repaint(); panel(); }));
  q('#t-view').onclick = () => { showResult = !showResult; render3d(false); };
  const base = () => (store.model?.name ?? 'teil').replace(/\.[^.]+$/, '') + '_optimiert';
  q('#t-stl').onclick = () => { if (result) download(toBinarySTL(result), base() + '.stl', 'model/stl'); };
  q('#t-3mf').onclick = () => { if (result) download(to3MF(result, base()), base() + '.3mf'); };
  q('#t-apply').onclick = () => {
    if (!result || !store.model) return;
    store.setModel({ index: store.model.index, name: base(), mesh: result, report: analyze(result), repaired: true });
  };

  return {
    refresh() {
      // Nach Neuladen der Seite: laufenden Auftrag dieser Sitzung weiter verfolgen
      if (!job) { let id: string | null = null; try { id = sessionStorage.getItem(JOB_KEY); } catch { /* egal */ } if (id) { job = { id, state: 'queued', position: 0, step: 'Verbinde …', iteration: 0, mass: null, elements: null, message: '', result: null }; void refreshJob(); } }
      if (store.model !== lastModel) {
        const ownResult = result && store.model?.mesh === result;
        lastModel = store.model;
        if (!ownResult) { loadModel(); render3d(true); }
      } else render3d(false);
      panel();
    },
  };
}
