/** Bauanleitung (Markdown) und ESPHome-Konfiguration passend zur gewählten Bestückung. */
import type { Volt } from './data';

export interface GuideItem { name: string; qty?: number; note?: string; meters?: number }
export interface GuideCtx {
  title: string;
  volt: Volt | null; watt: number;
  lights: { name: string; bulb: string; volt: number; watt: number }[];
  strips: { name: string; volt: number; lenMm: number; leds: number; addr: boolean; channels: number; rgbw: boolean; chip: string }[];
  switchName: string | null; touch: boolean;
  esp: boolean; usb: string | null; join: string; material: string; plinth: boolean;
  parts: GuideItem[]; steps: string[]; cautions: string[];
}

const fmt = (n: number, d = 1) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });

/** Leiterquerschnitt für kurze Leitungen (bis ca. 1 m) im Gerät, Kupfer, konservativ. */
export function wireFor(amp: number, volt: number | null): { mm2: number; awg: string; text: string } {
  if (volt === 230) return { mm2: 0.75, awg: '18', text: 'Netzleitung H03VV-F 2 × 0,75 mm² (bis 6 A), Fassungsanschluss mit hitzefester Litze (Silikon) 0,75 mm²' };
  const t: [number, number, string][] = [[1, 0.25, '24'], [2, 0.5, '20'], [3, 0.75, '18'], [5, 1.0, '18/17'], [8, 1.5, '16'], [12, 2.5, '14']];
  const r = t.find(([a]) => amp <= a) ?? t[t.length - 1];
  return { mm2: r[1], awg: r[2], text: `${fmt(r[1], 2)} mm² (AWG ${r[2]})` };
}
const FUSES = [0.5, 1, 1.5, 2, 3, 4, 5, 7.5, 10];
export const fuseFor = (amp: number) => FUSES.find((f) => f >= amp * 1.3) ?? 10;
/** Spannungsabfall hin und zurück (V) für Länge L (m), Strom I, Querschnitt A (mm²). */
export const vDrop = (Lm: number, I: number, A: number) => (2 * Lm * I * 0.0175) / A;

