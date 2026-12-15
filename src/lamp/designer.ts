/** Seite „Lampen-Designer“: Lampe per Text oder Regler erzeugen, mit Bauhilfe (Fassung, Wärme, Material, Druck, Teileliste). */
import type { Manifold } from 'manifold-3d';
import { manifold, toIndexed, gcScope } from '../wasm';
import { Viewer } from '../viewer';
import { store } from '../state';
import { to3MFMulti, toBinarySTL } from '../io/export';
import { download } from '../io/project3mf';
import { mergeMeshes } from '../io/parse';
import { analyze } from '../mesh/analyze';
import { MATERIALS, materialCheck, DENSITY } from '../filament/data';
import { PLATE_JOINS, joinText } from '../connect/connectors';
import { LIGHTS, SWITCHES, SAFETY, controlPlan, partTemp } from './data';
import { buildLamp, bulbGap, lightOf, DEFAULT_SPEC, SURFACES, PROFILES, KINDS, type LampSpec, type LampParts } from './shades';
import { parseLamp, LAMP_EXAMPLES } from './describe';
import type { IndexedMesh } from '../mesh/types';

const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Out { name: string; mesh: IndexedMesh; vol: number; size: number[] }

import { brightness } from '../generator/image3d';
import { sampleImage } from '../generator/sample';
import { setLithoImage, hasLithoImage } from './shades';

/** Foto als Helligkeitsraster für den Lithophane-Schirm übernehmen (ca. 900 Punkte breit). */
function useLithoPhoto(src: ImageBitmap | HTMLCanvasElement) {
  const gw = 900, gh = Math.max(60, Math.round((900 * src.height) / src.width));
  setLithoImage({ g: brightness(src, gw, gh), gw, gh });
}

