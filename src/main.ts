import { MATERIALS, materialCheck, density } from './filament/data';
import { scaleAbout, clipBack } from './mesh/xform';
import { Viewer } from './viewer';

import { MODULES, MENU_GROUPS } from './modules';
import { issues } from './mesh/analyze';
import type { IndexedMesh, MeshReport } from './mesh/types';
import { store, printerOptions } from './state';
import { wallThickness, type Thickness } from './mesh/thickness';
const escH = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const myMat = () => MATERIALS.find((m) => m.id === store.materialId) ?? null;
const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });

// ---------- Menü ----------
const menu = $('menu');
const byId = new Map(MODULES.map((m) => [m.id, m]));
const grouped = new Set(MENU_GROUPS.flatMap((g) => g.ids));
const groups = [...MENU_GROUPS, { title: 'Weitere', ids: MODULES.filter((m) => !grouped.has(m.id)).map((m) => m.id) }].filter((g) => g.ids.length);
for (const g of groups) {
  const h = document.createElement('div');
  h.className = 'nav-group';
  h.textContent = g.title;
  menu.appendChild(h);
  for (const id of g.ids) {
    const m = byId.get(id);
    if (!m) continue;
    const a = document.createElement('a');
    a.href = '#' + m.id;
    a.innerHTML = `<span>${m.icon}</span>${m.title}${m.ready ? '' : '<em>bald</em>'}`;
    menu.appendChild(a);
  }
}
// Handy: Menü über ☰ ein- und ausklappen
$('nav-toggle').onclick = () => document.body.classList.toggle('nav-open');
// ---------- Eigenes Material (gilt in allen Modulen) ----------
function renderMyMat() {
  const sel = $<HTMLSelectElement>('my-mat');
  const kind = store.printer.type;
  const cur = MATERIALS.find((m) => m.id === store.materialId);
  sel.innerHTML = `<option value="">Empfehlung verwenden</option>` + MATERIALS.filter((m) => m.kind === kind || m.id === cur?.id).map((m) => `<option value="${m.id}" ${m.id === cur?.id ? 'selected' : ''}>${m.name}</option>`).join('');
  const warn = cur ? materialCheck(cur, { printer: store.printer }) : [];
  $('my-mat-note').innerHTML = cur ? (warn.length ? warn.map((w) => `<span style="color:var(--${w.level === 'error' ? 'err' : 'warn'})">⚠ ${w.text}</span>`).join('<br>') : 'Wird in allen Modulen genutzt. Passt etwas nicht, kommt dort ein Hinweis.') : 'Module schlagen selbst ein passendes Material vor.';
}
$<HTMLSelectElement>('my-mat').onchange = (e) => store.setMaterial((e.target as HTMLSelectElement).value || null);
store.on(renderMyMat);
renderMyMat();
// ---------- Seiten: erst beim ersten Öffnen laden und aufbauen ----------
// Jede Seite hat eine eigene 3D-Ansicht (WebGL). Browser erlauben nur ~16 gleichzeitig,
// darum wird eine Seite erst gebaut, wenn sie zum ersten Mal geöffnet wird; ihr Code wird dann nachgeladen.
interface Page { refresh?: () => void; apply?: (c: never) => void }
type Loader = (root: HTMLElement) => Promise<Page>;
const LOADERS: Record<string, Loader> = {
  purpose: (r) => import('./purpose/page').then((m) => m.mountPurpose(r)),
  filament: (r) => import('./filament/page').then((m) => m.mountFilament(r, () => (location.hash = '#purpose'))),
  support: (r) => import('./supports/page').then((m) => m.mountSupports(r)),
  infill: (r) => import('./infill/page').then((m) => m.mountInfill(r)),
  klipper: (r) => import('./klipper/page').then((m) => m.mountKlipper(r)),
  builder: (r) => import('./builder/page').then((m) => m.mountBuilder(r, async (c) => {
    const k = (await pageOf('klipper')) as { apply: (c: unknown) => void; refresh: () => void };
    k.apply(c); if (location.hash === '#klipper') k.refresh(); else location.hash = '#klipper';
  })),
  generator: (r) => import('./generator/page').then((m) => m.mountGenerator(r)),
  slice: (r) => import('./slice/page').then((m) => m.mountSlice(r)),
  connect: (r) => import('./connect/page').then((m) => m.mountConnect(r)),
  lamp: (r) => import('./lamp/page').then((m) => m.mountLamp(r)),
  lampgen: (r) => import('./lamp/designer').then((m) => m.mountLampDesigner(r)),
  litho: (r) => import('./litho/page').then((m) => m.mountLitho(r)),
  shadow: (r) => import('./shadow/page').then((m) => m.mountShadow(r)),
  relief: (r) => import('./relief/page').then((m) => m.mountRelief(r)),
  edit: (r) => import('./edit/page').then((m) => m.mountEdit(r)),
  topo: (r) => import('./topo/page').then((m) => m.mountTopo(r)),
  reverse: (r) => import('./reverse/page').then((m) => m.mountReverse(r)),
  library: (r) => import('./library/page').then((m) => m.mountLibrary(r, (f) => { location.hash = '#repair'; loadFile(f); })),
  ai3d: (r) => import('./ai3d/page').then((m) => m.mountAi3d(r, (f) => { location.hash = '#repair'; loadFile(f); })),
  tools: (r) => import('./tools/page').then((m) => { m.mountTools(r); return {}; }),
};
const mounted = new Map<string, Promise<Page>>();
function pageOf(id: string): Promise<Page> {
  let p = mounted.get(id);
  if (!p) {
    busy('Seite laden …');
    p = LOADERS[id]($('page-' + id)).finally(() => busy());
    p.catch((e) => { mounted.delete(id); $('page-' + id).innerHTML = `<div class="issue error">Seite konnte nicht geladen werden (${escH(String(e?.message ?? e))}). Bitte neu laden.</div>`; });
    mounted.set(id, p);
  }
  return p;
}
/** Seite neu zeichnen, aber nur wenn sie schon aufgebaut ist */
const refreshIfMounted = (id: string) => mounted.get(id)?.then((pg) => pg.refresh?.()).catch(() => {});

