import { store, printerOptions } from '../state';
import { Viewer } from '../viewer';
import { applyRot } from '../purpose/orient';
import { findHoles, type Hole } from './holes';
import { manifold, toIndexed } from '../wasm';
import { toProject3MF, placeOnBed, translate, download, type ProjectPart } from '../io/project3mf';
import type { IndexedMesh } from '../mesh/types';

const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const PATTERNS: [string, string][] = [['gyroid', 'Gyroid'], ['cubic', 'Kubisch'], ['grid', 'Gitter'], ['lightning', 'Blitz'], ['honeycomb', 'Waben'], ['adaptivecubic', 'Adaptiv kubisch']];

interface Zone { id: number; name: string; kind: 'hole' | 'band'; on: boolean; density: number; pattern: string; walls: number; hole?: Hole; z0?: number; z1?: number }

export function mountInfill(root: HTMLElement) {
  let oriented: IndexedMesh | null = null;
  let info: { zMin: number; zMax: number; bbox: [number, number, number, number] } | null = null;
  let zones: Zone[] = [];
  let ring = 3;
  let body = { density: 15, pattern: 'gyroid', walls: 3, top: 5, bottom: 4 };
  let last: [unknown, unknown] | null = null;
  let nextId = 1;
  let busy = false;

  root.innerHTML = `
    <div class="toolbar">
      <select id="i-printer"></select>
      <div class="seg"><button data-preset="deko">🎨 Deko-Vorgabe</button><button data-preset="mechanik">⚙️ Mechanik-Vorgabe</button></div>
      <span class="spacer"></span>
      <button id="i-3mf" class="btn primary" disabled>Projekt-3MF mit Infill-Zonen</button>
    </div>
    <div class="work">
      <div id="i-viewer" class="viewer"><div id="i-empty" class="drop">Noch kein Modell geladen.<br><small><a href="#repair">Unter „Prüfen &amp; Reparieren“ ein Modell laden</a></small></div>
        <div id="i-busy" class="busy" hidden><div class="spinner"></div><span>Suche Bohrungen …</span></div>
        <div class="legend"><i class="g"></i> Verstärkungs-Zone (Modifier)</div></div>
      <div id="i-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const viewer = new Viewer(q('#i-viewer'));

  async function compute() {
    const m = store.model;
    zones = []; info = null; oriented = null;
    if (!m) return;
    oriented = store.rotation ? applyRot(m.mesh, store.rotation) : m.mesh;
    if (!m.report.watertight && !m.repaired) return;
    busy = true; q('#i-busy').hidden = false;
    await new Promise((r) => setTimeout(r, 30));
    try {
      const w = await manifold();
      const res = findHoles(w, oriented);
      info = res;
      zones = res.holes.map((h, i) => ({ id: nextId++, name: `Bohrung ${i + 1} (Ø ${fmt(h.r * 2, 1)} mm)`, kind: 'hole', on: true, density: 100, pattern: 'gyroid', walls: 6, hole: h }));
      // Boden-Band als Vorschlag (aus)
      const h = res.zMax - res.zMin;
      zones.push({ id: nextId++, name: 'Unterer Bereich (Fuß/Sockel)', kind: 'band', on: false, density: 40, pattern: 'gyroid', walls: 4, z0: 0, z1: Math.min(h, Math.max(3, h * 0.15)) });
    } catch (e) {
      info = null;
      console.warn(e);
    }
    busy = false; q('#i-busy').hidden = true;
  }

  async function zoneMeshes(): Promise<{ zone: Zone; mesh: IndexedMesh }[]> {
    if (!info) return [];
    const w = await manifold();
    const out: { zone: Zone; mesh: IndexedMesh }[] = [];
    const pad = 3;
    for (const z of zones) {
      if (!z.on) continue;
      let s;
      if (z.kind === 'hole' && z.hole) {
        const h = z.hole;
        s = w.Manifold.cylinder(h.z1 - h.z0 + 0.4, h.r + ring, h.r + ring, 48).translate([h.center[0], h.center[1], h.z0 - 0.2]);
      } else {
        const [x0, y0, x1, y1] = info.bbox;
        s = w.Manifold.cube([x1 - x0 + 2 * pad, y1 - y0 + 2 * pad, (z.z1! - z.z0!)]).translate([x0 - pad, y0 - pad, info.zMin + z.z0!]);
      }
      out.push({ zone: z, mesh: toIndexed(s) });
      s.delete();
    }
    return out;
  }

  async function show() {
    const m = store.model;
    q<HTMLSelectElement>('#i-printer').innerHTML = printerOptions(store.printer.id);
    viewer.setPlate(store.printer.volume);
    q('#i-empty').hidden = !!m;
    (q('#i-3mf') as HTMLButtonElement).disabled = !m || !oriented || store.printer.type !== 'FDM';
    if (!m || !oriented) { q('#i-panel').innerHTML = '<h3>Infill je Bereich</h3><p class="muted">Lade ein Modell. Ich finde Bohrungen und Schraubenlöcher und lege dort automatisch Verstärkungs-Zonen mit dichtem Infill an. Den Rest druckst du leicht und schnell.</p>'; return; }
    viewer.show(oriented, undefined, undefined, true);
    const zm = await zoneMeshes();
    viewer.addOverlay(zm.map((z) => z.mesh), 0x3fcf7f, 0.35);
    if (store.printer.type !== 'FDM') { q('#i-panel').innerHTML = '<h3>Infill je Bereich</h3><div class="issue warn">Infill gibt es nur bei FDM. Resin-Teile sind massiv oder hohl. Unter <a href="#purpose">Einsatzzweck</a> findest du die Empfehlung zum Aushöhlen.</div>'; return; }
    const notReady = !m.report.watertight && !m.repaired;
    const holes = zones.filter((z) => z.kind === 'hole');
    q('#i-panel').innerHTML = `
      <h3>${m.name}</h3>
      ${notReady ? '<div class="issue error">Das Modell ist nicht wasserdicht. Bitte erst unter <a href="#repair">Prüfen &amp; Reparieren</a> reparieren, sonst lassen sich keine Zonen berechnen.</div>' : ''}
      <h4>Grund-Infill (ganzes Teil)</h4>
      <div class="zone">
        <label>Dichte <input type="range" min="0" max="100" step="5" value="${body.density}" data-b="density"><b>${body.density} %</b></label>
        <label>Muster <select data-b="pattern">${PATTERNS.map(([v, l]) => `<option value="${v}" ${v === body.pattern ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Wände <input type="number" min="1" max="12" value="${body.walls}" data-b="walls"></label>
        <label>Deckel / Boden <input type="number" min="0" max="15" value="${body.top}" data-b="top"> / <input type="number" min="0" max="15" value="${body.bottom}" data-b="bottom"></label>
      </div>
      <h4>Verstärkungs-Zonen</h4>
      ${info ? `<p class="muted">${holes.length ? `${holes.length} senkrechte Bohrung(en) gefunden. Um jede wird ein Ring mit dichtem Infill und mehr Wänden gelegt, damit Schrauben nicht ausreißen.` : 'Keine senkrechten Bohrungen gefunden.'}</p>
        <label class="inline">Ring um Bohrungen <input id="i-ring" type="range" min="1" max="8" step="0.5" value="${ring}"><b>${fmt(ring, 1)} mm</b></label>` : ''}
      ${zones.map((z) => `<div class="zone ${z.on ? '' : 'off'}">
        <label class="zname"><input type="checkbox" data-z="${z.id}" data-k="on" ${z.on ? 'checked' : ''}> ${z.name}</label>
        ${z.kind === 'band' ? `<label>Höhe ${fmt(z.z0!, 1)} – <input type="number" step="0.5" min="0.5" value="${fmt(z.z1!, 1).replace(',', '.')}" data-z="${z.id}" data-k="z1"> mm</label>` : ''}
        <label>Dichte <input type="range" min="10" max="100" step="5" value="${z.density}" data-z="${z.id}" data-k="density"><b>${z.density} %</b></label>
        <label>Wände <input type="number" min="1" max="12" value="${z.walls}" data-z="${z.id}" data-k="walls"></label>
      </div>`).join('')}
      ${info ? '<button id="i-add" class="btn">+ Höhen-Zone hinzufügen</button>' : ''}
      <h4>Warum so?</h4>
      <ul class="log">
        <li>Festigkeit kommt vor allem aus Wänden und Deckeln. Infill stützt nur das Innere. Viel Infill überall kostet Zeit und Material, ohne viel zu bringen.</li>
        <li>An Schraubenlöchern und Lagersitzen wirken die Kräfte punktuell. Dort lohnt 100 % in einem Ring von 2–4 mm.</li>
        <li>Gyroid ist in alle Richtungen gleich fest, Blitz-Infill trägt nur die Decke (ideal für Deko).</li>
      </ul>
      <p class="muted">Die Projekt-3MF enthält das Modell mit diesen Grundwerten und jede Zone als Modifier. In Bambu Studio / OrcaSlicer öffnen, die Zonen erscheinen in der Objektliste und lassen sich dort weiter anpassen.</p>`;
    bind();
  }

  function bind() {
    root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-b]').forEach((el) => {
      el.onchange = () => { const k = el.dataset.b as keyof typeof body; (body as Record<string, number | string>)[k] = k === 'pattern' ? el.value : +el.value; show(); };
    });
    root.querySelectorAll<HTMLInputElement>('[data-z]').forEach((el) => {
      el.onchange = () => {
        const z = zones.find((x) => x.id === +el.dataset.z!)!;
        const k = el.dataset.k!;
        if (k === 'on') z.on = el.checked; else (z as unknown as Record<string, number>)[k] = +el.value;
        show();
      };
    });
    const r = root.querySelector<HTMLInputElement>('#i-ring');
    if (r) r.onchange = () => { ring = +r.value; show(); };
    const add = root.querySelector<HTMLButtonElement>('#i-add');
    if (add && info) add.onclick = () => {
      const h = info!.zMax - info!.zMin;
      zones.push({ id: nextId++, name: `Höhen-Zone ${zones.filter((z) => z.kind === 'band').length + 1}`, kind: 'band', on: true, density: 50, pattern: 'gyroid', walls: 4, z0: h * 0.4, z1: h * 0.6 });
      show();
    };
  }

  root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => (b.onclick = () => {
    body = b.dataset.preset === 'deko' ? { density: 10, pattern: 'lightning', walls: 3, top: 5, bottom: 4 } : { density: 40, pattern: 'gyroid', walls: 5, top: 6, bottom: 5 };
    show();
  }));
  q<HTMLSelectElement>('#i-printer').onchange = (e) => store.setPrinter((e.target as HTMLSelectElement).value);
  q('#i-3mf').onclick = async () => {
    if (!oriented || !store.model) return;
    const btn = q('#i-3mf') as HTMLButtonElement;
    btn.disabled = true;
    const { mesh, offset } = placeOnBed(oriented, store.printer.volume);
    const parts: ProjectPart[] = [{ name: store.model.name, mesh, type: 'normal_part' }];
    for (const { zone, mesh: zm } of await zoneMeshes()) {
      parts.push({ name: zone.name, mesh: translate(zm, offset), type: 'modifier_part', settings: { sparse_infill_density: `${zone.density}%`, sparse_infill_pattern: zone.pattern, wall_loops: String(zone.walls) } });
    }
    const obj = { sparse_infill_density: `${body.density}%`, sparse_infill_pattern: body.pattern, wall_loops: String(body.walls), top_shell_layers: String(body.top), bottom_shell_layers: String(body.bottom) };
    download(toProject3MF(store.model.name, parts, obj), `${store.model.name.replace(/\.[^.]+$/, '')}_infill.3mf`);
    btn.disabled = false;
  };

  return {
    async refresh() {
      if (busy) return;
      if (!last || last[0] !== store.model || last[1] !== store.rotation) { last = [store.model, store.rotation]; await compute(); }
      await show();
    },
  };
}
