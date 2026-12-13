import { unzipSync, strFromU8 } from 'fflate';
import { init as initPreview, type WebGLPreview } from 'gcode-preview';
import { store, printerOptions } from '../state';
import { applyRot } from '../purpose/orient';
import { toBinarySTL } from '../io/export';
import { MATERIALS } from '../filament/data';
import { densityFor } from '../filament/spoolman';

const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const hms = (s: number) => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} h ${m} min` : `${m} min`; };

interface Stats { time?: number; filamentMm?: number; filamentG?: number; layers: number; source: string }

/** Liest Druckzeit und Filament aus G-Code-Kommentaren von Kiri:Moto, OrcaSlicer, Bambu Studio, PrusaSlicer und Cura. */
export function readStats(g: string, density: number): Stats {
  const head = g.length > 400000 ? g.slice(0, 200000) + g.slice(-200000) : g;
  const num = (re: RegExp) => { const m = head.match(re); return m ? parseFloat(m[1].replace(',', '.')) : undefined; };
  const dur = (t: string) => { let s = 0; for (const [, v, u] of t.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/g)) s += +v * ({ d: 86400, h: 3600, m: 60, s: 1 } as Record<string, number>)[u]; return s || undefined; };
  let time = num(/; --- print time: (\d+)s/) ?? num(/;TIME:(\d+)/);
  const t2 = head.match(/total estimated time\s*[=:]\s*([^\n;]+)/i) ?? head.match(/; (?:estimated printing time \(normal mode\)|model printing time)\s*[=:]\s*([^\n;]+)/i);
  if (!time && t2) time = dur(t2[1]);
  let mm = num(/; --- filament used: ([\d.]+) mm/) ?? num(/; filament used \[mm\] = ([\d.]+)/) ?? num(/; total filament length \[mm\]\s*:\s*([\d.]+)/);
  const m = num(/;Filament used: ([\d.]+)m/); if (!mm && m) mm = m * 1000;
  let gram = num(/; filament used \[g\]\s*=\s*([\d.]+)/i) ?? num(/; total filament weight \[g\]\s*:\s*([\d.]+)/i);
  if (!gram && mm) gram = (Math.PI * 0.875 ** 2 * mm / 1000) * density;
  const layers = num(/; total layer number:\s*(\d+)/) ?? (g.match(/;LAYER_CHANGE|;LAYER:|; layer \d+,|;\s*layer\s*#?\d+/gi) ?? []).length;
  const source = /Kiri:Moto/.test(head) ? 'Kiri:Moto' : /OrcaSlicer/.test(head) ? 'OrcaSlicer' : /BambuStudio/.test(head) ? 'Bambu Studio' : /PrusaSlicer/.test(head) ? 'PrusaSlicer' : /Cura/.test(head) ? 'Cura' : 'unbekannt';
  return { time, filamentMm: mm, filamentG: gram, layers, source };
}

/** G-Code aus .gcode oder .gcode.3mf (Bambu/Orca „Plate exportieren“) holen. */
export function gcodeFromFile(name: string, bytes: Uint8Array): string {
  if (/\.3mf$/i.test(name)) {
    const files = unzipSync(bytes, { filter: (f) => /\.gcode$/i.test(f.name) });
    const key = Object.keys(files).sort()[0];
    if (!key) throw new Error('In dieser 3MF ist kein G-Code. In Bambu Studio/Orca „Druckplatte slicen“ und „G-Code exportieren“ bzw. „.gcode.3mf“ speichern.');
    return strFromU8(files[key]);
  }
  return strFromU8(bytes);
}

type KiriEngine = {
  setListener(f: (m: Record<string, unknown>) => void): KiriEngine; parse(d: ArrayBuffer): Promise<KiriEngine>;
  setDevice(d: object): KiriEngine; setProcess(p: object): KiriEngine; slice(): Promise<KiriEngine>; prepare(): Promise<KiriEngine>; export(): Promise<string>;
};
let kiriMod: Promise<{ Engine: new (o: object) => KiriEngine }> | null = null;
const kiri = () => (kiriMod ??= import(/* @vite-ignore */ new URL('kiri/engine.js', document.baseURI).href));

export function mountSlice(root: HTMLElement) {
  const opt = { layer: 0.2, walls: 3, infill: 15, pattern: 'gyroid', top: 4, bottom: 3, speed: 150, supports: false, nozzle: 0.4 };
  let gcode = '';
  let stats: Stats | null = null;
  let preview: WebGLPreview | null = null;
  let busyMsg = '';
  let err = '';

  root.innerHTML = `
    <div class="toolbar">
      <select id="s-printer"></select>
      <button id="s-run" class="btn primary">Modell slicen</button>
      <label class="btn">G-Code öffnen<input id="s-file" type="file" accept=".gcode,.gco,.3mf,.bgcode" hidden></label>
      <span class="spacer"></span>
      <button id="s-dl" class="btn" disabled>G-Code herunterladen</button>
    </div>
    <div class="work">
      <div class="viewer" id="s-view"><canvas id="s-canvas"></canvas>
        <div id="s-empty" class="drop">Modell unter „Prüfen &amp; Reparieren“ laden und hier slicen<br><small>oder eine G-Code-Datei von Bambu Studio / OrcaSlicer öffnen</small></div>
        <div id="s-busy" class="busy" hidden><div class="spinner"></div><span id="s-busy-msg"></span></div>
        <div class="layerbar" id="s-layers" hidden><input type="range" id="s-layer" min="1" value="1"><span id="s-layer-l"></span></div></div>
      <div class="panel" id="s-panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;

  const mat = () => MATERIALS.find((m) => m.id === store.materialId && m.kind === 'FDM') ?? MATERIALS[0];

  function panel() {
    const m = store.model, pr = store.printer, mt = mat();
    q('#s-panel').innerHTML = `
      <h3>✂️ Slicen &amp; G-Code</h3>
      <p class="muted">Schneller Probe-Slice im Browser mit der Kiri:Moto-Engine – für Druckzeit, Filamentmenge und Schichtvorschau. Zum Drucken auf P1S/K1 Max weiter Bambu Studio/Orca nutzen (deren Start-G-Code und Kalibrierungen fehlen hier).</p>
      ${pr.type !== 'FDM' ? '<div class="issue warn">Resin-Drucker gewählt – Slicen hier nur für FDM.</div>' : ''}
      <div class="issue ${m ? 'ok' : 'warn'}">${m ? `Modell: <b>${m.name.replace(/</g, '&lt;')}</b>${store.rotation ? ' (Ausrichtung aus „Einsatzzweck“)' : ''}` : 'Kein Modell geladen.'}</div>
      <p class="muted">Material: <b>${mt.name}</b> (${mt.nozzle?.[0]}–${mt.nozzle?.[1]} °C) – im <a href="#filament">Filament-Berater</a> änderbar.</p>
      <label class="inline"><b>Schichthöhe</b><input type="range" data-k="layer" min="0.08" max="0.32" step="0.04" value="${opt.layer}"><span>${fmt(opt.layer, 2)} mm</span></label>
      <label class="inline"><b>Düse</b><select data-k="nozzle">${[0.2, 0.4, 0.6, 0.8].map((d) => `<option ${d === opt.nozzle ? 'selected' : ''}>${d}</option>`).join('')}</select><span>mm</span></label>
      <label class="inline"><b>Wände</b><input type="range" data-k="walls" min="1" max="8" step="1" value="${opt.walls}"><span>${opt.walls}</span></label>
      <label class="inline"><b>Infill</b><input type="range" data-k="infill" min="0" max="100" step="5" value="${opt.infill}"><span>${opt.infill} %</span></label>
      <label class="inline"><b>Muster</b><select data-k="pattern">${[['gyroid', 'Gyroid'], ['grid', 'Gitter'], ['cubic', 'Kubisch'], ['hex', 'Waben'], ['triangle', 'Dreiecke'], ['linear', 'Linien']].map(([v, l]) => `<option value="${v}" ${v === opt.pattern ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="inline"><b>Geschwindigkeit</b><input type="range" data-k="speed" min="40" max="300" step="10" value="${opt.speed}"><span>${opt.speed} mm/s</span></label>
      <label class="inline"><b>Stützen</b><input type="checkbox" data-k="supports" ${opt.supports ? 'checked' : ''}><span>automatisch</span></label>
      ${err ? `<div class="issue error">${err.replace(/</g, '&lt;')}</div>` : ''}
      ${stats ? `<h4>Ergebnis (${stats.source})</h4><table class="stats">
        <tr><td>Druckzeit</td><td>${stats.time ? hms(stats.time) : '–'}</td></tr>
        <tr><td>Filament</td><td>${stats.filamentMm ? fmt(stats.filamentMm / 1000, 2) + ' m' : '–'}</td></tr>
        <tr><td>Gewicht</td><td>${stats.filamentG ? fmt(stats.filamentG, 1) + ' g' : '–'}</td></tr>
        <tr><td>Kosten ca.</td><td>${stats.filamentG ? fmt((stats.filamentG / 1000) * ((mt.pricePerKg[0] + mt.pricePerKg[1]) / 2), 2) + ' €' : '–'}</td></tr>
        <tr><td>Schichten</td><td>${preview ? preview.layers.length : stats.layers || '–'}</td></tr></table>
        ${stats.source === 'Kiri:Moto' ? '<p class="muted">Kiri:Moto rechnet ohne Beschleunigungsgrenzen deines Druckers – echte Druckzeit meist 10–30 % länger. Bambu/Orca-Werte stammen direkt aus deren Datei.</p>' : ''}` : ''}`;
    q('#s-panel').querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((el) => (el.onchange = () => {
      const k = el.dataset.k as keyof typeof opt;
      (opt as Record<string, unknown>)[k] = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.dataset.k === 'pattern' ? el.value : +el.value;
      panel();
    }));
    q<HTMLButtonElement>('#s-run').disabled = !m || pr.type !== 'FDM' || !!busyMsg;
  }

  const busy = (msg: string) => { busyMsg = msg; q('#s-busy').hidden = !msg; q('#s-busy-msg').textContent = msg; };

  function show(code: string) {
    gcode = code;
    q('#s-empty').hidden = true;
    const canvas = q<HTMLCanvasElement>('#s-canvas');
    const v = store.printer.volume;
    preview?.dispose();
    preview = initPreview({ canvas, buildVolume: { x: v[0], y: v[1], z: v[2] }, backgroundColor: '#14171b', extrusionColor: ['#f0b43c'], topLayerColor: '#3fcf7f', lastSegmentColor: '#ffffff', renderTravel: false, lineHeight: opt.layer, extrusionWidth: opt.nozzle * 1.1 });
    preview.processGCode(code);
    const n = preview.layers.length;
    const sl = q<HTMLInputElement>('#s-layer');
    sl.max = String(n); sl.value = String(n);
    q('#s-layer-l').textContent = `${n} / ${n}`;
    q('#s-layers').hidden = false;
    sl.oninput = () => { preview!.endLayer = +sl.value; preview!.render(); q('#s-layer-l').textContent = `${sl.value} / ${n}`; };
    q<HTMLButtonElement>('#s-dl').disabled = false;
  }

  q('#s-run').onclick = async () => {
    const m = store.model; if (!m) return;
    err = ''; stats = null;
    try {
      busy('Lade Slicer-Engine …');
      const { Engine } = await kiri();
      const base = new URL('kiri/', document.baseURI);
      const eng = new Engine({ workURL: new URL('worker.js', base).href, poolURL: new URL('minion.js', base).href });
      const mesh = store.rotation ? applyRot(m.mesh, store.rotation) : m.mesh;
      const stl = toBinarySTL(mesh);
      const pr = store.printer, mt = mat();
      const temp = mt.nozzle ? Math.round((mt.nozzle[0] + mt.nozzle[1]) / 2) : 210, bed = mt.bed ? Math.round((mt.bed[0] + mt.bed[1]) / 2) : 60;
      eng.setListener((msg: Record<string, unknown>) => { if (msg.slice) busy('Slicen …'); else if (msg.prepare) busy('Wege planen …'); else if (msg.export) busy('G-Code schreiben …'); });
      await eng.parse(stl.buffer.slice(stl.byteOffset, stl.byteOffset + stl.byteLength) as ArrayBuffer);
      eng.setDevice({
        bedWidth: pr.volume[0], bedDepth: pr.volume[1], maxHeight: pr.volume[2], deviceName: pr.name,
        extruders: [{ extFilament: 1.75, extNozzle: opt.nozzle, extOffsetX: 0, extOffsetY: 0 }],
        gcodePre: ['; KoschiPrint Probe-Slice – vor dem Druck Start-G-Code deines Druckers prüfen', 'M140 S{bed_temp}', 'M104 S{temp}', 'G28', 'M190 S{bed_temp}', 'M109 S{temp}', 'G92 E0'],
        gcodePost: ['M104 S0', 'M140 S0', 'M107', 'G91', 'G1 Z10 F600', 'G90', 'M84'],
      });
      const speed = opt.speed;
      eng.setProcess({
        sliceHeight: opt.layer, firstSliceHeight: Math.max(opt.layer, 0.2), sliceShells: opt.walls, sliceFillSparse: opt.infill / 100, sliceFillType: opt.pattern,
        sliceTopLayers: Math.max(3, Math.round(0.8 / opt.layer)), sliceBottomLayers: Math.max(3, Math.round(0.6 / opt.layer)),
        outputTemp: temp, outputBedTemp: bed, firstLayerNozzleTemp: temp + 5, firstLayerBedTemp: bed,
        outputFeedrate: speed, outputFinishrate: Math.round(speed * 0.6), outputSeekrate: Math.max(150, speed * 1.5), firstLayerRate: 40,
        outputMaxFlowrate: mt.id === 'tpu' ? 4 : mt.id.startsWith('pla') ? 18 : 12,
        sliceSupportType: opt.supports ? 'automatic' : 'disabled', sliceSupportAngle: 50,
        outputShellMult: 1, outputFillMult: 1, outputSparseMult: 1, sliceLineWidth: opt.nozzle * 1.1,
      });
      busy('Slicen …');
      await eng.slice(); await eng.prepare();
      const code = await eng.export();
      stats = readStats(code, densityFor(mt.id));
      show(code);
    } catch (e) {
      err = 'Slicen fehlgeschlagen: ' + ((e as Error)?.message ?? String(e));
      console.error(e);
    }
    busy(''); panel();
  };

  q<HTMLInputElement>('#s-file').onchange = async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    err = ''; stats = null;
    try {
      busy('Lese G-Code …');
      if (/\.bgcode$/i.test(f.name)) throw new Error('Binärer Prusa-G-Code (.bgcode) wird nicht unterstützt – in PrusaSlicer „Binären G-Code“ ausschalten.');
      const code = gcodeFromFile(f.name, new Uint8Array(await f.arrayBuffer()));
      stats = readStats(code, densityFor(mat().id));
      show(code);
    } catch (e2) { err = (e2 as Error).message; }
    busy(''); panel();
  };
  q('#s-dl').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([gcode], { type: 'text/plain' }));
    a.download = `${(store.model?.name ?? 'modell').replace(/\.[^.]+$/, '')}.gcode`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const ps = q<HTMLSelectElement>('#s-printer');
  ps.onchange = () => { store.setPrinter(ps.value); panel(); };

  return { refresh() { ps.innerHTML = printerOptions(store.printer.id); panel(); preview?.resize?.(); } };
}