let currentPage = '';
const PAGES = ['repair', ...Object.keys(LOADERS)];
function route() {
  const id = location.hash.slice(1) || 'repair';
  const mod = MODULES.find((m) => m.id === id) ?? MODULES[0];
  currentPage = mod.id;
  menu.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + mod.id));
  document.body.classList.remove('nav-open');
  $('nav-current').textContent = `${mod.icon} ${mod.title}`;
  for (const p of PAGES) $('page-' + p).hidden = mod.id !== p;
  const soon = $('page-soon');
  soon.hidden = PAGES.includes(mod.id);
  if (LOADERS[mod.id]) {
    const want = mod.id;
    pageOf(want).then((pg) => { if (currentPage === want) requestAnimationFrame(() => pg.refresh?.()); }).catch(() => {});
  }
  if (mod.id === 'repair') { printerSel.innerHTML = printerOptions(store.printer.id); viewer.setPlate(store.printer.volume); renderPanel(); }
  if (!mod.ready) soon.innerHTML = `<div class="soon"><div class="big">${mod.icon}</div><h2>${mod.title}</h2><p>${mod.desc}</p><h4>Geplant</h4><ul>${mod.plan.map((p) => `<li>${p}</li>`).join('')}</ul><p class="muted">Dieses Modul ist in Arbeit.</p></div>`;
}
addEventListener('hashchange', route);