export function mountLampDesigner(root: HTMLElement) {
  let lithoName = '';
  let s: LampSpec = { ...DEFAULT_SPEC, material: store.materialId ?? DEFAULT_SPEC.material };
  let text = LAMP_EXAMPLES[0];
  let understood: string[] = [], unknown: string[] = [];
  let outs: Out[] = [];
  let warn: string[] = [];
  let gap = 0;
  let err = '';
  let seq = 0;

  root.innerHTML = `
    <div class="toolbar">
      <b>🏮 Lampen-Designer</b><span class="muted" style="margin-left:10px">Lampe per Text oder Regler erzeugen – mit Fassungshalter, Sockel und Bodenplatte</span>
      <span class="spacer"></span>
      <button id="d-use" class="btn" disabled title="Für Slicen & andere Module übernehmen">Als Modell übernehmen</button>
      <button id="d-stl" class="btn" disabled>Schirm als STL</button>
      <button id="d-3mf" class="btn primary" disabled>3MF (alle Teile)</button>
    </div>
    <div class="work">
      <div id="d-viewer" class="viewer"><div id="d-busy" class="busy" hidden><div class="spinner"></div><span>Erzeuge Lampe …</span></div>
        <div class="legend"><i style="background:#9aa3b2"></i> Fassung (nicht gedruckt) <i style="background:#ffd84d"></i> Leuchtmittel</div></div>
      <div id="d-panel" class="panel"></div>
    </div>`;
  const q = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const viewer = new Viewer(q('#d-viewer'));

  const mat = () => MATERIALS.find((m) => m.id === s.material) ?? MATERIALS[0];

  async function build() {
    const my = ++seq;
    if (s.surface === 'litho' && !hasLithoImage()) { useLithoPhoto(sampleImage('photo')); lithoName = 'Beispielbild'; }
    q('#d-busy').hidden = false;
    await new Promise((r) => setTimeout(r, 20));
    const w = await manifold();
    const gc = gcScope(w);
    try {
      const p: LampParts = buildLamp(w, s);
      if (my !== seq) { gc.end(); return; }
      warn = p.warn; gap = bulbGap(s, p); err = '';
      // Vorschau: zusammengebaut
      const view: Manifold[] = [p.shade.translate([0, 0, p.shadeZ])];
      if (p.base) view.push(p.base);
      if (p.plate) view.push(p.plate);
      if (p.cap) view.push(p.cap);
      viewer.show(mergeMeshes(view.map(toIndexed)), undefined, undefined, true);
      // Geister: Fassung + Leuchtmittel
      viewer.clearOverlays();
      const { def, bulb } = lightOf(s);
      const bl = bulb?.l ?? 40, bd = bulb?.d ?? 20;
      const pend = s.kind === 'pendant' && s.surface !== 'pilz' && s.surface !== 'mond';
      if (!def.strip) {
        const zb = p.bulbZ - bl / 2;
        if (def.sockD > 0) viewer.addOverlay([toIndexed(w.Manifold.cylinder(def.sockH, def.sockD / 2, def.sockD / 2, 48).translate([0, 0, pend ? s.h - def.sockH : zb - def.sockH]))], 0x9aa3b2, 0.85);
        viewer.addOverlay([toIndexed(w.Manifold.cylinder(Math.max(1, bl), bd / 2, bd / 2, 48).translate([0, 0, pend ? s.h - def.sockH - bl : zb]))], 0xffd84d, 0.5);
      }
      // Druck-Teile flach legen
      const flat = (m: Manifold, flip = false) => { let x = flip ? m.rotate([180, 0, 0]) : m; const b = x.boundingBox(); x = x.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]); return x; };
      const mk = (name: string, m: Manifold): Out => { const b = m.boundingBox(); return { name, mesh: toIndexed(m), vol: m.volume(), size: [0, 1, 2].map((i) => b.max[i] - b.min[i]) }; };
      outs = [mk(s.surface === 'pilz' ? 'Pilz-Hut (kopfüber)' : 'Schirm', flat(p.shade, s.surface === 'pilz'))];
      if (p.base) outs.push(mk('Sockel mit Fassungshalter', flat(p.base)));
      if (p.plate) outs.push(mk('Bodenplatte', flat(p.plate)));
      if (p.cap) outs.push(mk('Deckel mit Fassungsloch', flat(p.cap, true)));
    } catch (e) { err = (e as Error).message ?? String(e); outs = []; }
    gc.end();
    if (my === seq) {
      q('#d-busy').hidden = true;
      for (const id of ['#d-use', '#d-stl', '#d-3mf']) q<HTMLButtonElement>(id).disabled = !outs.length;
      panel();
    }
  }

  function advice() {
    const { def, bulb } = lightOf(s);
    const m = mat();
    const vent: 0 | 1 | 2 = s.surface === 'mond' ? 2 : s.kind === 'pendant' || s.surface === 'pilz' ? 1 : 0;
    const src = def.strip ? 50 : bulb?.temp ?? 50;
    const tShade = partTemp(src, gap, vent);
    const tHolder = partTemp(src, def.strip ? 0 : 2, vent);
    const max = Math.max(tShade, tHolder);
    const checks = materialCheck(m, { printer: store.printer, maxTemp: max, heatSource: 'Leuchtmittel' });
    const fdm = MATERIALS.filter((x) => x.kind === 'FDM' && !x.abrasive);
    const rec = ['pla', 'petg', 'asa', 'pc'].map((id) => fdm.find((x) => x.id === id)!).find((x) => x && x.hdt >= max + 15) ?? null;
    const vol = store.printer.volume;
    const tooBig = outs.filter((o) => o.size[0] > vol[0] || o.size[1] > vol[1] || o.size[2] > vol[2]);
    const holes = s.surface === 'waben' || s.surface === 'voronoi';
    const vase = !holes && s.surface !== 'mond' && s.surface !== 'pilz';
    const join = PLATE_JOINS.find((j) => j.id === s.join)!;
    const plan = controlPlan(def.volt, false, SWITCHES[1], def.strip ? 5 : bulb?.watt ?? 5, def.id === 'ring' ? 16 : 0);
    const buy: string[] = [];
    if (def.strip) buy.push('LED-Streifen oder flexibles LED-Filament (um die Säule wickeln, Ende durch das Rohr nach unten)');
    else { if (def.sockD > 0) buy.push(`Fassung ${def.name} (Ø ${def.sockD} × ${def.sockH} mm – vor dem Druck nachmessen)`); if (bulb) buy.push(`Leuchtmittel: ${bulb.name}${bulb.halogen ? ' ⚠ kein Halogen!' : ''}`); }
    buy.push(...plan.parts.map((x) => x.name));
    if (s.join === 'screw') buy.push('4 × Gewindeeinsatz M3 + 4 × Senkkopfschraube M3 × 8');
    if (s.join === 'magnet') buy.push('8 × Magnet 6 × 2 mm (je 4 in Sockel und Platte)');
    const dens = DENSITY[m.id] ?? 1.24;
    const grams = outs.reduce((a, o) => a + (o.vol / 1000) * dens, 0);
    return `
      <h4>🔧 Bauhilfe</h4>
      ${err ? `<div class="issue error">${esc(err)}</div>` : ''}
      ${warn.map((x) => `<div class="issue warn">⚠ ${esc(x)}</div>`).join('')}
      <table class="stats">
        <tr><td>Abstand Leuchtmittel → Schirm</td><td>${def.strip ? 'Streifen auf der Säule' : `${fmt(gap, 0)} mm`}</td></tr>
        <tr><td>Erwartete Temperatur</td><td>Schirm ~${fmt(tShade)} °C, Fassungshalter ~${fmt(tHolder)} °C</td></tr>
        <tr><td>Material</td><td><b>${esc(m.name)}</b> (wird ab ~${m.hdt} °C weich)${rec && rec.id !== m.id ? ` · Empfehlung: <b>${esc(rec.name)}</b>` : ''}</td></tr>
      </table>
      ${checks.length ? checks.map((c) => `<div class="issue ${c.level}">⚠ ${esc(c.text)}</div>`).join('') : '<div class="issue ok">✓ Material passt zur Wärme.</div>'}
      ${tooBig.length ? `<div class="issue error">Zu groß für ${esc(store.printer.name)} (${vol.join(' × ')} mm): ${tooBig.map((o) => esc(o.name)).join(', ')} – kleiner machen oder teilen (Verbindungen einsetzen → Teilen).</div>` : outs.length ? `<div class="issue ok">✓ Alle Teile passen in den ${esc(store.printer.name)}.</div>` : ''}
      <h4>Teile &amp; Druck</h4>
      <table class="stats">${outs.map((o) => `<tr><td>${esc(o.name)}</td><td>${o.size.map((v) => fmt(v, 0)).join(' × ')} mm · ~${fmt((o.vol / 1000) * dens, 0)} g</td></tr>`).join('')}
        <tr><td><b>Gesamt</b></td><td><b>~${fmt(grams, 0)} g ${esc(m.name)}</b> (Vollmaterial; Sockel mit 15 % Füllung deutlich leichter)</td></tr></table>
      <ul class="muted" style="margin:4px 0 6px 18px;padding:0">
        <li>Schirm: ${vase ? `<b>Vasenmodus</b> möglich (1 Wand, 0 % Füllung, Linienbreite ${fmt(Math.min(1, s.wall), 1)} mm) – dann Wand auf 0,8–1,0 mm stellen.` : holes ? '2–3 Wände, keine Stützen, Löcher zeigen spitz nach oben.' : s.surface === 'mond' ? 'Öffnung nach unten, weißes Filament, 100 % Füllung, 0,12 mm Schicht für feine Krater.' : 'Hut kopfüber drucken (flach auf der Kuppel), Lamellen ohne Stützen.'}</li>
        <li>Sockel: 3 Wände, 15 % Gyroid, Fassungsaufnahme nach oben – ohne Stützen.</li>
        <li>Bodenplatte: ${esc(join.name)}. ${esc(joinText(join))}</li>
        <li>Kabel: durch das Rohr nach unten in den Hohlraum, hinten durch den Schlitz raus (Zugentlastung: Knoten oder Kabelbinder im Hohlraum).</li>
      </ul>
      <h4>Einkaufsliste</h4>
      <ul class="muted" style="margin:4px 0 6px 18px;padding:0">${buy.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
      <p class="muted">Schalter, ESP32 und genaue Platzprüfung: Lampe mit „Als Modell übernehmen“ in den <a href="#lamp">Lampenbau</a> geben.</p>
      <div class="issue warn"><b>⚠</b> ${SAFETY}</div>`;
  }

  function panel() {
    const P = q('#d-panel');
    const groups = [...new Set(LIGHTS.map((l) => l.group))];
    const { def } = lightOf(s);
    const range = (k: keyof LampSpec, label: string, min: number, max: number, step: number, unit = 'mm') =>
      `<label class="inline"><b>${label}</b><input type="range" data-r="${k}" min="${min}" max="${max}" step="${step}" value="${s[k]}"><input type="number" data-v="${k}" min="${min}" max="${max}" step="${step}" value="${s[k]}"><span class="muted">${unit}</span></label>`;
    const sf = s.surface;
    P.innerHTML = `<h3>🏮 Lampen-Designer</h3>
      <label class="inline" style="display:block"><b>Beschreiben</b></label>
      <div class="btnrow"><input id="d-text" class="txt" style="flex:1" value="${esc(text)}" placeholder="z. B. Tischlampe Spiralschirm 20 cm GU10 PETG"><button class="btn primary" id="d-go">Erzeugen</button></div>
      <div class="chips">${LAMP_EXAMPLES.map((e) => `<button class="chip" data-ex="${esc(e)}">${esc(e)}</button>`).join('')}</div>
      ${understood.length ? `<p class="muted">Verstanden: ${understood.map(esc).join(' · ')}${unknown.length ? ` · <span style="color:var(--warn)">nicht verstanden: ${unknown.map(esc).join(', ')}</span>` : ''}</p>` : ''}
      <h4>Bauform</h4>
      <label class="inline"><b>Art</b><select id="d-kind">${KINDS.map((k) => `<option value="${k.id}" ${k.id === s.kind ? 'selected' : ''}>${k.name}</option>`).join('')}</select></label>
      <div class="chips">${SURFACES.map((x) => `<button class="chip ${x.id === sf ? 'on' : ''}" data-sf="${x.id}">${x.icon} ${x.name}</button>`).join('')}</div>
      <p class="muted">${esc(SURFACES.find((x) => x.id === sf)!.tip)}</p>
      ${sf === 'litho' ? `<div class="btnrow"><label class="btn">📷 Foto wählen<input type="file" id="d-photo" accept="image/*" hidden></label><button class="btn" id="d-psample">🧪 Beispielbild</button></div>
        <p class="muted">${lithoName ? 'Foto: ' + esc(lithoName) : 'Noch kein Foto – Beispielbild wird verwendet.'} Breites Panorama (ca. 3:1) passt am besten. Mehr Formen (Würfel aus 4 Platten, Kugel, Herz, Leuchtrahmen) im Menüpunkt <a href="#litho">Lithophane-Maker</a>.</p>` : ''}
      ${sf === 'mond' || sf === 'pilz' ? '' : `<label class="inline"><b>Form</b><select id="d-prof">${PROFILES.map((x) => `<option value="${x.id}" ${x.id === s.profile ? 'selected' : ''}>${x.name}</option>`).join('')}</select></label>`}
      ${range('h', sf === 'pilz' ? 'Gesamthöhe' : 'Höhe Schirm', 60, 320, 1)}
      ${range('db', sf === 'mond' || sf === 'pilz' ? 'Ø Kugel/Hut' : 'Ø unten', 50, 280, 1)}
      ${sf === 'mond' || sf === 'pilz' ? '' : range('dt', 'Ø oben', 30, 280, 1)}
      ${sf === 'pilz' ? '' : range('belly', sf === 'mond' ? 'Zusatz-Radius' : 'Bauch', 0, 60, 1)}
      ${range('wall', 'Wand', 0.8, 4, 0.1)}
      ${['spirale', 'falten', 'facetten', 'waben', 'voronoi', 'mond', 'pilz'].includes(sf) ? range('n', sf === 'waben' ? 'Waben je Reihe' : sf === 'voronoi' ? 'Zellen-Dichte' : sf === 'mond' ? 'Krater (×2)' : sf === 'pilz' ? 'Lamellen' : sf === 'spirale' ? 'Rippen' : sf === 'falten' ? 'Falten' : 'Facetten rundum', 3, 40, 1, '') : ''}
      ${['spirale', 'welle', 'falten', 'facetten', 'mond'].includes(sf) ? range('amp', 'Tiefe', 0.5, 15, 0.5) : ''}
      ${sf === 'spirale' ? range('twist', 'Verdrehung', 0, 720, 5, '°') : ''}
      ${['welle', 'falten', 'facetten', 'waben', 'voronoi'].includes(sf) ? range('rows', sf === 'welle' ? 'Wellen' : 'Reihen', 2, 30, 1, '') : ''}
      ${sf === 'waben' || sf === 'voronoi' ? range('strut', 'Stegbreite', 2, 10, 0.5) : ''}
      ${sf === 'facetten' || sf === 'voronoi' || sf === 'mond' ? '<button class="btn" id="d-seed">🎲 Neu würfeln</button>' : ''}
      <h4>Licht &amp; Sockel</h4>
      <label class="inline"><b>Leuchtmittel</b><select id="d-light">${groups.map((g) => `<optgroup label="${g}">${LIGHTS.filter((l) => l.group === g && !l.column).map((l) => `<option value="${l.id}" ${l.id === s.lightId ? 'selected' : ''}>${l.icon} ${l.name}</option>`).join('')}</optgroup>`).join('')}</select></label>
      ${def.bulbs.length ? `<label class="inline"><b>Variante</b><select id="d-bulb">${def.bulbs.map((b) => `<option value="${b.id}" ${b.id === s.bulbId ? 'selected' : ''}>${b.name}</option>`).join('')}</select></label>` : ''}
      ${s.kind === 'pendant' && sf !== 'mond' && sf !== 'pilz' ? '' : range('baseH', 'Sockelhöhe', 18, 60, 1)}
      ${s.kind === 'pendant' && sf !== 'mond' && sf !== 'pilz' ? '' : `<label class="inline"><b>Bodenplatte</b><select id="d-join">${PLATE_JOINS.map((j) => `<option value="${j.id}" ${j.id === s.join ? 'selected' : ''}>${j.icon} ${j.name}</option>`).join('')}</select></label>`}
      <label class="inline"><b>Material</b><select id="d-mat">${MATERIALS.filter((m) => m.kind === 'FDM').map((m) => `<option value="${m.id}" ${m.id === s.material ? 'selected' : ''}>${m.name}</option>`).join('')}</select></label>
      ${advice()}`;
    const rebuild = () => { panel(); build(); };
    q('#d-go').onclick = () => { text = q<HTMLInputElement>('#d-text').value; const r = parseLamp(text, { ...DEFAULT_SPEC, material: s.material }); s = r.spec; understood = r.understood; unknown = r.unknown; rebuild(); };
    q<HTMLInputElement>('#d-text').onkeydown = (e) => { if (e.key === 'Enter') q('#d-go').click(); };
    P.querySelectorAll<HTMLButtonElement>('[data-ex]').forEach((b) => (b.onclick = () => { q<HTMLInputElement>('#d-text').value = b.dataset.ex!; q('#d-go').click(); }));
    P.querySelectorAll<HTMLButtonElement>('[data-sf]').forEach((b) => (b.onclick = () => { s.surface = b.dataset.sf as LampSpec['surface']; if (s.surface === 'mond') s.wall = Math.max(s.wall, 2); rebuild(); }));
    const ph = root.querySelector<HTMLInputElement>('#d-photo');
    if (ph) ph.onchange = async () => { const f = ph.files?.[0]; if (!f) return; useLithoPhoto(await createImageBitmap(f)); lithoName = f.name; rebuild(); };
    const ps = root.querySelector<HTMLButtonElement>('#d-psample');
    if (ps) ps.onclick = () => { useLithoPhoto(sampleImage('photo')); lithoName = 'Beispielbild'; rebuild(); };
    P.querySelectorAll<HTMLInputElement>('[data-r]').forEach((el) => (el.oninput = () => { q<HTMLInputElement>(`[data-v="${el.dataset.r}"]`).value = el.value; }, el.onchange = () => { (s as unknown as Record<string, number>)[el.dataset.r!] = +el.value; rebuild(); }));
    P.querySelectorAll<HTMLInputElement>('[data-v]').forEach((el) => (el.onchange = () => { (s as unknown as Record<string, number>)[el.dataset.v!] = Math.min(+el.max, Math.max(+el.min, +el.value)); rebuild(); }));
    const sel = (id: string, f: (v: string) => void) => { const e = root.querySelector<HTMLSelectElement>(id); if (e) e.onchange = () => { f(e.value); rebuild(); }; };
    sel('#d-kind', (v) => (s.kind = v as LampSpec['kind']));
    sel('#d-prof', (v) => (s.profile = v as LampSpec['profile']));
    sel('#d-light', (v) => { s.lightId = v; s.bulbId = LIGHTS.find((l) => l.id === v)!.bulbs[0]?.id ?? ''; });
    sel('#d-bulb', (v) => (s.bulbId = v));
    sel('#d-join', (v) => (s.join = v as LampSpec['join']));
    const ms = root.querySelector<HTMLSelectElement>('#d-mat'); if (ms) ms.onchange = () => { s.material = ms.value; panel(); };
    const sd = root.querySelector<HTMLButtonElement>('#d-seed'); if (sd) sd.onclick = () => { s.seed = Math.floor(Math.random() * 9999); rebuild(); };
  }

  const fname = () => `lampe-${s.surface}-${Math.round(s.h)}mm`;
  q('#d-3mf').onclick = () => outs.length && download(to3MFMulti(outs.map((o) => ({ mesh: o.mesh, name: o.name }))), fname() + '.3mf');
  q('#d-stl').onclick = () => outs.length && download(toBinarySTL(outs[0].mesh), fname() + '-schirm.stl', 'model/stl');
  q('#d-use').onclick = () => {
    if (!outs.length) return;
    // Teile nebeneinander legen
    let x = 0; const placed: IndexedMesh[] = [];
    for (const o of outs) {
      const p = new Float32Array(o.mesh.positions);
      for (let i = 0; i < p.length; i += 3) p[i] += x + o.size[0] / 2;
      placed.push({ positions: p, indices: o.mesh.indices }); x += o.size[0] + 10;
    }
    const mesh = mergeMeshes(placed);
    store.setModel({ index: 0, name: fname(), mesh, report: analyze(mesh), repaired: true });
    location.hash = '#lamp';
  };

  let started = false;
  return {
    refresh() {
      viewer.setPlate(store.printer.type === 'FDM' ? store.printer.volume : [256, 256, 256]);
      if (!started) { started = true; const r = parseLamp(text, s); s = r.spec; understood = r.understood; unknown = r.unknown; panel(); build(); }
      else panel();
    },
  };
}
