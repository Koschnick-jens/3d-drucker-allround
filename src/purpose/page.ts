import { store, printerOptions } from '../state';
import { Viewer } from '../viewer';
import { MATERIALS, materialCheck } from '../filament/data';
import { recommend, PURPOSES } from '../filament/advisor';
import { findOrientations, applyRot, overhangTris, type Use, type LoadAxis, type OrientCandidate } from './orient';
import { recommendSettings, type Setting } from './settings';
import { to3MF } from '../io/export';
import type { IndexedMesh } from '../mesh/types';

const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });

export function mountPurpose(root: HTMLElement) {
  let use: Use = 'deko';
  let load: LoadAxis = 'none';
  let cands: OrientCandidate[] = [];
  let pick = 0;
  let rotated: IndexedMesh | null = null;
  let lastModel: unknown = null;

  root.innerHTML = `
    <div class="toolbar">
      <div class="seg"><button data-u="deko" class="on">🎨 Deko / Optik</button><button data-u="mechanik">⚙️ Mechanisch</button></div>
      <label id="load-wrap" hidden>Hauptlast entlang <select id="p-load"><option value="none">unbekannt</option><option value="x">X</option><option value="y">Y</option><option value="z">Z (Höhe)</option></select></label>
      <select id="p-printer"></select>
      <select id="p-mat"></select>
      <span class="spacer"></span>
      <button id="p-copy" class="btn" disabled>Einstellungen kopieren</button>
      <button id="p-3mf" class="btn primary" disabled>Ausgerichtet als 3MF</button>
    </div>
    <div class="work">
      <div id="p-viewer" class="viewer"><div id="p-empty" class="drop">Noch kein Modell geladen.<br><small><a href="#repair">Unter „Prüfen &amp; Reparieren“ ein Modell laden</a></small></div>
        <div class="legend"><i class="b"></i> braucht Stützen in dieser Ausrichtung</div></div>
      <div id="p-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#p-viewer'));

  const matsFor = () => MATERIALS.filter((m) => m.kind === store.printer.type);
  const autoMat = () => {
    const pid = use === 'deko' ? 'deko' : 'mechanik';
    const needs = { purpose: pid, maxTemp: 35, load: 0, impact: 0, outdoor: false, flexible: false, looks: 0, chemicals: false, budget: 40, hasHardenedNozzle: !!store.printer.hardenedNozzleStock, ...PURPOSES.find((p) => p.id === pid)!.defaults } as Parameters<typeof recommend>[0];
    return recommend(needs, store.printer)[0]?.mat.id;
  };
  const material = () => MATERIALS.find((m) => m.id === store.materialId && m.kind === store.printer.type) ?? MATERIALS.find((m) => m.id === autoMat());

  function compute() {
    const m = store.model;
    if (!m) return;
    cands = findOrientations(m.mesh, use, load).slice(0, 4);
    pick = 0;
    show();
  }

  function show() {
    const m = store.model;
    const pr = store.printer;
    q<HTMLSelectElement>('#p-printer').innerHTML = printerOptions(pr.id);
    const mat = material();
    const rec = MATERIALS.find((x) => x.id === autoMat());
    q<HTMLSelectElement>('#p-mat').innerHTML = `<option value="" ${store.materialId ? '' : 'selected'}>Empfehlung${rec ? ` (${rec.name})` : ''}</option>` + matsFor().map((x) => `<option value="${x.id}" ${store.materialId && x.id === mat?.id ? 'selected' : ''}>${x.name}</option>`).join('');
    const own = !!store.materialId && !!mat && mat.id !== rec?.id;
    const warns = mat && store.materialId ? materialCheck(mat, { printer: store.printer, mechanical: use === 'mechanik', recommended: rec }) : [];
    q('#load-wrap').hidden = use !== 'mechanik';
    q('#p-empty').hidden = !!m;
    (q('#p-3mf') as HTMLButtonElement).disabled = !m;
    (q('#p-copy') as HTMLButtonElement).disabled = !m;
    viewer.setPlate(pr.volume);
    if (!m || !cands.length) { q('#p-panel').innerHTML = `<h3>Einsatzzweck optimieren</h3><p class="muted">Lade zuerst ein Modell. Dann schlage ich die beste Ausrichtung, Stützen, Wände und Infill passend zum Zweck vor.</p>`; return; }
    const c = cands[pick];
    rotated = applyRot(m.mesh, c.rot);
    store.setRotation(c.rot);
    viewer.show(rotated, undefined, undefined, true, overhangTris(rotated));
    const settings = recommendSettings(use, pr, mat, c, m.report);
    const groups = [...new Set(settings.map((s) => s.group))];
    const size = (() => { let a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity]; const p = rotated!.positions; for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { a[k] = Math.min(a[k], p[i + k]); b[k] = Math.max(b[k], p[i + k]); } return b.map((v, k) => v - a[k]); })();
    const fits = size[0] <= pr.volume[0] && size[1] <= pr.volume[1] && size[2] <= pr.volume[2];
    q('#p-panel').innerHTML = `
      <h3>${m.name}${m.repaired ? ' <span class="badge top">repariert</span>' : ''}</h3>
      ${!m.repaired && !m.report.watertight ? `<div class="issue warn">Das Modell hat noch Fehler. Erst unter <a href="#repair">Prüfen &amp; Reparieren</a> reparieren, sonst rechnet der Slicer falsch.</div>` : ''}
      <h4>Ausrichtung</h4>
      <div class="orients">${cands.map((o, i) => `<button class="orient ${i === pick ? 'on' : ''}" data-i="${i}"><b>${i === 0 ? '★ ' : ''}${o.label}</b><span>Stützfläche ${fmt(o.overhang / 100, 1)} cm² · Auflage ${fmt(o.contact / 100, 1)} cm² · Höhe ${fmt(o.height, 0)} mm</span></button>`).join('')}</div>
      <div class="issue ${fits ? 'ok' : 'error'}">${fits ? `Passt auf den ${pr.name}` : `Zu groß für den ${pr.name} in dieser Lage`} (${size.map((v) => fmt(v, 0)).join(' × ')} mm)</div>
      <p class="muted">${use === 'deko' ? 'Bewertet nach möglichst wenig Stützfläche (weniger Spuren auf der Oberfläche) und sicherem Stand.' : 'Bewertet nach großer Auflage, wenig Stützen und Schichten längs zur Hauptlast. Quer zu den Schichten ist ein Teil bis zu 50 % schwächer.'}</p>
      ${mat ? `<h4>Material</h4><div class="issue ${warns.some((w) => w.level === 'error') ? 'error' : warns.length ? 'warn' : 'ok'}"><b>${mat.name}</b>${store.materialId ? ' – deine Wahl' : ' – automatisch vorgeschlagen, oben oder links unter „Mein Material“ änderbar, genauer im <a href="#filament">Filament-Berater</a>'}${own && rec ? `. Empfehlung wäre <b>${rec.name}</b>.` : ''}</div>${warns.map((w) => `<div class="issue ${w.level}">⚠ ${w.text}</div>`).join('')}` : ''}
      <h4>Slicer-Einstellungen (Bambu Studio / OrcaSlicer)</h4>
      ${groups.map((g) => `<div class="sgroup"><div class="sg">${g}</div>${settings.filter((s) => s.group === g).map((s) => `<div class="set"><div class="sn">${s.name}<b>${s.value}</b></div><div class="sw">${s.why}</div></div>`).join('')}</div>`).join('')}`;
    root.querySelectorAll<HTMLButtonElement>('.orient').forEach((b) => (b.onclick = () => { pick = +b.dataset.i!; show(); }));
    (q('#p-copy') as HTMLButtonElement).onclick = () => copySettings(settings, c, mat?.name);
  }

  function copySettings(s: Setting[], c: OrientCandidate, mat?: string) {
    const txt = [`KoschiPrint – ${store.model?.name} (${use === 'deko' ? 'Deko' : 'Mechanisch'}, ${store.printer.name}${mat ? ', ' + mat : ''})`, `Ausrichtung: ${c.label}`, ...s.map((x) => `${x.group} › ${x.name}: ${x.value}`)].join('\n');
    navigator.clipboard?.writeText(txt).then(() => { const b = q('#p-copy'); b.textContent = 'Kopiert ✓'; setTimeout(() => (b.textContent = 'Einstellungen kopieren'), 1500); });
  }

  root.querySelectorAll<HTMLButtonElement>('.seg button').forEach((b) => (b.onclick = () => {
    use = b.dataset.u as Use;
    root.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('on', x === b));
    compute(); if (!cands.length) show();
  }));
  q<HTMLSelectElement>('#p-load').onchange = (e) => { load = (e.target as HTMLSelectElement).value as LoadAxis; compute(); };
  q<HTMLSelectElement>('#p-printer').onchange = (e) => store.setPrinter((e.target as HTMLSelectElement).value);
  q<HTMLSelectElement>('#p-mat').onchange = (e) => store.setMaterial((e.target as HTMLSelectElement).value || null);
  q('#p-3mf').onclick = () => {
    if (!rotated || !store.model) return;
    // auf das Bett legen und zentrieren
    const p = rotated.positions.slice();
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[i + k]); mx[k] = Math.max(mx[k], p[i + k]); }
    const v = store.printer.volume;
    const off = [v[0] / 2 - (mn[0] + mx[0]) / 2, v[1] / 2 - (mn[1] + mx[1]) / 2, -mn[2]];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) p[i + k] += off[k];
    const bytes = to3MF({ positions: p, indices: rotated.indices }, store.model.name);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'model/3mf' }));
    a.download = `${store.model.name.replace(/\.[^.]+$/, '')}_${use}_ausgerichtet.3mf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  return {
    refresh() {
      if (store.model !== lastModel) { lastModel = store.model; compute(); }
      show();
    },
  };
}