// ---------- Drucker ----------
const printerSel = $<HTMLSelectElement>('printer');
printerSel.innerHTML = printerOptions(store.printer.id);
const viewer = new Viewer($('viewer'));
const printer = () => store.printer;
printerSel.onchange = () => { store.setPrinter(printerSel.value); viewer.setPlate(printer().volume); renderPanel(); };
viewer.setPlate(printer().volume);
// Seiten, die mit dem gemeinsamen Modell arbeiten, zeichnen sich bei Änderungen neu
const MODEL_PAGES = ['purpose', 'support', 'infill', 'lamp', 'edit', 'topo', 'connect', 'slice', 'reverse'];
let lastModel = store.model;
store.on(() => {
  const changed = store.model !== lastModel; lastModel = store.model;
  $('nav-model-name').textContent = store.model ? store.model.name : 'keins geladen';
  $('nav-model-name').title = store.model ? `${store.model.name}${store.model.repaired ? ' (repariert/bearbeitet)' : ''}` : '';
  if (['purpose', 'support', 'infill', 'lamp'].includes(currentPage) || (changed && MODEL_PAGES.includes(currentPage))) refreshIfMounted(currentPage);
  if (currentPage === 'repair' && objects[current]) renderPanel();
  adoptForeignModel();
});

/**
 * Ein anderes Modul hat ein neues Modell übernommen (Topologie, Lampenbau, Editor …): auch „Prüfen & Reparieren“
 * soll es zeigen, prüfen und reparieren können. Es kommt als weiterer Eintrag in die Auswahl und an den Worker.
 */
let adopting: IndexedMesh | null = null;
function adoptForeignModel() {
  const m = store.model;
  if (!m || adopting === m.mesh) return;
  if (objects.some((o) => o.mesh === m.mesh || o.fixed?.mesh === m.mesh)) return;
  adopting = m.mesh;
  worker.postMessage({ type: 'add', name: m.name, mesh: m.mesh });
}

// ---------- Worker ----------
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
interface PartInfo { name: string; type: string; tris: number; on: boolean; mesh: IndexedMesh | null; pct?: number; back?: number | null }
interface Obj {
  name: string; mesh: IndexedMesh; report: MeshReport; parts?: PartInfo[]; thick?: Thickness; fixed?: { mesh: IndexedMesh; report: MeshReport; log: { steps: string[] } };
  /** Bauplatte (1, 2, …) und ihr Name aus Bambu Studio / OrcaSlicer */
  plate: number; plateName?: string;
  /** true = „ganze Platte“: alle Objekte der Platte zusammen (members = deren Nummern) */
  whole: boolean; members?: number[];
  /** Beschriftung in der Auswahl */
  label: string;
}
let objects: Obj[] = [];
let current = 0;
let showFixed = false;
let fileName = 'modell';

const busy = (msg?: string) => { $('busy').hidden = !msg; $('busy-msg').textContent = msg ?? ''; };

