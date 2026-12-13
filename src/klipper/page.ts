import { BOARDS, shopLinks } from './boards';
import { generate, defaultConf, EXTRUDERS, SENSORS, PROBES, type KConf } from './generator';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const opt = (o: Record<string, string>, v: string) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
const lab = <T extends Record<string, { label: string }>>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.label]));

/** Tipps für Jens' vorhandene Drucker. */
const MINE = [
  { name: 'Bambu Lab P1S', klipper: 'Kein Klipper möglich – Bambu-Firmware ist geschlossen.', tips: [
    'Vor jedem neuen Filament „Flussdynamik“ (Pressure Advance) und „Flussrate“ in Bambu Studio/Orca kalibrieren.',
    'Für CF-/GF-Filamente gehärtete Düse und Extruderzahnrad nachrüsten – ab Werk ist Edelstahl verbaut.',
    'Carbon-Stangen alle paar Wochen mit trockenem Tuch reinigen, nicht ölen. Riemenspannung im Wartungsmenü prüfen.',
    'Bei PLA/PETG Deckel leicht öffnen oder Glasdeckel-Riser nutzen, damit es im Bauraum nicht zu warm wird.',
    'Eingangsformung (Vibrationskompensation) beim Kalibrieren mitlaufen lassen, nachdem etwas umgebaut wurde.',
  ] },
  { name: 'Creality K1 Max', klipper: 'Läuft mit einem von Creality angepassten Klipper. Mit Root-Zugang erweiterbar.', tips: [
    'Root-Zugang lässt sich in den Einstellungen des Druckers aktivieren (Creality weist auf Garantie-Einschränkungen hin). Neuere Mainboard-Revisionen sind teils nicht mehr rootbar – vorher Version prüfen.',
    'Danach installiert das „Creality Helper Script“ (Guilouz) Moonraker, Mainsail/Fluidd, nützliche Makros und Shaper-Grafiken.',
    'Wer fast originales Klipper will: „Simple AF“ (pellcorp/creality-wiki) ersetzt die Creality-Firmware, ist aber ein tiefer Eingriff.',
    'Ab Werk gehärtete Düse – CF-Filamente gehen direkt. Nach Hotend-Wechsel Z-Offset und Input Shaper neu kalibrieren.',
    'Riemen gleichmäßig spannen (Frequenz-App), danach Input Shaper erneut laufen lassen.',
  ] },
  { name: 'Elegoo Mars 2', klipper: 'Resin-Drucker – Klipper wird hier nicht verwendet.', tips: [
    'Belichtungszeit mit einer Test-Matrix je Resin bestimmen, Harz und Raum über 20 °C halten.',
    'FEP-Folie bei Trübung oder Kratzern tauschen, Bett mit dem Papiertest nivellieren.',
  ] },
  { name: 'Anycubic Photon Mono M7', klipper: 'Resin-Drucker – Klipper wird hier nicht verwendet.', tips: [
    'Belichtungstest je Resin, Release-Film regelmäßig prüfen.',
    'Teile 30–45° schräg stellen und Hohlkörper mit Ablauflöchern versehen (Saugnapf-Effekt).',
  ] },
];