export function makeGuide(c: GuideCtx): string {
  const v = c.volt;
  const I = v ? c.watt / v : 0;
  const wire = wireFor(I, v);
  const L: string[] = [];
  L.push(`# Bauanleitung: ${c.title}`, '', `Erstellt mit KoschiPrint am ${new Date().toLocaleDateString('de-DE')}. Alle Maße sind Richtwerte – Bauteile vor dem Druck nachmessen.`, '');
  L.push('> ⚠ **Strom ist gefährlich.** KoschiPrint liefert nur Positionierung und Konstruktion. Elektrischer Anschluss und Zusammenbau erfolgen auf eigene Gefahr. Arbeiten an 230 V nur durch eine Elektrofachkraft. Gedruckte Kunststoffe sind brennbar – nur LED-Leuchtmittel verwenden und die Erwärmung in der ersten Stunde selbst prüfen.', '');
  L.push('## Überblick', '', `| | |`, `|---|---|`, `| Spannung | ${v ? v + ' V' : '–'} |`, `| Leistung | ca. ${fmt(c.watt)} W |`, `| Strom | ca. ${fmt(I, 2)} A |`, `| Material | ${c.material} |`, `| Bodenplatte | ${c.join}${c.plinth ? ' (im Sockel unter der Figur)' : ''} |`, `| Versorgung | ${c.usb ?? (v === 230 ? 'Netzkabel mit Stecker' : 'Kabel durch den Kabelschlitz')} |`, `| Steuerung | ${c.esp ? 'ESP32-C3 SuperMini (ESPHome/WLED)' : c.switchName ?? 'ohne'} |`, '');
  L.push('## Stückliste mit Bezugsquellen', '', `Richtpreise, Stand ${PRICE_DATE} – nicht live abgefragt, ohne Versand. Preise schwanken stark; AliExpress meist am günstigsten, aber 1–3 Wochen Lieferzeit.`, '', '| Anzahl | Teil | Hinweis | Richtpreis | Bezugsquelle |', '|---|---|---|---|---|');
  let lo = 0, hi = 0;
  for (const p of c.parts) {
    const pr = priceOf(p.name, p.qty ?? 1, p.meters);
    if (pr) { lo += pr.lo; hi += pr.hi; }
    L.push(`| ${p.qty ?? 1} | ${p.name} | ${p.note ?? ''} | ${pr ? `${eur(pr.lo, pr.hi)} (${pr.unit})` : '–'} | ${pr ? pr.links.map((l) => `[${l.label}](${l.url})`).join(' · ') : ''} |`);
  }
  L.push(`| | **Summe** | ohne Filament und Netzteil-Reserve | **${eur(lo, hi)}** | |`);
  L.push('', '## Kabel & Absicherung', '');
  L.push(`- **Versorgungsleitung:** ${wire.text}.`);
  if (v && v !== 230) {
    L.push(`- **Sicherung:** ${fmt(fuseFor(I), 1)} A (träge, z. B. Feinsicherung im Halter oder Polyfuse) direkt hinter der Buchse.`);
    L.push(`- **Spannungsabfall** bei 1 m Leitung: ${fmt(vDrop(1, I, wire.mm2), 2)} V – ${vDrop(1, I, wire.mm2) > v * 0.05 ? 'mehr als 5 %: dickeres Kabel oder kürzer führen.' : 'unkritisch.'}`);
    L.push('- **Datenleitung (adressierbare LEDs) und Touch-Sensor:** 0,14 mm² (AWG 26) reicht.');
    if (c.usb) {
      const cap = /usb-c/i.test(c.usb) ? 3 : /micro/i.test(c.usb) ? 1.8 : /usb-a|usb-b/i.test(c.usb) ? 2.4 : 5;
      L.push(`- **Buchse ${c.usb}:** ${I > cap ? `⚠ Strom (${fmt(I, 2)} A) über dem, was die Buchse/Netzteile üblich liefern (~${cap} A) – Helligkeit begrenzen (WLED/ESPHome Stromlimit) oder Hohlstecker-Netzteil.` : `ausreichend (bis ca. ${cap} A, Netzteil mit mind. ${fmt(Math.max(1, I * 1.3), 1)} A verwenden).`}`);
    }
  }
  L.push('- Lötstellen mit Schrumpfschlauch isolieren, Kabel im Hohlraum mit Knoten oder Kabelbinder zugentlasten.', '');
  L.push('## Leuchtmittel', '');
  for (const l of c.lights) L.push(`- ${l.name}: ${l.bulb} (${l.volt} V, ${fmt(l.watt)} W)`);
  for (const s of c.strips) L.push(`- ${s.name}, ${s.volt} V, ${fmt(s.lenMm / 10, 0)} cm${s.leds ? `, ${s.leds} LEDs` : ''}`);
  if (!c.lights.length && !c.strips.length) L.push('- (noch keins gesetzt)');
  L.push('', '## Aufbau Schritt für Schritt', '');
  const st: string[] = [
    'Teile drucken: Figur/Lampe und Bodenplatte (3MF aus KoschiPrint). Figur mit den Öffnungen nach unten, Platte flach.',
    'Stützen entfernen, Öffnungen (Fassung, Kabelkanal, Buchse) mit Bohrer/Feile nacharbeiten und Bauteile probehalber einsetzen.',
    ...(c.touch ? ['Touch-Sensor (TTP223) von innen in die Klick-Halterung drücken – Sensorfläche zur Außenwand.'] : []),
    ...(c.usb ? [`Buchse ${c.usb} von innen in die Öffnung setzen und mit Heißkleber oder 2K-Kleber fixieren.`] : []),
    ...(c.esp ? ['ESP32-C3 SuperMini programmieren (siehe unten), dann in die Schienen auf der Bodenplatte schieben.'] : []),
    ...c.steps,
    'Kabel durch den Kanal in den Hohlraum führen, Zugentlastung setzen.',
    'Probelauf bei offener Lampe: 1 Stunde leuchten lassen, Temperatur an Fassung und Figur mit der Hand/einem Thermometer prüfen.',
    'Bodenplatte einsetzen bzw. einklicken.',
  ];
  st.forEach((s, i) => L.push(`${i + 1}. ${s}`));
  if (c.cautions.length) { L.push('', '## Achtung', ''); for (const x of c.cautions) L.push(`- ⚠ ${x}`); }
  if (c.esp) {
    L.push('', '## ESP32-C3 programmieren', '',
      '**Variante A – ESPHome (Home Assistant):** Die Datei `lampe.yaml` (Download in KoschiPrint) im ESPHome-Dashboard als neues Gerät einfügen, WLAN-Daten in `secrets.yaml` eintragen (wifi_ssid / wifi_password), per USB das erste Mal flashen, danach per WLAN.',
      '',
      '**Variante B – WLED (nur adressierbare LEDs):** https://install.wled.me im Chrome öffnen, ESP per USB verbinden, installieren. Danach in WLED → Config → LED Preferences:',
      `- Datenpin: GPIO 10, LED-Typ: ${c.strips.find((s) => s.addr)?.chip ?? 'WS281x'}, Anzahl: ${c.strips.reduce((a, s) => a + s.leds, 0) || 'siehe Streifen'}`,
      `- Stromlimit (ABL): ${Math.round(Math.min(I, 2.5) * 1000)} mA`,
      ...(c.touch ? ['- Button 0: GPIO 4, Typ „Touch/Push“ – Antippen schaltet Ein/Aus'] : []),
      '', '**Pinbelegung ESP32-C3 SuperMini:** GPIO 10 = LED-Daten · GPIO 5/6/7/3/1 = PWM-Kanäle (MOSFET-Gates) · GPIO 4 = Touch · 5V/GND = Versorgung. GPIO 2, 8 und 9 frei lassen (Boot-Pins).');
  }
  L.push('', '---', 'KoschiPrint – Lampenbau. Angaben ohne Gewähr.');
  return L.join('\n');
}

