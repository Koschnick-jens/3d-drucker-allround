import { store, printerOptions } from '../state';
import { Viewer } from '../viewer';
import { MATERIALS } from '../filament/data';
import { applyRot } from '../purpose/orient';
import { analyzeSupports, type SupportAnalysis } from './analyze';
import { toProject3MF, placeOnBed, translate, download, type ProjectPart } from '../io/project3mf';
import { manifold, toIndexed } from '../wasm';
import type { IndexedMesh } from '../mesh/types';

const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });

interface Plan { type: 'tree(auto)' | 'normal(auto)'; typeLabel: string; angle: number; zDist: string; interfaceLayers: number; buildPlateOnly: boolean; reasons: { name: string; value: string; why: string }[] }

function plan(a: SupportAnalysis, angle: number, matId: string | undefined, organic: boolean): Plan {
  const onModelArea = a.islands.filter((i) => i.onModel).reduce((s, i) => s + i.area, 0);
  const modelShare = a.overhangArea ? onModelArea / a.overhangArea : 0;
  const small = a.islands.filter((i) => i.area < 20).length;
  const tree = organic || modelShare > 0.25 || a.tips.length > 4 || small > 10;
  const petg = matId?.startsWith('petg');
  const pla = matId?.startsWith('pla');
  const reasons: Plan['reasons'] = [];
  const typeLabel = tree ? 'Baum (Tree, automatisch)' : 'Normal (automatisch)';
  reasons.push({ name: 'Stützentyp', value: typeLabel, why: tree
    ? `${a.islands.length} Überhang-Inseln, davon ${a.islands.filter((i) => i.onModel).length} über dem Modell selbst${a.tips.length ? ` und ${a.tips.length} hängende Spitzen` : ''}. Baumstützen wachsen um das Modell herum, berühren es nur punktuell und brechen sauber ab.`
    : `Wenige, große Überhänge über dem Bett – Normalstützen tragen flache Unterseiten gleichmäßiger und ergeben eine glattere Fläche.` });
  reasons.push({ name: 'Schwellwinkel', value: `${angle}°`, why: 'Flächen, die flacher als dieser Winkel zur Waagerechten liegen, bekommen Stützen. 30° ist der Bambu-Standard. Höher bedeutet mehr Stützen und sicherere Überhänge, niedriger weniger Spuren.' });
  const zDist = petg ? '0.25' : pla ? '0.2' : '0.2';
  reasons.push({ name: 'Oberer Z-Abstand', value: `${zDist} mm`, why: petg ? 'PETG verschweißt mit sich selbst – etwas mehr Abstand, oder als Schnittstelle PLA aus dem AMS nehmen (löst sich dann fast von allein).' : 'Eine Schicht Luft zwischen Stütze und Teil – lässt sich leicht abziehen, die Unterseite bleibt trotzdem sauber.' });
  reasons.push({ name: 'Schnittstellenlagen oben', value: '2', why: 'Zwei dichte Lagen direkt unter dem Teil ergeben eine glatte Unterseite. Mehr macht das Lösen schwerer.' });
  if (tree) {
    reasons.push({ name: 'Ast-Durchmesser / Winkel', value: '2 mm / 40°', why: 'Dünne Äste hinterlassen kleine Punkte. Bei hohen Figuren auf 3 mm erhöhen, damit nichts wackelt.' });
  }
  const buildPlateOnly = modelShare < 0.1 && a.tips.filter((t) => t.onModel).length === 0;
  reasons.push({ name: 'Nur auf Bauplatte', value: buildPlateOnly ? 'ein' : 'aus', why: buildPlateOnly ? 'Alle Überhänge sind vom Bett aus erreichbar – so entstehen keine Stützenspuren auf der Oberseite des Modells.' : `${fmt(modelShare * 100)} % der Überhangfläche liegt über dem Modell. Mit „nur auf Bauplatte“ würden diese Stellen in der Luft hängen.` });
  if (a.tips.length) reasons.push({ name: 'Erzwinger an Spitzen', value: `${a.tips.length} Stück`, why: 'Hängende Spitzen (Nase, Finger, Zacken) sind oft zu klein für die automatische Erkennung und brechen sonst ab. Die Projekt-3MF setzt dort kleine Stützen-Erzwinger.' });
  if (pla) reasons.push({ name: 'Material Schnittstelle', value: 'PETG (optional, über AMS)', why: 'PLA-Teil mit PETG-Schnittstelle: die beiden haften kaum aneinander, die Stütze fällt fast ab.' });
  return { type: tree ? 'tree(auto)' : 'normal(auto)', typeLabel, angle, zDist, interfaceLayers: 2, buildPlateOnly, reasons };
}

