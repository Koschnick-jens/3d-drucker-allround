import { FORMS, CATS, searchUrl, type Form, type Req, type Cat } from './data';
import { BOARDS } from '../klipper/boards';
import type { KConf } from '../klipper/generator';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 0 }) + ' €';

/** Zeichnet eine schematische Vorder- und Draufsicht. */
function drawing(f: Form, r: Req, probe: string, hasEbb: boolean): string {
  const S = r.size, frameXY = S + (f.id === 'v0' ? 110 : 170), frameZ = Math.round(S * f.zFactor + (f.id === 'v0' ? 180 : 250));
  const sc = 220 / Math.max(frameXY, frameZ);
  const W = frameXY * sc, H = frameZ * sc, bx = (frameXY - S) / 2 * sc, bw = S * sc;
  const slinger = f.kin === 'cartesian';
  const front = slinger ? `
    <rect x="10" y="${H * 0.25}" width="12" height="${H * 0.75}" class="fr"/><rect x="${W - 2}" y="${H * 0.25}" width="12" height="${H * 0.75}" class="fr"/>
    <rect x="10" y="${H * 0.25}" width="${W}" height="10" class="fr"/>
    <rect x="${10 + bx}" y="${H - 20}" width="${bw}" height="8" class="bed"/>
    <rect x="${10 + W / 2 - 14}" y="${H * 0.25 + 10}" width="28" height="26" class="th"/>
    <rect x="0" y="${H - 6}" width="${W + 20}" height="8" class="fr"/>`
    : `
    <rect x="10" y="0" width="${W}" height="${H}" class="frame"/>
    <rect x="${10 + bx}" y="${f.zDrive === 'belt' ? H * 0.82 : H * 0.55}" width="${bw}" height="8" class="bed"/>
    <rect x="16" y="${f.zDrive === 'belt' ? H * 0.45 : H * 0.18}" width="${W - 12}" height="8" class="gantry"/>
    <rect x="${10 + W / 2 - 14}" y="${(f.zDrive === 'belt' ? H * 0.45 : H * 0.18) + 8}" width="28" height="30" class="th"/>`;
  const zMarks = Array.from({ length: f.zMotors }, (_, i) => {
    const x = slinger ? (i === 0 ? 16 : W + 4) : 10 + (W / (f.zMotors + 1)) * (i + 1);
    return `<rect x="${x - 6}" y="${H - 14}" width="12" height="12" class="mot"/>`;
  }).join('');
  const top = f.kin === 'corexy' ? `
    <rect x="10" y="10" width="${W}" height="${W}" class="frame"/>
    <rect x="${10 + bx}" y="${10 + bx}" width="${bw}" height="${bw}" class="bed"/>
    <polyline points="${18},${18} ${W + 2},${18} ${W + 2},${W + 2} ${W / 2 + 10},${W / 2 + 10} 18,18" class="belt"/>
    <polyline points="${W + 2},${18} 18,18 18,${W + 2} ${W / 2 + 10},${W / 2 + 10} ${W + 2},18" class="belt b2"/>
    <rect x="12" y="12" width="12" height="12" class="mot"/><rect x="${W - 4}" y="12" width="12" height="12" class="mot"/>
    <rect x="${W / 2 - 4}" y="${W / 2 - 4}" width="28" height="28" class="th"/>`
    : `
    <rect x="10" y="10" width="${W}" height="${W}" class="frame"/>
    <rect x="${10 + bx}" y="${10 + bx}" width="${bw}" height="${bw}" class="bed"/>
    <line x1="${10 + W / 2}" y1="14" x2="${10 + W / 2}" y2="${W + 6}" class="belt"/>
    <rect x="${W / 2 + 4}" y="${W - 4}" width="12" height="12" class="mot"/>
    <rect x="${W / 2 - 4}" y="${W / 2 - 4}" width="28" height="28" class="th"/>`;
  const label = (x: number, y: number, t: string) => `<text x="${x}" y="${y}">${esc(t)}</text>`;
  return `<svg class="draw" viewBox="0 0 ${2 * W + 260} ${Math.max(H, W) + 70}" xmlns="http://www.w3.org/2000/svg">
    <g transform="translate(10,30)">${front}${zMarks}${label(10, -10, 'Vorderansicht')}${label(10, H + 22, `Rahmen ca. ${frameXY} × ${frameXY} × ${frameZ} mm`)}</g>
    <g transform="translate(${W + 80},30)">${top}${label(10, -10, f.kin === 'corexy' ? 'Draufsicht (CoreXY-Riemen)' : 'Draufsicht (Y-Bett)')}${label(10, W + 32, `Bauraum ${S} × ${S} mm · ${probe}${hasEbb ? ' · CAN-Toolhead' : ''}`)}</g>
  </svg>`;
}