/** ESPHome-YAML für ESP32-C3 SuperMini passend zu Streifen/Kanälen und Touch. WLAN-Daten bleiben in secrets.yaml. */
export function makeEsphome(c: GuideCtx): string {
  const name = c.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'koschi-lampe';
  const y: string[] = [
    '# ESPHome-Konfiguration aus KoschiPrint – ESP32-C3 SuperMini',
    '# WLAN-Daten NICHT hier eintragen, sondern in secrets.yaml (wifi_ssid, wifi_password).',
    'esphome:', `  name: ${name}`, `  friendly_name: ${c.title.replace(/[:#]/g, ' ')}`, '',
    'esp32:', '  board: esp32-c3-devkitm-1', '  framework:', '    type: esp-idf', '',
    'logger:', 'api:', 'ota:', '  - platform: esphome', '',
    'wifi:', '  ssid: !secret wifi_ssid', '  password: !secret wifi_password', '  ap:', `    ssid: "${name}-setup"`, '',
    'captive_portal:', '',
  ];
  const addr = c.strips.filter((s) => s.addr);
  const pwm = c.strips.filter((s) => !s.addr);
  const lights: string[] = [];
  const outputs: string[] = [];
  const v = c.volt ?? 5, I = c.volt ? c.watt / c.volt : 1;
  if (addr.length) {
    const leds = addr.reduce((a, s) => a + s.leds, 0) || 30;
    const rgbw = addr.some((s) => s.rgbw);
    lights.push('  - platform: esp32_rmt_led_strip', '    id: leds', '    name: "Licht"', '    pin: GPIO10', `    num_leds: ${leds}`,
      `    chipset: ${rgbw ? 'SK6812' : 'WS2812'}`, `    channel_colors: ${rgbw ? 'GRBW' : 'GRB'}`, '    restore_mode: RESTORE_DEFAULT_OFF',
      '    power_estimation:', `      max_current_ma: ${Math.round(Math.min(I, 2.5) * 1000)}`,
      '    effects:', '      - addressable_rainbow:', '      - addressable_color_wipe:', '      - addressable_twinkle:', '      - addressable_fireworks:');
  }
  const ch = Math.max(0, ...pwm.map((s) => s.channels), c.lights.some((l) => l.volt !== 230) && !addr.length && !pwm.length ? 1 : 0);
  if (ch > 0) {
    const pins = ['GPIO5', 'GPIO6', 'GPIO7', 'GPIO3', 'GPIO1'];
    const ids = ch === 1 ? ['out_w'] : ch === 2 ? ['out_cw', 'out_ww'] : ch === 3 ? ['out_r', 'out_g', 'out_b'] : ch === 4 ? ['out_r', 'out_g', 'out_b', 'out_w'] : ['out_r', 'out_g', 'out_b', 'out_cw', 'out_ww'];
    ids.forEach((id, i) => outputs.push('  - platform: ledc', `    id: ${id}`, `    pin: ${pins[i]}`, '    frequency: 1220Hz'));
    const head = (pf: string) => ['  - platform: ' + pf, '    id: leds', '    name: "Licht"', '    restore_mode: RESTORE_DEFAULT_OFF'];
    if (ch === 1) lights.push(...head('monochromatic'), '    output: out_w');
    if (ch === 2) lights.push(...head('cwww'), '    cold_white: out_cw', '    warm_white: out_ww', '    cold_white_color_temperature: 6500 K', '    warm_white_color_temperature: 2700 K', '    constant_brightness: true');
    if (ch === 3) lights.push(...head('rgb'), '    red: out_r', '    green: out_g', '    blue: out_b');
    if (ch === 4) lights.push(...head('rgbw'), '    red: out_r', '    green: out_g', '    blue: out_b', '    white: out_w');
    if (ch === 5) lights.push(...head('rgbww'), '    red: out_r', '    green: out_g', '    blue: out_b', '    cold_white: out_cw', '    warm_white: out_ww', '    cold_white_color_temperature: 6500 K', '    warm_white_color_temperature: 2700 K');
  }
  if (outputs.length) y.push('output:', ...outputs, '');
  if (lights.length) y.push('light:', ...lights, '');
  else y.push(`# Keine per ESP steuerbaren LEDs gewählt (${v} V). Für 230 V: zugelassenes Modul (z. B. Shelly) verwenden.`, '');
  if (c.touch) y.push('binary_sensor:', '  - platform: gpio', '    name: "Touch"', '    pin: GPIO4', '    filters:', '      - delayed_on: 30ms', '    on_press:', ...(lights.length ? ['      - light.toggle: leds'] : ['      - logger.log: "Touch"']), '');
  return y.join('\n');
}