export function mountKlipper(root: HTMLElement) {
  const c: KConf = defaultConf();
  let tab: 'gen' | 'mine' = 'gen';
  const render = () => {
    const r = generate(c);
    const b = BOARDS.find((x) => x.id === c.board)!;
    root.innerHTML = `<div class="scroll"><div class="wrap wide">
      <h2>⚙️ Drucker & Klipper optimieren</h2>
      <div class="seg tabs"><button data-tab="gen" class="${tab === 'gen' ? 'on' : ''}">printer.cfg erzeugen</button><button data-tab="mine" class="${tab === 'mine' ? 'on' : ''}">Meine Drucker</button></div>
      ${tab === 'mine' ? `<div class="recs" style="margin-top:14px">${MINE.map((m) => `<div class="rec"><div class="rec-head"><h3>${m.name}</h3></div><p class="muted">${m.klipper}</p><ul class="why">${m.tips.map((t) => `<li>✓ ${t}</li>`).join('')}</ul></div>`).join('')}
        <p class="muted">Für einen Umbau mit neuem Board wechsle zu „printer.cfg erzeugen“ oder in den Drucker-Baukasten.</p></div>` : `
      <p class="muted">Wähle Bauform, Board und Zubehör. Die Pinbelegung kommt aus den offiziellen Klipper-Vorlagen, Stellen mit „ERSETZEN“ musst du selbst ausfüllen.</p>
      <div class="kgrid"><div>
      <div class="form">
        <label>Name<input id="k-name" class="txt" value="${esc(c.name)}"></label>
        <div class="grid2">
          <label>Bauform<select id="k-kin">${opt({ corexy: 'CoreXY', cartesian: 'Kartesisch / Bettschubser' }, c.kin)}</select></label>
          <label>Bauraum X × Y × Z (mm)<span class="row3"><input id="k-x" type="number" value="${c.size[0]}"><input id="k-y" type="number" value="${c.size[1]}"><input id="k-z" type="number" value="${c.size[2]}"></span></label>
          <label>Board<select id="k-board">${BOARDS.map((x) => `<option value="${x.id}" ${x.id === c.board ? 'selected' : ''}>${x.name} – ${x.drivers} Treiber</option>`).join('')}</select></label>
          <label>Schrittmotor-Treiber<select id="k-driver">${opt({ tmc2209: 'TMC2209 (UART)', tmc5160: 'TMC5160 (SPI)' }, c.driver)}</select></label>
          <label>Z-Motoren<select id="k-zm">${opt({ 1: '1', 2: '2 (Z-Tilt)', 3: '3 (Z-Tilt)', 4: c.kin === 'corexy' ? '4 (Quad Gantry Level)' : '4 (Z-Tilt)' }, String(c.zMotors))}</select></label>
          <label>Z-Antrieb<select id="k-zd">${opt({ lead8: 'Trapezspindel T8 (8 mm Steigung)', lead2: 'Spindel T8×2', belt: 'Riemen 80:16 (Voron 2.4)' }, c.zDrive)}</select></label>
          <label>Riemenrad X/Y<select id="k-belt">${opt({ 20: 'GT2 20 Zähne', 16: 'GT2 16 Zähne' }, String(c.belt))}</select></label>
          <label>Extruder<select id="k-ex">${opt(lab(EXTRUDERS), c.extruder)}</select></label>
          <label>Toolhead-Board<select id="k-th">${opt({ none: 'Keins (alles am Hauptboard)', ebb: 'BTT EBB36/42 CAN' }, c.toolhead)}</select></label>
          <label>Hotend-Thermistor<select id="k-hs">${opt(lab(SENSORS), c.hotendSensor)}</select></label>
          <label>Bett-Thermistor<select id="k-bs">${opt(lab(SENSORS), c.bedSensor)}</select></label>
          <label>Z-Sensor<select id="k-probe">${opt(PROBES, c.probe)}</select></label>
          <label>Sensor-Versatz X / Y (mm)<span class="row3"><input id="k-ox" type="number" value="${c.probeOffset[0]}"><input id="k-oy" type="number" value="${c.probeOffset[1]}"></span></label>
          <label>Input Shaper (ADXL345)<select id="k-adxl">${opt({ none: 'Keiner', toolhead: 'Am Toolhead-Board', rpi: 'Am Raspberry Pi (SPI)', beacon: 'Beacon-Sensor' }, c.adxl)}</select></label>
          <label>Oberfläche<select id="k-ui">${opt({ mainsail: 'Mainsail', fluidd: 'Fluidd', none: 'Keine' }, c.ui)}</select></label>
          <label>Max. Geschwindigkeit: <b>${c.maxVel} mm/s</b><input id="k-vel" type="range" min="100" max="600" step="25" value="${c.maxVel}"></label>
          <label>Max. Beschleunigung: <b>${c.maxAccel} mm/s²</b><input id="k-acc" type="range" min="1000" max="20000" step="500" value="${c.maxAccel}"></label>
          <label>Motorstrom X/Y: <b>${c.iXY.toFixed(1)} A</b><input id="k-ixy" type="range" min="0.4" max="2" step="0.1" value="${c.iXY}"></label>
          <label>Motorstrom Z: <b>${c.iZ.toFixed(1)} A</b><input id="k-iz" type="range" min="0.3" max="1.5" step="0.1" value="${c.iZ}"></label>
          <label>Motorstrom Extruder: <b>${c.iE.toFixed(2)} A</b><input id="k-ie" type="range" min="0.2" max="1" step="0.05" value="${c.iE}"></label>
        </div>
        <div class="checks">
          <label><input type="checkbox" id="k-09" ${c.deg09 ? 'checked' : ''}> 0,9°-Motoren an X/Y</label>
          <label><input type="checkbox" id="k-fs" ${c.filamentSensor ? 'checked' : ''}> Filamentsensor</label>
          <label><input type="checkbox" id="k-mac" ${c.macros ? 'checked' : ''}> Makros (PRINT_START mit adaptivem Bed Mesh, PRINT_END, M600)</label>
        </div>
      </div>
      <div class="rec"><div class="rec-head"><h3>${b.name}</h3><span class="price">ca. ${b.price[0]}–${b.price[1]} € · ${shopLinks(b.name).map((l) => `<a href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`).join(' · ')}</span></div>
        <p class="muted">${b.mcu} · ${b.note}</p></div>
      ${r.warnings.length ? `<ul class="warn">${r.warnings.map((w) => `<li>⚠ ${w}</li>`).join('')}</ul>` : ''}
      <h4>Verkabelung</h4>
      <table class="stats">${r.wiring.map((w) => `<tr><td>${w.what}</td><td>${w.port}</td><td class="muted">${w.pins}</td></tr>`).join('')}</table>
      <h4>Inbetriebnahme</h4><ol class="log">${r.steps.map((s) => `<li>${s}</li>`).join('')}</ol>
      </div><div>
        <div class="toolbar plain"><b>printer.cfg</b><span class="spacer"></span><button class="btn" id="k-copy">Kopieren</button><button class="btn primary" id="k-dl">Herunterladen</button></div>
        <pre class="cfg" id="k-cfg">${esc(r.cfg)}</pre>
      </div></div>`}
    </div></div>`;
    const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((x) => (x.onclick = () => { tab = x.dataset.tab as typeof tab; render(); }));
    if (tab !== 'gen') return;
    const on = (id: string, f: (v: string, el: HTMLInputElement) => void) => { const el = q<HTMLInputElement>(id); el.onchange = () => { f(el.value, el); render(); }; };
    on('#k-name', (v) => (c.name = v));
    on('#k-kin', (v) => { c.kin = v as KConf['kin']; if (c.kin === 'cartesian') { c.zMotors = Math.min(c.zMotors, 2) as KConf['zMotors']; if (c.zDrive === 'belt') c.zDrive = 'lead8'; c.maxVel = 200; c.maxAccel = 3000; } });
    on('#k-x', (v) => (c.size[0] = +v)); on('#k-y', (v) => (c.size[1] = +v)); on('#k-z', (v) => (c.size[2] = +v));
    on('#k-board', (v) => (c.board = v)); on('#k-driver', (v) => (c.driver = v as KConf['driver']));
    on('#k-zm', (v) => (c.zMotors = +v as KConf['zMotors'])); on('#k-zd', (v) => (c.zDrive = v as KConf['zDrive']));
    on('#k-belt', (v) => (c.belt = +v as KConf['belt'])); on('#k-ex', (v) => (c.extruder = v as KConf['extruder']));
    on('#k-th', (v) => { c.toolhead = v as KConf['toolhead']; if (v === 'none' && c.adxl === 'toolhead') c.adxl = 'rpi'; });
    on('#k-hs', (v) => (c.hotendSensor = v as KConf['hotendSensor'])); on('#k-bs', (v) => (c.bedSensor = v as KConf['bedSensor']));
    on('#k-probe', (v) => (c.probe = v as KConf['probe'])); on('#k-ox', (v) => (c.probeOffset[0] = +v)); on('#k-oy', (v) => (c.probeOffset[1] = +v));
    on('#k-adxl', (v) => (c.adxl = v as KConf['adxl'])); on('#k-ui', (v) => (c.ui = v as KConf['ui']));
    on('#k-vel', (v) => (c.maxVel = +v)); on('#k-acc', (v) => (c.maxAccel = +v));
    on('#k-ixy', (v) => (c.iXY = +v)); on('#k-iz', (v) => (c.iZ = +v)); on('#k-ie', (v) => (c.iE = +v));
    on('#k-09', (_, el) => (c.deg09 = el.checked)); on('#k-fs', (_, el) => (c.filamentSensor = el.checked)); on('#k-mac', (_, el) => (c.macros = el.checked));
    q('#k-copy').onclick = () => navigator.clipboard?.writeText(r.cfg).then(() => (q('#k-copy').textContent = 'Kopiert ✓'));
    q('#k-dl').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([r.cfg], { type: 'text/plain' }));
      a.download = 'printer.cfg'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
  };
  render();
  return { refresh: render, apply: (p: Partial<KConf>) => { Object.assign(c, p); tab = 'gen'; } };
}
