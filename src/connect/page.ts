import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { CONNS, applyAll, placedBody, splitWithPins, basePlate, PLATE_DEFAULT, PLATE_JOINS, joinText, type ConnDef, type Placed, type SplitOpts, type PlateOpts } from './connectors';
import { manifold, toIndexed, gcScope } from '../wasm';
import { mergeMeshes } from '../io/parse';
import { Viewer } from '../viewer';
import { store } from '../state';
import { toBinarySTL, to3MF, to3MFMulti } from '../io/export';
import { download } from '../io/project3mf';
import type { IndexedMesh } from '../mesh/types';

const fmt = (n: number, d = 1) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Modul „Verbindungen einsetzen“: Taschen, Steck- und Klickverbinder ins eigene Modell setzen oder Modell mit Passstiften teilen. */
export function mountConnect(root: HTMLElement) {
  let tab: 'place' | 'split' | 'plate' = 'place';
  let kind: ConnDef = CONNS.find((c) => c.id === 'magnet') ?? CONNS[0];
  const plateO: PlateOpts = { ...PLATE_DEFAULT };
  const DIRS: [string, [number, number, number]][] = [['nach oben (+Z)', [0, 0, 1]], ['nach unten (−Z)', [0, 0, -1]], ['nach rechts (+X)', [1, 0, 0]], ['nach links (−X)', [-1, 0, 0]], ['nach hinten (+Y)', [0, 1, 0]], ['nach vorne (−Y)', [0, -1, 0]]];
  const manual = { pos: [0, 0, 0] as [number, number, number], dir: 0 };
  let manualOpen = false;
  /** Ergebnis aus „Elemente einsetzen“ – Bodenplatte und Teilen bauen darauf auf. */
  let placedOut: Manifold | null = null;
  const vals: Record<string, Record<string, number>> = {};
  let placed: Placed[] = [];
  let nextId = 1;
  let base: Manifold | null = null;
  let baseFor: IndexedMesh | null = null;
  let result: IndexedMesh | null = null;
  let resultName = 'modell';
  let info = '';
  let err = '';
  let seq = 0;
  const split: SplitOpts = { axis: 2, pct: 50, n: 2, d: 5, depth: 6, c: 0.15 };
  let splitParts: IndexedMesh[] = [];

  root.innerHTML = `
    <div class="toolbar">
      <div class="seg tabs" style="margin-top:0"><button data-tab="place">Elemente einsetzen</button><button data-tab="split">Teilen mit Passstiften</button><button data-tab="plate">Bodenplatte</button></div>
      <span class="spacer"></span>
      <button id="c-stl" class="btn" disabled>STL</button><button id="c-3mf" class="btn primary" disabled>3MF herunterladen</button>
    </div>
    <div class="work">
      <div id="c-viewer" class="viewer"><div id="c-busy" class="busy" hidden><div class="spinner"></div><span>Berechne …</span></div></div>
      <div id="c-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#c-viewer'));
  const p = (d: ConnDef = kind) => (vals[d.id] ??= Object.fromEntries(d.params.map((x) => [x.key, x.def])));

  async function getBase(w: ManifoldToplevel): Promise<Manifold> {
    const m = store.model!;
    if (base && baseFor === m.mesh) return base;
    const mesh = new w.Mesh({ numProp: 3, vertProperties: m.mesh.positions, triVerts: m.mesh.indices });
    mesh.merge();
    const b = new w.Manifold(mesh);
    if (base) { try { base.delete(); } catch { /* frei */ } }
    if (placedOut) { try { placedOut.delete(); } catch { /* frei */ } placedOut = null; }
    if (b.status() !== 'NoError') throw new Error('Das Modell ist nicht geschlossen. Bitte zuerst unter „Prüfen & Reparieren“ reparieren.');
    base = b; baseFor = m.mesh; resultName = m.name.replace(/\.[^.]+$/, '');
    placed = []; splitParts = []; placedOut = null;
    return b;
  }

  async function compute(recenter = false) {
    const my = ++seq;
    if (!store.model) { panel(); return; }
    q('#c-busy').hidden = false; err = '';
    const w0 = await manifold();
    const gc = gcScope(w0);
    try {
      const w = w0;
      const b = await getBase(w);
      if (my !== seq) throw new Error('__abgelöst__');
      if (tab === 'place') {
        const out = placed.length ? applyAll(w, b, placed) : b;
        if (out.status() !== 'NoError' || out.isEmpty()) throw new Error('Boolesche Operation fehlgeschlagen – Element etwas verschieben.');
        result = toIndexed(out);
        const bb = out.boundingBox();
        info = `${fmt(bb.max[0] - bb.min[0])} × ${fmt(bb.max[1] - bb.min[1])} × ${fmt(bb.max[2] - bb.min[2])} mm · ${fmt(out.volume() / 1000)} cm³ · ${placed.length} Element(e)`;
        viewer.show(result, undefined, undefined, recenter);
        const cuts = placed.filter((e) => CONNS.find((c) => c.id === e.kind)?.op === 'cut').map((e) => toIndexed(placedBody(w, e)));
        if (cuts.length) viewer.addOverlay(cuts, 0x3d9bff, 0.35);
        splitParts = [];
        if (placedOut && placedOut !== out) { try { placedOut.delete(); } catch { /* frei */ } }
        placedOut = placed.length ? gc.keep(out) : null;
      } else if (tab === 'plate') {
        const r = basePlate(w, placedOut ?? b, plateO);
        splitParts = [toIndexed(r.model), toIndexed(r.plate)];
        result = mergeMeshes(splitParts);
        info = `Modell mit Hohlraum ${fmt(plateO.cavity, 0)} mm + Bodenplatte ${fmt(plateO.t, 1)} mm mit ${PLATE_JOINS.find((j) => j.id === (plateO.join ?? 'snap'))!.name}${r.hooks ? ` (${r.hooks})` : ''}${placedOut ? ' · inkl. eingesetzter Elemente' : ''}`;
        err = r.warn ?? '';
        viewer.show(result, undefined, undefined, true);
      } else {
        const r = splitWithPins(w, placedOut ?? b, split);
        splitParts = [...r.parts, ...(r.pins ? [r.pins] : [])].map((m) => toIndexed(m));
        result = mergeMeshes(splitParts);
        info = `${r.parts.length} Teile${r.pinCount ? ` + ${r.pinCount} Passstift${r.pinCount > 1 ? 'e' : ''} (Ø ${fmt(split.d)} × ${fmt(2 * split.depth - 0.6)} mm)` : ''}`;
        err = r.warn ?? '';
        viewer.show(result, undefined, undefined, true);
      }
      q<HTMLButtonElement>('#c-stl').disabled = q<HTMLButtonElement>('#c-3mf').disabled = false;
    } catch (e) {
      if ((e as Error).message === '__abgelöst__') { gc.end(); return; }
      result = null; err = (e as Error).message ?? String(e);
      q<HTMLButtonElement>('#c-stl').disabled = q<HTMLButtonElement>('#c-3mf').disabled = true;
    }
    gc.end();
    if (my === seq) { q('#c-busy').hidden = true; panel(); }
  }

  const paramHtml = (list: { key: string; label: string; min: number; max: number; step: number; unit?: string; options?: string[] }[], v: Record<string, number>, attr: string) =>
    list.map((x) => x.options
      ? `<label class="inline"><b>${x.label}</b><select data-${attr}="${x.key}">${x.options.map((o, i) => `<option value="${x.min + i}" ${v[x.key] === x.min + i ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`
      : `<label class="inline"><b>${x.label}</b><input type="number" data-${attr}="${x.key}" min="${x.min}" max="${x.max}" step="${x.step}" value="${v[x.key]}">${x.unit ? `<span class="muted">${x.unit}</span>` : ''}</label>`).join('');

  function panel() {
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const P = q('#c-panel');
    if (!store.model) {
      P.innerHTML = `<h3>🔗 Verbindungen einsetzen</h3><div class="issue warn">Zuerst unter <a href="#repair">Prüfen &amp; Reparieren</a> ein Modell laden.</div>
        <p class="muted">Hier setzt du Magnet-Taschen, Gewindeeinsätze, Schraubenlöcher, Mutternfallen, Passstifte, Schwalbenschwänze, Schnapphaken und Bajonette direkt in dein Modell – oder teilst es mit Passstiften in zwei Hälften.</p>
        <p class="muted">Einzelne Verbinder ohne eigenes Modell gibt es unter <a href="#generator">Generatoren</a> (Schnapphaken, Klick-Stift, Schwalbenschwanz, Toleranztest).</p>`;
      return;
    }
    const msg = `${err ? `<div class="issue ${result ? 'warn' : 'error'}">${esc(err)}</div>` : ''}<p class="muted">${esc(info) || '…'}</p>`;
    if (tab === 'split') {
      P.innerHTML = `<h3>✂️ Teilen mit Passstiften</h3><p class="muted">Schneidet das Modell, bohrt passende Löcher in beide Schnittflächen und erzeugt die Stifte dazu. Ideal für Teile, die größer als das Druckbett sind.</p>
        ${paramHtml([{ key: 'axis', label: 'Schnitt quer zu', min: 0, max: 2, step: 1, options: ['X', 'Y', 'Z (waagerecht)'] }, { key: 'pct', label: 'Position', min: 5, max: 95, step: 1, unit: '%' }, { key: 'n', label: 'Anzahl Stifte', min: 0, max: 6, step: 1 }, { key: 'd', label: 'Stift-Ø', min: 2, max: 12, step: 0.5, unit: 'mm' }, { key: 'depth', label: 'Lochtiefe je Seite', min: 3, max: 20, step: 0.5, unit: 'mm' }, { key: 'c', label: 'Spiel je Seite', min: 0, max: 0.4, step: 0.05, unit: 'mm' }], split as unknown as Record<string, number>, 's')}
        <h4>Ergebnis</h4>${msg}
        <h4>Drucktipp</h4><p class="muted">Beide Hälften liegen mit der Schnittfläche auf dem Bett (bei waagerechtem Schnitt steht das Unterteil wie vorher). Stifte stehend mit 100 % Infill drucken – oder fertige Holzdübel/Stahlstifte mit gleichem Ø nehmen. Zum Kleben: Sekundenkleber oder 2K-Epoxid.</p>`;
      P.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-s]').forEach((el) => (el.onchange = () => { (split as unknown as Record<string, number>)[el.dataset.s!] = +el.value; compute(); }));
      return;
    }
    if (tab === 'plate') {
      const jn = plateO.join ?? 'snap';
      P.innerHTML = `<h3>🧱 Bodenplatte</h3><p class="muted">Höhlt den Fuß von unten aus (Platz für Kabel, Fassung, Schalter), setzt eine bündige Bodenplatte ein und schneidet die Aufnahmen für die Verbindung und einen Kabelausgang. Bereits eingesetzte Elemente (z. B. GU10-Fassung) werden übernommen.</p>
        <label class="inline"><b>Verbindung</b><select id="pl-join">${PLATE_JOINS.map((j) => `<option value="${j.id}" ${j.id === jn ? 'selected' : ''}>${j.icon} ${j.name}</option>`).join('')}</select></label>
        <p class="muted">${joinText(PLATE_JOINS.find((j) => j.id === jn)!)}</p>
        ${paramHtml([{ key: 't', label: 'Plattendicke', min: 2, max: 6, step: 0.5, unit: 'mm' }, { key: 'cavity', label: 'Hohlraum-Höhe', min: 8, max: 80, step: 1, unit: 'mm' }, { key: 'wall', label: 'Wandstärke am Fuß', min: 2.5, max: 10, step: 0.5, unit: 'mm' },
          ...(jn === 'lip' ? [] : [{ key: 'hooks', label: jn === 'snap' ? 'Anzahl Schnapphaken' : jn === 'screw' ? 'Anzahl Schrauben' : 'Anzahl Magnete', min: 0, max: 8, step: 1 }]), ...(jn === 'snap' ? [{ key: 'L', label: 'Hakenlänge', min: 6, max: 25, step: 1, unit: 'mm' }, { key: 'y', label: 'Hakentiefe', min: 0.4, max: 1.5, step: 0.1, unit: 'mm' }, { key: 'beta', label: 'Haltewinkel (90 = fest)', min: 35, max: 90, step: 5, unit: '°' }] : []),
          { key: 'cableD', label: 'Kabel-Ø', min: 3, max: 14, step: 0.5, unit: 'mm' }, { key: 'exit', label: 'Kabelausgang', min: 0, max: 3, step: 1, options: ['rechts', 'hinten', 'links', 'vorne'] }, { key: 'c', label: 'Spiel', min: 0.1, max: 0.6, step: 0.05, unit: 'mm' }], plateO as unknown as Record<string, number>, 's')}
        <h4>Ergebnis</h4>${msg}
        ${jn !== 'snap' ? '' : (() => { const eps = (1.5 * 2 * plateO.y) / (plateO.L * plateO.L) * 100; return `<div class="issue ${eps > 2.5 ? 'error' : eps > 1.5 ? 'warn' : 'ok'}">Dehnung der Haken ca. ${fmt(eps, 1)} % – PLA verträgt etwa 1,5 %, PETG 2,5 %.</div>`; })()}
        <h4>Drucktipp</h4><p class="muted">Platte flach mit den Haken nach oben drucken, PETG ist für die Haken besser als PLA. Haltewinkel 60–70° = lässt sich mit etwas Kraft wieder abziehen, 90° = bleibt fest. Den Fuß ohne Stützen im Hohlraum drucken (Brücke über den Hohlraum) oder im Slicer nur „Stützen auf der Druckplatte“ zulassen.</p>`;
      P.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-s]').forEach((el) => (el.onchange = () => { (plateO as unknown as Record<string, number>)[el.dataset.s!] = +el.value; compute(); }));
      q<HTMLSelectElement>('#pl-join').onchange = (e) => { plateO.join = (e.target as HTMLSelectElement).value as typeof plateO.join; plateO.wall = Math.max(plateO.wall, PLATE_JOINS.find((j) => j.id === plateO.join)!.minWall); compute(); };
      return;
    }
    const groups = [...new Set(CONNS.map((c) => c.group))];
    const mate = kind.mate ? CONNS.find((c) => c.id === kind.mate) : null;
    P.innerHTML = `<h3>🔗 Elemente einsetzen</h3>
      ${groups.map((g) => `<h4>${g}</h4><div class="chips">${CONNS.filter((c) => c.group === g).map((c) => `<button class="chip ${c.id === kind.id ? 'on' : ''}" data-kind="${c.id}" title="${esc(c.desc)}">${c.icon} ${c.name}</button>`).join('')}</div>`).join('')}
      <h4>${kind.icon} ${kind.name} <span class="muted">(${kind.op === 'cut' ? 'wird ausgeschnitten' : 'wird angesetzt'})</span></h4>
      <p class="muted">${kind.desc}</p>
      ${paramHtml(kind.params, p(), 'p')}
      <div class="issue ok">👉 Klicke auf die Modelloberfläche, um das Element dort zu setzen. Es steht senkrecht auf der angeklickten Fläche.</div>
      <details ${manualOpen ? 'open' : ''} id="c-man"><summary>Position genau eingeben</summary>
        <label class="inline"><b>X / Y / Z</b><input type="number" step="0.1" id="c-x" value="${manual.pos[0].toFixed(1)}" style="width:70px"><input type="number" step="0.1" id="c-y" value="${manual.pos[1].toFixed(1)}" style="width:70px"><input type="number" step="0.1" id="c-z" value="${manual.pos[2].toFixed(1)}" style="width:70px"></label>
        <label class="inline"><b>Richtung</b><select id="c-dir">${DIRS.map((d, i) => `<option value="${i}" ${i === manual.dir ? 'selected' : ''}>${d[0]}</option>`).join('')}</select><button class="btn" id="c-set">Setzen</button></label>
        <p class="muted">Ein Klick ins Modell füllt die Felder aus. Koordinaten wie im Slicer, bezogen auf das geladene Modell.</p></details>
      ${mate ? `<p class="muted">Gegenstück für das andere Teil: <a href="#" data-kind="${mate.id}">${mate.icon} ${mate.name}</a></p>` : ''}
      <p class="muted">${kind.tip}</p>
      <h4>Gesetzt (${placed.length})</h4>
      ${placed.length ? `<table class="stats">${placed.map((e) => { const d = CONNS.find((c) => c.id === e.kind)!; return `<tr><td>${d.icon} ${d.name}</td><td class="muted">${e.pos.map((v) => fmt(v)).join(' / ')}</td><td><button class="btn" data-undo="${e.id}">✕</button></td></tr>`; }).join('')}</table>
        <button class="btn" id="c-clear">Alle entfernen</button>` : '<p class="muted">Noch nichts gesetzt.</p>'}
      <h4>Ergebnis</h4>${msg}`;
    P.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) => (b.onclick = (ev) => { ev.preventDefault(); kind = CONNS.find((c) => c.id === b.dataset.kind)!; panel(); }));
    P.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-p]').forEach((el) => (el.onchange = () => { const x = kind.params.find((k) => k.key === el.dataset.p)!; p()[x.key] = Math.min(x.max, Math.max(x.min, +el.value)); }));
    P.querySelectorAll<HTMLButtonElement>('[data-undo]').forEach((b) => (b.onclick = () => { placed = placed.filter((e) => e.id !== +b.dataset.undo!); compute(); }));
    (P.querySelector('#c-man') as HTMLDetailsElement).ontoggle = (e) => (manualOpen = (e.target as HTMLDetailsElement).open);
    q('#c-set').onclick = () => {
      manual.pos = [+q<HTMLInputElement>('#c-x').value, +q<HTMLInputElement>('#c-y').value, +q<HTMLInputElement>('#c-z').value];
      manual.dir = +q<HTMLSelectElement>('#c-dir').value;
      placed.push({ id: nextId++, kind: kind.id, p: { ...p() }, pos: [...manual.pos] as [number, number, number], n: [...DIRS[manual.dir][1]] as [number, number, number] });
      compute();
    };
    const clr = P.querySelector<HTMLButtonElement>('#c-clear');
    if (clr) clr.onclick = () => { placed = []; placedOut = null; compute(); };
  }

  viewer.onPick((pos, n) => {
    if (tab !== 'place' || !store.model) return;
    manual.pos = pos;
    const best = DIRS.reduce((bi, d, i) => (d[1][0] * n[0] + d[1][1] * n[1] + d[1][2] * n[2] > DIRS[bi][1][0] * n[0] + DIRS[bi][1][1] * n[1] + DIRS[bi][1][2] * n[2] ? i : bi), 0);
    manual.dir = best;
    placed.push({ id: nextId++, kind: kind.id, p: { ...p() }, pos, n });
    compute();
  });

  root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab as typeof tab; compute(true); }));
  const fname = (ext: string) => `${resultName}-${tab === 'split' ? 'geteilt' : tab === 'plate' ? 'bodenplatte' : 'verbinder'}.${ext}`;
  q('#c-stl').onclick = () => result && download(toBinarySTL(result), fname('stl'), 'model/stl');
  q('#c-3mf').onclick = () => {
    if (!result) return;
    const names = tab === 'plate' ? [resultName, 'Bodenplatte'] : [`${resultName} unten`, `${resultName} oben`, 'Passstifte'];
    download(splitParts.length > 1 && tab !== 'place' ? to3MFMulti(splitParts.map((mesh, i) => ({ mesh, name: names[i] ?? `Teil ${i + 1}` }))) : to3MF(result, resultName), fname('3mf'));
  };

  let started = false, lastModel: IndexedMesh | null = null;
  return {
    refresh() {
      viewer.setPlate(store.printer.type === 'FDM' ? store.printer.volume : [256, 256, 256]);
      if (store.model?.mesh !== lastModel || !started) { started = true; lastModel = store.model?.mesh ?? null; compute(true); }
      else if (result) viewer.show(result, undefined, undefined, false);
    },
    /** für Tests */
    _parts: () => splitParts,
  };
}