export function mountBuilder(root: HTMLElement, toKlipper: (c: Partial<KConf>) => void) {
  let formId = 'trident';
  const req: Req = { size: 300, enclosure: true, shaper: true, camera: true, probe: true, toolheadCan: true, speed: 'schnell', filamentSensor: true, screen: false };
  const picks: Record<string, string> = {};
  let step = 0;
  const form = () => FORMS.find((f) => f.id === formId)!;
  const cats = () => CATS.filter((c) => !c.show || c.show(form(), req));
  const pickOf = (c: Cat) => { const opts = c.options(form(), req); const id = picks[c.id] ?? c.pick?.(form(), req) ?? opts[0].id; return opts.find((o) => o.id === id) ?? opts[0]; };

  const list = () => cats().map((c) => { const o = pickOf(c); const q = c.qty(form(), req); return { cat: c, o, q, lo: o.price[0] * q, hi: o.price[1] * q }; }).filter((x) => x.q > 0);

  const toConf = (): Partial<KConf> => {
    const f = form(), sel = (id: string) => { const c = CATS.find((x) => x.id === id)!; return (!c.show || c.show(f, req)) ? pickOf(c).id : ''; };
    const probe = sel('probe'), th = sel('toolhead'), ex = sel('extruder'), mxy = sel('mxy');
    const ebb = th === 'ebb36' || th === 'ebb42';
    const pmap: Record<string, KConf['probe']> = { beacon: 'beacon', eddy: 'eddy', tap: 'klicky', klicky: 'klicky', bltouch: 'bltouch', ind: 'inductive' };
    const sp = { normal: [250, 4000], schnell: [350, 8000], 'sehr schnell': [500, 15000] }[req.speed];
    return {
      name: `${f.name.split(' (')[0]} ${req.size}`, kin: f.kin, size: [req.size, req.size, Math.round(req.size * f.zFactor)], board: sel('board'),
      driver: mxy === 'ldo2804' ? 'tmc5160' : 'tmc2209', zMotors: f.zMotors, zDrive: f.zDrive, deg09: mxy === 'ldo09',
      extruder: ex === 'cw2' ? 'cw2' : ex === 'orbiter' ? 'orbiter2' : 'generic', toolhead: ebb ? 'ebb' : 'none',
      probe: pmap[probe] ?? 'endstop', adxl: !req.shaper ? 'none' : ebb ? 'toolhead' : probe === 'beacon' ? 'beacon' : 'rpi',
      filamentSensor: req.filamentSensor, maxVel: sp[0], maxAccel: sp[1], iXY: mxy === 'ldo2804' ? 1.6 : mxy === 'so2004' || mxy === 'ldo09' ? 1.0 : 1.2,
    };
  };

  const render = () => {
    const f = form(), cs = cats();
    const total = cs.length + 3;
    const stepName = step === 0 ? 'Bauform' : step === 1 ? 'Vorgaben' : step < total - 1 ? cs[step - 2].title : 'Ergebnis';
    let body = '';
    if (step === 0) body = `<div class="recs">${FORMS.map((x) => `<button class="orient ${x.id === formId ? 'on' : ''}" data-form="${x.id}"><b>${x.name}</b><span>${x.desc}</span><span>${x.zMotors} Z-Motor${x.zMotors > 1 ? 'en' : ''} · Bauraum ${x.sizes.join(' / ')} mm</span></button>`).join('')}</div>`;
    else if (step === 1) body = `<div class="form">
        <label>Bauraum<div class="chips">${f.sizes.map((s) => `<button class="chip ${s === req.size ? 'on' : ''}" data-size="${s}">${s} mm</button>`).join('')}</div></label>
        <label>Geschwindigkeit<div class="chips">${(['normal', 'schnell', 'sehr schnell'] as const).map((s) => `<button class="chip ${s === req.speed ? 'on' : ''}" data-speed="${s}">${s}</button>`).join('')}</div></label>
        <div class="checks">${([['enclosure', 'Gehäuse (ABS/ASA)'], ['shaper', 'Input Shaping (ADXL345)'], ['probe', 'Auto-Level / Bed Mesh'], ['toolheadCan', 'Toolhead-Board (CAN)'], ['camera', 'Kamera'], ['screen', 'Touch-Display'], ['filamentSensor', 'Filamentsensor']] as const).map(([k, l]) => `<label><input type="checkbox" data-req="${k}" ${req[k] ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>`;
    else if (step < total - 1) {
      const c = cs[step - 2], cur = pickOf(c), q = c.qty(f, req);
      body = `<p class="muted">${c.why} Menge: ${q} ${c.unit ?? 'Stück'}. Preise sind Richtwerte – über die Links aktuelle Angebote vergleichen.</p>
      <div class="recs">${c.options(f, req).slice(0, 10).map((o) => `<div class="rec ${o.id === cur.id ? 'top' : ''} ${o.tags?.length ? 'no' : ''}"><div class="rec-head">
        <button class="chip ${o.id === cur.id ? 'on' : ''}" data-pick="${c.id}:${o.id}">${o.id === cur.id ? '✓ gewählt' : 'wählen'}</button><h3>${esc(o.name)}</h3>
        <span class="price">ca. ${o.price[0]}–${o.price[1]} €${q > 1 ? ` je Stück` : ''}</span></div>
        <p class="muted">${esc(o.note)} · ${searchUrl(o.search ?? o.name.replace(/\(.*?\)/g, '')).map((l) => `<a href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`).join(' · ')}</p></div>`).join('')}</div>`;
    } else {
      const L = list(), lo = L.reduce((a, x) => a + x.lo, 0), hi = L.reduce((a, x) => a + x.hi, 0);
      const probeName = (() => { const c = CATS.find((x) => x.id === 'probe')!; return req.probe ? pickOf(c).name.split(' (')[0] : 'ohne Z-Sensor'; })();
      const th = req.toolheadCan ? pickOf(CATS.find((x) => x.id === 'toolhead')!).id : '';
      const notes: string[] = [];
      const board = BOARDS.find((b) => b.id === pickOf(CATS.find((x) => x.id === 'board')!).id)!;
      const need = f.zMotors + 2 + (th.startsWith('ebb') ? 0 : 1);
      if (board.drivers < need) notes.push(`${board.name} hat nur ${board.drivers} Treiber, gebraucht werden ${need}.`);
      if (req.probe && pickOf(CATS.find((x) => x.id === 'probe')!).id === 'cartographer') notes.push('Cartographer hat ein eigenes Klipper-Modul – den Config-Abschnitt aus der Cartographer-Doku ergänzen.');
      if (th && !th.startsWith('ebb')) notes.push('Für dieses Toolhead-Board die Pins aus der Herstellerdoku eintragen (der Generator kennt EBB36/42).');
      if (pickOf(CATS.find((x) => x.id === 'bed')!).id === 'ac') notes.push('230-V-Heizbett: Schutzleiter am Rahmen und Bett, SSR und Thermosicherung – Elektrik nur mit Fachkenntnis.');
      body = `${drawing(f, req, probeName, th.startsWith('ebb'))}
        ${notes.length ? `<ul class="warn">${notes.map((n) => `<li>⚠ ${n}</li>`).join('')}</ul>` : ''}
        <h4>Teileliste</h4>
        <table class="stats parts"><tr><th>Bereich</th><th>Teil</th><th>Menge</th><th>Preis ca.</th><th>Bezug</th></tr>
        ${L.map((x) => `<tr><td>${x.cat.title}</td><td>${esc(x.o.name)}</td><td>${x.q}</td><td>${eur(x.lo)}–${eur(x.hi)}</td><td>${searchUrl(x.o.name.replace(/\(.*?\)/g, '')).map((l) => `<a href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`).join(' ')}</td></tr>`).join('')}
        <tr><td></td><td><b>Summe</b></td><td></td><td><b>${eur(lo)}–${eur(hi)}</b></td><td></td></tr></table>
        <p class="muted">Richtpreise, nicht live abgefragt. Versand und Zoll kommen dazu.</p>
        <h4>Druckbare Teile</h4><ul class="log">${f.printed.map((p) => `<li><a href="${p.url}" target="_blank" rel="noopener">${p.name}</a></li>`).join('')}
          <li>Eckwinkel 2020, Kabelclips und Füße: im Menü <a href="#generator">Generatoren</a></li></ul>
        <p class="muted">Druckteile in ASA oder ABS mit 4 Wänden und 40 % Infill drucken (Voron-Vorgabe).</p>
        <div class="toolbar plain"><button class="btn" id="b-csv">Teileliste als CSV</button><button class="btn primary" id="b-klipper">printer.cfg für diesen Drucker erzeugen →</button></div>`;
    }
    root.innerHTML = `<div class="scroll"><div class="wrap">
      <h2>🛠️ Drucker-Baukasten</h2>
      <div class="steps">${Array.from({ length: total }, (_, i) => `<button class="${i === step ? 'on' : i < step ? 'done' : ''}" data-step="${i}" title="${i === 0 ? 'Bauform' : i === 1 ? 'Vorgaben' : i < total - 1 ? cs[i - 2].title : 'Ergebnis'}">${i + 1}</button>`).join('')}</div>
      <h3>Schritt ${step + 1}: ${stepName}</h3>
      ${body}
      <div class="toolbar plain nav2">${step > 0 ? '<button class="btn" id="b-back">← Zurück</button>' : ''}<span class="spacer"></span>${step < total - 1 ? '<button class="btn primary" id="b-next">Weiter →</button>' : ''}</div>
    </div></div>`;

    const q = <T extends HTMLElement>(s: string) => root.querySelector(s) as T | null;
    root.querySelectorAll<HTMLButtonElement>('[data-form]').forEach((b) => (b.onclick = () => { formId = b.dataset.form!; const fs = form().sizes; if (!fs.includes(req.size)) req.size = fs[Math.min(1, fs.length - 1)]; for (const k of Object.keys(picks)) delete picks[k]; render(); }));
    root.querySelectorAll<HTMLButtonElement>('[data-size]').forEach((b) => (b.onclick = () => { req.size = +b.dataset.size!; render(); }));
    root.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => (b.onclick = () => { req.speed = b.dataset.speed as Req['speed']; delete picks.mxy; delete picks.hotend; render(); }));
    root.querySelectorAll<HTMLInputElement>('[data-req]').forEach((el) => (el.onchange = () => { (req as unknown as Record<string, boolean>)[el.dataset.req!] = el.checked; render(); }));
    root.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((b) => (b.onclick = () => { const [c, o] = b.dataset.pick!.split(':'); picks[c] = o; render(); }));
    root.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b) => (b.onclick = () => { step = +b.dataset.step!; render(); }));
    const back = q('#b-back'); if (back) back.onclick = () => { step--; render(); };
    const next = q('#b-next'); if (next) next.onclick = () => { step++; render(); root.querySelector('.scroll')?.scrollTo(0, 0); };
    const csv = q('#b-csv');
    if (csv) csv.onclick = () => {
      const rows = [['Bereich', 'Teil', 'Menge', 'Preis min €', 'Preis max €'], ...list().map((x) => [x.cat.title, x.o.name, String(x.q), String(x.lo), String(x.hi)])];
      const text = '﻿' + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = `teileliste-${formId}-${req.size}.csv`; a.click();
    };
    const kl = q('#b-klipper'); if (kl) kl.onclick = () => toKlipper(toConf());
  };
  render();
  return { refresh: render };
}