// ---------- Bezugsquellen & Richtpreise ----------
/** Stand der Richtpreise (nicht live abgefragt, ohne Versand). */
export const PRICE_DATE = 'Dezember 2026';
interface PriceRule { re: RegExp; p: [number, number]; per?: 'm' | 'Stk'; q: string }
/** Typische Preise in Euro je Stück bzw. je Meter (Amazon/AliExpress/Elektronik-Versender). */
const PRICES: PriceRule[] = [
  { re: /ESP32-C3/i, p: [3, 6], q: 'ESP32-C3 SuperMini' },
  { re: /Shelly/i, p: [14, 22], q: 'Shelly 1 Mini Gen3' },
  { re: /TTP223|Touch-Sensor/i, p: [0.5, 2], q: 'TTP223 Touch Modul' },
  { re: /LED-Filament|Filament 3 V|flexib/i, p: [1, 3], q: 'flexibles LED Filament 3V' },
  { re: /WS2815/i, p: [12, 25], per: 'm', q: 'WS2815 LED Streifen 12V' },
  { re: /SK6812/i, p: [10, 20], per: 'm', q: 'SK6812 RGBW LED Streifen' },
  { re: /Ring/i, p: [2, 6], q: 'WS2812B LED Ring' },
  { re: /WS2812|adressierbar|Lichtsäule/i, p: [6, 15], per: 'm', q: 'WS2812B LED Streifen 5V 60 LED' },
  { re: /RGB\s*\+\s*CCT|RGBCCT/i, p: [10, 20], per: 'm', q: 'RGB CCT LED Streifen' },
  { re: /RGBW/i, p: [8, 18], per: 'm', q: 'RGBW LED Streifen' },
  { re: /LED-Streifen.*RGB|RGB.*Streifen/i, p: [5, 12], per: 'm', q: 'RGB LED Streifen' },
  { re: /LED-Streifen.*CCT/i, p: [5, 12], per: 'm', q: 'CCT LED Streifen' },
  { re: /LED-Streifen/i, p: [3, 8], per: 'm', q: 'LED Streifen einfarbig' },
  { re: /Fassung.*GU10|GU10.*Fassung/i, p: [1.5, 4], q: 'GU10 Keramikfassung' },
  { re: /Fassung.*E27/i, p: [2, 6], q: 'E27 Fassung Gewinde' },
  { re: /Fassung.*E14/i, p: [2, 5], q: 'E14 Fassung Gewinde' },
  { re: /Fassung.*G9/i, p: [1, 3], q: 'G9 Keramikfassung' },
  { re: /^Fassung/i, p: [1.5, 5], q: 'Lampenfassung Keramik' },
  { re: /COB/i, p: [2, 6], q: 'COB LED Modul' },
  { re: /Teelicht/i, p: [0.5, 2], q: 'LED Teelicht' },
  { re: /E27/i, p: [3, 8], q: 'E27 LED Lampe' },
  { re: /E14/i, p: [3, 7], q: 'E14 LED Lampe' },
  { re: /GU10/i, p: [2, 6], q: 'GU10 LED' },
  { re: /G9/i, p: [2, 5], q: 'G9 LED' },
  { re: /Buchse.*Micro/i, p: [0.3, 1.5], q: 'Micro USB Buchse Einbau' },
  { re: /Buchse.*USB-C/i, p: [0.5, 2], q: 'USB-C Buchse Einbau Platine' },
  { re: /Buchse.*USB-A/i, p: [0.5, 2], q: 'USB-A Buchse Einbau' },
  { re: /Buchse.*USB-B/i, p: [1, 3], q: 'USB-B Buchse Einbau' },
  { re: /Buchse.*Hohl|Hohlstecker/i, p: [0.5, 2], q: 'Hohlstecker Buchse 5,5 x 2,1 Einbau' },
  { re: /USB-C-Netzteil/i, p: [6, 15], q: 'USB-C Netzteil 5V 3A' },
  { re: /Steckernetzteil/i, p: [8, 20], q: 'Steckernetzteil 12V' },
  { re: /Batterie|Akku|TP4056/i, p: [1, 5], q: 'TP4056 USB-C Ladeplatine' },
  { re: /Zuleitung mit Stecker/i, p: [4, 10], q: 'Zuleitung mit Stecker Schnurschalter' },
  { re: /Wago/i, p: [3, 6], q: 'Wago 221 Set' },
  { re: /Zugentlastung|Kabelverschraubung/i, p: [1, 3], q: 'Kabelverschraubung PG7' },
  { re: /Step-down|Mini-360/i, p: [0.5, 2], q: 'Mini-360 Step down' },
  { re: /Pegelwandler|74AHCT125/i, p: [0.5, 2], q: 'SN74AHCT125 Pegelwandler' },
  { re: /MOSFET/i, p: [0.8, 3], q: 'MOSFET Modul IRLZ44N' },
  { re: /Widerstand|Elko/i, p: [0.5, 2], q: 'Elko 1000uF 10V' },
  { re: /SP110E|Controller/i, p: [5, 12], q: 'SP110E Bluetooth LED Controller' },
  { re: /Dimmer/i, p: [3, 8], q: 'Mini LED Dimmer 12V' },
  { re: /Gewindeeinsatz/i, p: [0.1, 0.3], q: 'Gewindeeinsatz M3 Senkkopfschraube Set' },
  { re: /Magnet/i, p: [0.1, 0.3], q: 'Neodym Magnet 6x2' },
  { re: /Taster/i, p: [2, 6], q: 'Taster 16mm Metall' },
  { re: /Wippschalter/i, p: [0.5, 2], q: 'Wippschalter Mini' },
  { re: /Schnurschalter/i, p: [2, 5], q: 'Schnurschalter' },
  { re: /Drehregler|Poti|Encoder/i, p: [0.5, 2], q: 'Drehencoder KY-040' },
  { re: /Sicherung/i, p: [1, 3], q: 'Feinsicherung Halter Kabel' },
  { re: /Litze/i, p: [3, 8], q: 'Litze Silikon Kabel Set' },
  { re: /Schrumpfschlauch|Kabelbinder/i, p: [3, 8], q: 'Schrumpfschlauch Set' },
];
export interface PriceInfo { lo: number; hi: number; unit: string; links: { label: string; url: string }[] }
const shops = (q: string) => [
  { label: 'Amazon', url: `https://www.amazon.de/s?k=${encodeURIComponent(q)}` },
  { label: 'AliExpress', url: `https://www.aliexpress.com/wholesale?SearchText=${encodeURIComponent(q)}` },
  { label: 'Reichelt', url: `https://www.reichelt.de/index.html?ACTION=446&SEARCH=${encodeURIComponent(q)}` },
];
/** Richtpreis + Bezugsquellen für ein Teil. meters: Länge bei Meterware (wird auf volle Meter aufgerundet). */
export function priceOf(name: string, qty = 1, meters?: number): PriceInfo | null {
  const r = PRICES.find((x) => x.re.test(name));
  if (!r) return null;
  const n = r.per === 'm' ? Math.max(1, Math.ceil((meters ?? 1) - 0.05)) * qty : qty;
  return { lo: r.p[0] * n, hi: r.p[1] * n, unit: r.per === 'm' ? `${fmt(r.p[0], 0)}–${fmt(r.p[1], 0)} € je m` : `${fmt(r.p[0], 2)}–${fmt(r.p[1], 2)} € je Stk`, links: shops(r.q) };
}
export const eur = (lo: number, hi: number) => `${fmt(lo, lo < 10 ? 2 : 0)}–${fmt(hi, hi < 10 ? 2 : 0)} €`;