worker.onmessage = (ev) => {
  const d = ev.data;
  if (d.type === 'progress') busy(d.msg);
  else if (d.type === 'error') { busy(); alertBox(d.msg); }
  else if (d.type === 'loaded') {
    busy();
    objects = d.objects;
    const base = fileName.replace(/\.[^.]+$/, '');
    for (const o of objects) {
      o.label = o.whole ? `Ganze Platte (${o.members!.length} Objekte)` : o.name;
      if (o.whole) o.name = `${base} – Platte ${o.plate}`;
    }
    if (objects.length === 1) objects[0].name = fileName;
    current = 0; showFixed = false;
    $('drop').hidden = true;
    renderPlates();
    update(true);
  } else if (d.type === 'added') {
    busy();
    const m = store.model;
    // gleiche Referenz wie im gemeinsamen Modell behalten, sonst würden alle Module das Modell als „neu“ sehen
    const mesh = m && adopting && m.mesh === adopting ? m.mesh : d.mesh;
    adopting = null;
    const plate = objects[current]?.plate ?? 1;
    objects.push({ name: d.name, mesh, report: d.report, plate, whole: false, label: `${d.name} (aus anderem Modul übernommen)` });
    current = objects.length - 1; showFixed = false;
    $('drop').hidden = true;
    renderPlates();
    update(true);
  } else if (d.type === 'reloaded') {
    busy();
    const o = objects[d.index];
    o.mesh = d.mesh; o.report = d.report; o.parts = (d.parts as PartInfo[]).map((p, i) => ({ ...p, pct: o.parts?.[i]?.pct, back: o.parts?.[i]?.back })); o.fixed = undefined; o.thick = undefined;
    showFixed = false;
    update(false);
  } else if (d.type === 'repaired') {
    busy();
    objects[d.index].fixed = { mesh: d.mesh, report: d.report, log: d.log };
    showFixed = true;
    update(false);
  } else if (d.type === 'exported') {
    busy();
    const blob = new Blob([d.bytes], { type: d.format === 'stl' ? 'model/stl' : 'model/3mf' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${fileName.replace(/\.[^.]+$/, '')}_repariert.${d.format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
};

/** Namen der Objekte der Datei, die im aktuellen Modell nicht stecken (für Hinweise in den Modulen) */
function unusedObjects() {
  const o = objects[current];
  const used = new Set(o.whole ? o.members : [current]);
  const rest = objects.map((x, i) => ({ x, i })).filter(({ x, i }) => !x.whole && !used.has(i)).map(({ x }) => (new Set(objects.map((y) => y.plate)).size > 1 ? `${x.name} (Platte ${x.plate})` : x.name));
  return rest.length ? rest : undefined;
}

function alertBox(msg: string) {
  $('panel').insertAdjacentHTML('afterbegin', `<div class="issue error">${msg}</div>`);
}

async function loadFile(f: File) {
  fileName = f.name;
  busy('Datei lesen …');
  const buf = await f.arrayBuffer();
  worker.postMessage({ type: 'load', name: f.name, buffer: buf }, [buf]);
}
$<HTMLInputElement>('file').onchange = (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) loadFile(f); };
// „Laden“ in der Seitenleiste: geht von jeder Seite aus, man bleibt auf der Seite
$<HTMLInputElement>('file-any').onchange = (e) => { const el = e.target as HTMLInputElement; const f = el.files?.[0]; if (f) loadFile(f); el.value = ''; };
const vEl = $('viewer');
vEl.ondragover = (e) => { e.preventDefault(); vEl.classList.add('over'); };
vEl.ondragleave = () => vEl.classList.remove('over');
vEl.ondrop = (e) => { e.preventDefault(); vEl.classList.remove('over'); const f = e.dataTransfer?.files[0]; if (f) loadFile(f); };
$<HTMLSelectElement>('object').onchange = (e) => selectObject(+(e.target as HTMLSelectElement).value);

// ---------- Bauplatten (Bambu Studio / OrcaSlicer): Auswahl „Platte 1, Platte 2 …“ oben in der Seitenleiste ----------
function selectObject(i: number) {
  if (!objects[i]) return;
  current = i; showFixed = !!objects[i].fixed;
  renderPlates();
  update(true);
}
/** Platte wählen: ganze Platte, wenn sie mehrere Objekte hat, sonst ihr einziges Objekt */
function selectPlate(pn: number) {
  const i = objects.findIndex((o) => o.plate === pn && o.whole);
  selectObject(i >= 0 ? i : objects.findIndex((o) => o.plate === pn));
}
function renderPlates() {
  const o = objects[current];
  const plates = [...new Set(objects.map((x) => x.plate))].sort((a, b) => a - b);
  const box = $('nav-plates');
  box.hidden = plates.length < 2;
  box.innerHTML = plates.length < 2 ? '' : `<span class="muted">Bauplatten</span><div class="plate-chips">${plates.map((pn) => {
    const n = objects.filter((x) => x.plate === pn && !x.whole).length, nm = objects.find((x) => x.plate === pn)?.plateName;
    return `<button class="chip${o?.plate === pn ? ' on' : ''}" data-plate="${pn}" title="${escH(nm ? `${nm} – ` : '')}${n} Objekt${n > 1 ? 'e' : ''}">Platte ${pn}${n > 1 ? ` <small>(${n})</small>` : ''}</button>`;
  }).join('')}</div>`;
  box.querySelectorAll<HTMLButtonElement>('[data-plate]').forEach((b) => (b.onclick = () => selectPlate(+b.dataset.plate!)));
  // Auswahl oben: Objekte der gewählten Platte (zuerst „Ganze Platte“)
  const sel = $<HTMLSelectElement>('object');
  const mine = objects.map((x, i) => ({ x, i })).filter(({ x }) => x.plate === o?.plate).sort((a, b) => Number(b.x.whole) - Number(a.x.whole));
  sel.hidden = mine.length < 2;
  sel.innerHTML = mine.map(({ x, i }) => `<option value="${i}" ${i === current ? 'selected' : ''}>${escH(x.label)}</option>`).join('');
  sel.title = o && plates.length > 1 ? `Platte ${o.plate}${o.plateName ? ` (${o.plateName})` : ''}` : '';
}

$('btn-repair').onclick = () => { busy('Reparatur startet …'); worker.postMessage({ type: 'repair', index: current, scale: objects[current]?.parts?.map((p) => (p.pct ?? 100) / 100), back: objects[current]?.parts?.map((p) => p.back ?? null) }); };
$('btn-view').onclick = () => { showFixed = !showFixed; update(false); };
$('btn-3mf').onclick = () => worker.postMessage({ type: 'export', index: current, format: '3mf' });
$('btn-stl').onclick = () => worker.postMessage({ type: 'export', index: current, format: 'stl' });

function update(recenter: boolean) {
  const o = objects[current];
  if (!o) return;
  const view = showFixed && o.fixed ? o.fixed : o;
  const best = o.fixed ?? o;
  if (store.model?.mesh !== best.mesh) {
    const negatives = (o.parts ?? []).filter((p) => p.on && p.type === 'negative_part' && p.mesh).map((p) => ({ name: p.name, mesh: clipBack(scaleAbout(p.mesh!, (p.pct ?? 100) / 100), p.back ?? null) }));
    store.setModel({ index: current, name: o.name, mesh: best.mesh, report: best.report, repaired: !!o.fixed, negatives: negatives.length ? negatives : undefined, siblings: unusedObjects() });
  }
  viewer.show(view.mesh, view.report.problemLines, view.report.flippedTris, recenter);
  if (!(showFixed && o.fixed) && o.parts) {
    const neg = o.parts.filter((p) => p.on && p.type === 'negative_part' && p.mesh).map((p) => clipBack(scaleAbout(p.mesh!, (p.pct ?? 100) / 100), p.back ?? null));
    const mod = o.parts.filter((p) => p.on && p.type !== 'negative_part' && p.type !== 'normal_part' && p.mesh).map((p) => p.mesh!);
    if (neg.length) viewer.addOverlay(neg, 0xff4d4d, 0.45);
    if (mod.length) viewer.addOverlay(mod, 0x3d9bff, 0.3);
  }
  ($('btn-repair') as HTMLButtonElement).disabled = false;
  ($('btn-view') as HTMLButtonElement).disabled = !o.fixed;
  ($('btn-3mf') as HTMLButtonElement).disabled = false;
  ($('btn-stl') as HTMLButtonElement).disabled = false;
  $('btn-view').textContent = showFixed ? 'Original zeigen' : 'Repariert zeigen';
  renderPanel();
}

function reportBlock(r: MeshReport) {
  const s = r.bbox.size;
  const pr = printer();
  const fits = s[0] <= pr.volume[0] && s[1] <= pr.volume[1] && s[2] <= pr.volume[2];
  const fitsRot = !fits && s[1] <= pr.volume[0] && s[0] <= pr.volume[1] && s[2] <= pr.volume[2];
  const list = issues(r).map((i) => `<div class="issue ${i.level}">${i.text}</div>`).join('');
  return `${list}
  <div class="issue ${fits || fitsRot ? 'ok' : 'error'}">${fits ? `Passt auf den ${pr.name}` : fitsRot ? `Passt auf den ${pr.name}, wenn um 90° gedreht` : `Zu groß für den ${pr.name} (${pr.volume.join('×')} mm)`}</div>
  <table class="stats">
    <tr><td>Größe</td><td>${fmt(s[0], 1)} × ${fmt(s[1], 1)} × ${fmt(s[2], 1)} mm</td></tr>
    <tr><td>Volumen</td><td>${fmt(r.volume / 1000, 1)} cm³</td></tr>
    <tr><td>Oberfläche</td><td>${fmt(r.area / 100, 1)} cm²</td></tr>
    <tr><td>Dreiecke</td><td>${fmt(r.triangles)}</td></tr>
    <tr><td>Körper (Shells)</td><td>${r.shells}</td></tr>
    <tr><td>Non-manifold edges</td><td>${r.nonManifoldEdges}</td></tr>
    <tr><td>Offene Kanten / Löcher</td><td>${r.boundaryEdges} / ${r.holes}</td></tr>
    <tr><td>Überhang > 45°</td><td>${fmt(r.area ? (r.overhangArea / r.area) * 100 : 0, 1)} %</td></tr>
    <tr><td>Gewicht ca. (${myMat()?.name ?? 'PLA'} ${fmt(density(myMat()), 2)} g/cm³, massiv)</td><td>${fmt((r.volume / 1000) * density(myMat()), 0)} g</td></tr>
  </table>`;
}

function renderPanel() {
  const o = objects[current];
  if (!o) return;
  let html = `<h3>${escH(o.name)}</h3><h4>${showFixed && o.fixed ? 'Nach der Reparatur' : 'Original'}</h4>`;
  if (o.parts) {
    const label: Record<string, string> = { normal_part: 'Teil', negative_part: 'Negativteil', modifier_part: 'Modifier', support_enforcer: 'Stützen-Erzwinger', support_blocker: 'Stützen-Blocker' };
    html += `<h4>Bauteile der 3MF (${o.parts.length})</h4>
      <table class="stats parts-list">${o.parts.map((p, i) => `<tr><td><label><input type="checkbox" data-part="${i}" ${p.on ? 'checked' : ''}> ${escH(p.name)}</label></td><td class="muted">${label[p.type] ?? escH(p.type)}${p.type === 'negative_part' ? `<br><input type="number" data-pct="${i}" min="30" max="150" step="1" value="${p.pct ?? 100}" style="width:62px" title="Größe des Negativteils"> %<br><label title="Hinter dieser Linie (gemessen ab Mitte des Negativteils nach hinten) wird nichts abgezogen"><input type="checkbox" data-backon="${i}" ${p.back != null ? 'checked' : ''}> Rückseite stehen lassen ab</label> <input type="number" data-back="${i}" step="0.5" value="${p.back ?? 0}" style="width:62px" ${p.back != null ? '' : 'disabled'}> mm` : ''}</td></tr>`).join('')}</table>
      <p class="muted">Haken entfernen = Teil weglassen. <span style="color:#ff7a7a">Rot</span> = Negativteil: wird wie in Bambu Studio beim „Automatisch reparieren“ abgezogen. Modifier und Stützen-Erzwinger werden nicht gedruckt.</p>
      ${o.parts.some((p) => p.type === 'negative_part') ? `<p class="muted">Ein Negativteil schneidet <b>alles</b> weg, was in ihm liegt – auch Bart, Haare oder Finger, die darüber liegen (Bambu Studio macht das beim Slicen genauso, zeigt es vorher aber nicht). Mit <b>%</b> lässt es sich verkleinern. <b>Rückseite stehen lassen</b> zieht nur den vorderen Teil ab – was dahinter liegt (z. B. Bart und Brust hinter einer Kugel) bleibt als glatte Wand erhalten. 0 mm = ab der Mitte, positive Werte = weiter hinten. Danach neu „Automatisch reparieren“.</p>` : ''}`;
  }
  html += reportBlock(showFixed && o.fixed ? o.fixed.report : o.report);
  if (o.fixed) {
    html += `<h4>Reparatur-Protokoll</h4><ul class="log">${o.fixed.log.steps.map((s) => `<li>${s}</li>`).join('') || '<li>Keine Änderungen nötig</li>'}</ul>`;
    html += `<p class="muted">Tipp: 3MF behält die saubere Topologie. STL nur verwenden, wenn ein Programm kein 3MF kann.</p>`;
  }
  const th = o.thick;
  html += `<h4>Wandstärke (three-mesh-bvh)</h4>
    <label class="inline"><b>Düse</b><select id="th-noz">${[0.2, 0.4, 0.6, 0.8].map((d) => `<option ${d === (th?.nozzle ?? 0.4) ? 'selected' : ''}>${d}</option>`).join('')}</select><button class="btn" id="th-run">${th ? 'Neu prüfen' : 'Wandstärke prüfen'}</button></label>
    ${th ? `<div class="issue ${th.tooThin.length ? 'error' : th.thin.length ? 'warn' : 'ok'}">${th.tooThin.length ? `${fmt((th.tooThin.length / th.checked) * 100, 1)} % der Flächen dünner als ${fmt(th.nozzle, 1)} mm (rot) – werden nicht oder lückenhaft gedruckt.` : 'Keine Wand dünner als eine Linienbreite.'}${th.thin.length ? ` ${fmt((th.thin.length / th.checked) * 100, 1)} % unter ${fmt(th.nozzle * 2, 1)} mm (orange) – nur 1 Linie, wenig stabil.` : ''}</div>
      <table class="stats"><tr><td>Dünnste Stelle</td><td>${fmt(th.min, 2)} mm</td></tr><tr><td>Typische Wand (Median)</td><td>${fmt(th.median, 2)} mm</td></tr></table>
      <p class="muted">Abhilfe: dünne Stellen im CAD verdicken, kleinere Düse nehmen oder in Orca „Dünne Wände erkennen“ aktivieren.</p>` : '<p class="muted">Findet Stellen, die für die gewählte Düse zu dünn sind.</p>'}`;
  $('panel').innerHTML = html;
  $('panel').querySelectorAll<HTMLInputElement>('[data-backon]').forEach((cb) => (cb.onchange = () => { const p = o.parts![+cb.dataset.backon!]; p.back = cb.checked ? 0 : null; if (showFixed && o.fixed) showFixed = false; update(false); renderPanel(); }));
  $('panel').querySelectorAll<HTMLInputElement>('[data-back]').forEach((inp) => (inp.onchange = () => { const p = o.parts![+inp.dataset.back!]; p.back = +inp.value || 0; update(false); renderPanel(); }));
  $('panel').querySelectorAll<HTMLInputElement>('[data-pct]').forEach((inp) => (inp.onchange = () => {
    const p = o.parts![+inp.dataset.pct!];
    p.pct = Math.min(150, Math.max(30, +inp.value || 100));
    if (showFixed && o.fixed) showFixed = false;
    update(false); renderPanel();
  }));
  $('panel').querySelectorAll<HTMLInputElement>('[data-part]').forEach((cb) => (cb.onchange = () => {
    const on = o.parts!.map((p, i) => (i === +cb.dataset.part! ? cb.checked : p.on));
    busy('Teile neu zusammenstellen …');
    worker.postMessage({ type: 'parts', index: current, on });
  }));
  $('th-run').onclick = async () => {
    const view = showFixed && o.fixed ? o.fixed : o;
    busy('Wandstärke prüfen …');
    o.thick = await wallThickness(view.mesh, +$<HTMLSelectElement>('th-noz').value, (f) => busy(`Wandstärke prüfen … ${Math.round(f * 100)} %`));
    busy();
    viewer.showColored(view.mesh, [[o.thick.thin, [0.95, 0.55, 0.15]], [o.thick.tooThin, [0.9, 0.15, 0.15]]], false);
    renderPanel();
  };
}

route();

// Versionsnummer unten im Menü (zählt mit jedem Commit hoch)
{
  const foot = document.querySelector('.nav-foot');
  if (foot) { const v = document.createElement('div'); v.className = 'app-ver'; v.title = `Commit ${__APP_VERSION__.commit}, gebaut ${__APP_VERSION__.built}`; v.textContent = `Version ${__APP_VERSION__.version} · ${__APP_VERSION__.built.slice(0, 10)}`; foot.appendChild(v); }
}