export function mountSupports(root: HTMLElement) {
  let angle = 30;
  let analysis: SupportAnalysis | null = null;
  let oriented: IndexedMesh | null = null;
  let last: unknown = null;
  root.innerHTML = `
    <div class="toolbar">
      <label>Schwellwinkel <input id="s-angle" type="range" min="15" max="60" step="5" value="30"><b id="s-angle-v">30°</b></label>
      <select id="s-printer"></select>
      <span class="spacer"></span>
      <button id="s-3mf" class="btn primary" disabled>Projekt-3MF mit Stützen-Einstellungen</button>
    </div>
    <div class="work">
      <div id="s-viewer" class="viewer"><div id="s-empty" class="drop">Noch kein Modell geladen.<br><small><a href="#repair">Unter „Prüfen &amp; Reparieren“ ein Modell laden</a></small></div>
        <div class="legend"><i class="b"></i> Stütze vom Bett &nbsp; <i class="o"></i> Stütze auf dem Modell (Spuren!) &nbsp; <i class="r"></i> hängende Spitze</div></div>
      <div id="s-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#s-viewer'));
  const mat = () => MATERIALS.find((m) => m.id === store.materialId);

  function compute() {
    const m = store.model;
    if (!m) { analysis = null; return; }
    oriented = store.rotation ? applyRot(m.mesh, store.rotation) : m.mesh;
    analysis = analyzeSupports(oriented, angle);
  }

  function show() {
    const m = store.model;
    q<HTMLSelectElement>('#s-printer').innerHTML = printerOptions(store.printer.id);
    viewer.setPlate(store.printer.volume);
    q('#s-empty').hidden = !!m;
    (q('#s-3mf') as HTMLButtonElement).disabled = !m || store.printer.type !== 'FDM';
    if (!m || !analysis || !oriented) { q('#s-panel').innerHTML = '<h3>Stützen optimieren</h3><p class="muted">Lade zuerst ein Modell. Ich zeige dir, wo Stützen nötig sind, welche davon Spuren auf dem Modell hinterlassen und wie sie sich leicht lösen.</p>'; return; }
    const a = analysis;
    viewer.showColored(oriented, [[a.islandBedTris, [0.25, 0.55, 0.95]], [a.islandModelTris, [0.95, 0.55, 0.15]]]);
    if (a.tips.length) viewer.addPoints(Float32Array.from(a.tips.flatMap((t) => t.pos)), 0xff2d2d, 9);
    if (store.printer.type === 'Resin') {
      q('#s-panel').innerHTML = `<h3>${m.name}</h3><div class="issue warn">Für Resin-Drucker setzt du die Stützen in Chitubox oder Lychee. Die Analyse zeigt dir trotzdem, wo das Modell Halt braucht: ${a.tips.length} hängende Spitzen und ${a.islands.length} Überhang-Inseln.</div>
        <p class="muted">Tipp: Kippe Figuren um 30–45° und setze an jede rot markierte Spitze eine feine Stütze (0,3–0,4 mm).</p>`;
      return;
    }
    const organic = m.report.triangles > 100000;
    const pl = plan(a, angle, mat()?.id, organic);
    const onModel = a.islands.filter((i) => i.onModel);
    q('#s-panel').innerHTML = `
      <h3>${m.name}</h3>
      ${store.rotation ? '<div class="issue ok">Ausrichtung aus „Einsatzzweck“ übernommen</div>' : '<div class="issue warn">Tipp: Unter <a href="#purpose">Einsatzzweck</a> erst die beste Ausrichtung wählen. Die wird hier übernommen.</div>'}
      <table class="stats">
        <tr><td>Fläche, die Stützen braucht</td><td>${fmt(a.overhangArea / 100, 1)} cm² (${fmt((a.overhangArea / a.totalArea) * 100, 1)} %)</td></tr>
        <tr><td>Überhang-Inseln</td><td>${a.islands.length}</td></tr>
        <tr><td>… davon über dem Modell</td><td>${onModel.length} (${fmt(onModel.reduce((s, i) => s + i.area, 0) / 100, 1)} cm²)</td></tr>
        <tr><td>Hängende Spitzen</td><td>${a.tips.length}</td></tr>
        <tr><td>Größte Insel</td><td>${a.islands[0] ? fmt(a.islands[0].area, 0) + ' mm² in ' + fmt(a.islands[0].zLow - a.zMin, 0) + ' mm Höhe' : '–'}</td></tr>
      </table>
      <h4>Empfehlung (Bambu Studio / OrcaSlicer)</h4>
      ${pl.reasons.map((s) => `<div class="set"><div class="sn">${s.name}<b>${s.value}</b></div><div class="sw">${s.why}</div></div>`).join('')}
      <h4>So lösen sich Stützen leichter</h4>
      <ul class="log">
        <li>Nach dem Druck kurz abkühlen lassen, dann zuerst die großen Äste abdrehen.</li>
        <li>Rest mit Seitenschneider bündig abknipsen, Spuren mit Skalpell oder 400er Schleifpapier glätten.</li>
        ${onModel.length ? '<li>Orange markierte Stellen stehen auf dem Modell. Dort vorsichtig arbeiten, oder unter „Einsatzzweck“ eine Ausrichtung mit weniger orangen Flächen wählen.</li>' : ''}
      </ul>
      <p class="muted">Die Projekt-3MF enthält das ausgerichtete Modell, diese Stützen-Einstellungen am Objekt und Stützen-Erzwinger an den Spitzen. Einfach in Bambu Studio oder OrcaSlicer öffnen.</p>`;
    (q('#s-3mf') as HTMLButtonElement).onclick = () => exportProject(pl);
  }

  async function exportProject(pl: Plan) {
    if (!oriented || !analysis || !store.model) return;
    const btn = q('#s-3mf') as HTMLButtonElement;
    btn.disabled = true; btn.textContent = 'Erzeuge …';
    const { mesh, offset } = placeOnBed(oriented, store.printer.volume);
    const parts: ProjectPart[] = [{ name: store.model.name, mesh, type: 'normal_part' }];
    if (analysis.tips.length) {
      const w = await manifold();
      analysis.tips.forEach((t, i) => {
        const c = w.Manifold.cylinder(2.5, 1.2, 1.2, 12, true).translate([t.pos[0], t.pos[1], t.pos[2] - 0.6]);
        parts.push({ name: `Spitze ${i + 1}`, mesh: translate(toIndexed(c), offset), type: 'support_enforcer' });
        c.delete();
      });
    }
    const settings: Record<string, string> = {
      enable_support: '1', support_type: pl.type, support_threshold_angle: String(pl.angle),
      support_top_z_distance: pl.zDist, support_interface_top_layers: String(pl.interfaceLayers),
      support_on_build_plate_only: pl.buildPlateOnly ? '1' : '0',
    };
    download(toProject3MF(store.model.name, parts, settings), `${store.model.name.replace(/\.[^.]+$/, '')}_stuetzen.3mf`);
    btn.disabled = false; btn.textContent = 'Projekt-3MF mit Stützen-Einstellungen';
  }

  q<HTMLInputElement>('#s-angle').onchange = (e) => { angle = +(e.target as HTMLInputElement).value; q('#s-angle-v').textContent = angle + '°'; compute(); show(); };
  q<HTMLInputElement>('#s-angle').oninput = (e) => { q('#s-angle-v').textContent = (e.target as HTMLInputElement).value + '°'; };
  q<HTMLSelectElement>('#s-printer').onchange = (e) => store.setPrinter((e.target as HTMLSelectElement).value);

  return {
    refresh() {
      const l = last as [unknown, unknown] | null;
      if (!l || l[0] !== store.model || l[1] !== store.rotation) { last = [store.model, store.rotation]; compute(); }
      show();
    },
  };
}
