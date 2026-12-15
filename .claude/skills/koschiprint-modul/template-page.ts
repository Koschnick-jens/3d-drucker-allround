// Vorlage für ein neues KoschiPrint-Modul. Nach src/<ordner>/page.ts kopieren und <Name>/<id> ersetzen.
import { store } from '../state';
import { Viewer } from '../viewer';
import { toBinarySTL, to3MF } from '../io/export';
import { download } from '../io/project3mf';
import type { IndexedMesh } from '../mesh/types';

const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Modul „<Titel>“: <ein Satz, was es macht>. */
export function mount<Name>(root: HTMLElement) {
  let result: IndexedMesh | null = null;
  let last: unknown = null;

  root.innerHTML = `
    <div class="toolbar">
      <span class="spacer"></span>
      <button id="x-stl" class="btn" disabled>STL</button><button id="x-3mf" class="btn primary" disabled>3MF herunterladen</button>
    </div>
    <div class="work">
      <div id="x-viewer" class="viewer"><div id="x-empty" class="drop">Noch kein Modell geladen.<br><small><a href="#repair">Unter „Prüfen &amp; Reparieren“ ein Modell laden</a></small></div></div>
      <div id="x-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#x-viewer'));

  function compute() {
    // Rechnen nur, wenn sich das Modell geändert hat
    result = null;
  }

  function show() {
    const m = store.model;
    q('#x-empty').hidden = !!m;
    (q('#x-stl') as HTMLButtonElement).disabled = !result;
    (q('#x-3mf') as HTMLButtonElement).disabled = !result;
    if (!m) { q('#x-panel').innerHTML = '<h3><Titel></h3><p class="muted">Kurze Erklärung, was das Modul macht.</p>'; return; }
    viewer.show(result ?? m.mesh);
    const notReady = !m.report.watertight && !m.repaired;
    q('#x-panel').innerHTML = `
      <h3>${esc(m.name)}</h3>
      ${notReady ? '<div class="issue error">Das Modell ist nicht wasserdicht. Bitte erst unter <a href="#repair">Prüfen &amp; Reparieren</a> reparieren.</div>' : ''}
      <p class="muted">${fmt(m.report.triangles)} Dreiecke</p>`;
  }

  const base = () => (store.model?.name ?? 'modell').replace(/\.[^.]+$/, '');
  q('#x-stl').onclick = () => { if (result) download(toBinarySTL(result), base() + '.stl', 'model/stl'); };
  q('#x-3mf').onclick = () => { if (result) download(to3MF(result, base()), base() + '.3mf'); };

  return {
    refresh() {
      if (store.model !== last) { last = store.model; compute(); }
      show();
    },
  };
}
