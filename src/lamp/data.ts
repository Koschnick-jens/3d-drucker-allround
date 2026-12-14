/**
 * Lampenbau – Leuchtmittel, Fassungen, Schalter und Steuerungen.
 * Alle Maße und Temperaturen sind Richtwerte (Herstellerangaben typischer Produkte) – vor dem Druck nachmessen.
 */
export type Volt = 3 | 5 | 12 | 24 | 230;
export interface Bulb { id: string; name: string; d: number; l: number; watt: number; temp: number; note?: string; halogen?: boolean }
export interface LightDef {
  id: string; name: string; icon: string; group: 'Netzspannung 230 V' | 'Niedervolt' | 'LED-Streifen';
  volt: Volt;
  /** Fassung bzw. Modul: Ø und Höhe (wird nicht gedruckt, nur Platz geschaffen) */
  sockD: number; sockH: number; sockIn: number;
  bulbs: Bulb[];
  strip?: { width: number; wPerM: number; tempFull: number };
  tip: string;
}

export const LIGHTS: LightDef[] = [
  { id: 'gu10', name: 'GU10', icon: '💡', group: 'Netzspannung 230 V', volt: 230, sockD: 30, sockH: 22, sockIn: 0,
    bulbs: [
      { id: 'led5', name: 'LED-Spot 5 W (Ø 50 mm)', d: 50, l: 48, watt: 5, temp: 65 },
      { id: 'led7', name: 'LED-Spot 7 W (Ø 50 mm)', d: 50, l: 48, watt: 7, temp: 75 },
      { id: 'hal35', name: 'Halogen 35 W', d: 50, l: 48, watt: 35, temp: 200, halogen: true, note: 'Halogen wird viel zu heiß für gedruckte Kunststoffe.' },
    ],
    tip: 'Runde Keramikfassungen gibt es mit ca. 25–35 mm Ø – nachmessen. Nur LED verwenden.' },
  { id: 'e14', name: 'E14', icon: '🕯️', group: 'Netzspannung 230 V', volt: 230, sockD: 29, sockH: 44, sockIn: 20,
    bulbs: [
      { id: 'c35', name: 'LED-Kerze C35 4 W', d: 35, l: 78, watt: 4, temp: 60 },
      { id: 'p45', name: 'LED-Tropfen P45 5 W', d: 45, l: 60, watt: 5, temp: 60 },
      { id: 'g45', name: 'LED-Kugel G45 5 W', d: 45, l: 58, watt: 5, temp: 60 },
    ],
    tip: 'E14-Fassungen mit Außengewinde und Schraubring lassen sich gut in eine Bohrung klemmen.' },
  { id: 'e27', name: 'E27', icon: '💡', group: 'Netzspannung 230 V', volt: 230, sockD: 40, sockH: 58, sockIn: 30,
    bulbs: [
      { id: 'a60', name: 'LED-Birne A60 8 W', d: 60, l: 85, watt: 8, temp: 70 },
      { id: 'g95', name: 'LED-Globe G95 8 W', d: 95, l: 110, watt: 8, temp: 65 },
      { id: 'st64', name: 'LED-Filament ST64 6 W', d: 64, l: 115, watt: 6, temp: 70 },
    ],
    tip: 'Für große Figuren (Fassung Ø 40 mm braucht mindestens ca. 50 mm Platz).' },
  { id: 'g9', name: 'G9', icon: '🔆', group: 'Netzspannung 230 V', volt: 230, sockD: 20, sockH: 15, sockIn: 15,
    bulbs: [
      { id: 'led3', name: 'LED-Stift 3 W', d: 16, l: 45, watt: 3, temp: 70, note: 'Kleine G9-LEDs werden in engen Hohlräumen recht warm.' },
      { id: 'hal25', name: 'Halogen 25 W', d: 14, l: 40, watt: 25, temp: 250, halogen: true, note: 'Halogen wird viel zu heiß für gedruckte Kunststoffe.' },
    ],
    tip: 'Sehr klein – gut für schmale Figuren. Keramikfassung ist eckig (ca. 20 × 12 mm), hier als Zylinder angenähert.' },
  { id: 'cob', name: 'COB-LED-Modul 12 V', icon: '🟡', group: 'Niedervolt', volt: 12, sockD: 32, sockH: 6, sockIn: 6,
    bulbs: [{ id: 'cob3', name: 'Rund Ø 32 mm, 3 W', d: 32, l: 2, watt: 3, temp: 70, note: 'Ohne Alu-Kühlkörper wird das Modul heiß – auf Alu kleben.' }],
    tip: 'Flaches Modul auf Alu-Platine, z. B. hinter einer dünnen, durchscheinenden Wand.' },
  { id: 'ring', name: 'LED-Ring WS2812 (adressierbar)', icon: '⭕', group: 'Niedervolt', volt: 5, sockD: 37, sockH: 4, sockIn: 4,
    bulbs: [
      { id: 'r12', name: '12 LEDs, Ø 37 mm', d: 37, l: 1, watt: 3.6, temp: 45 },
      { id: 'r16', name: '16 LEDs, Ø 44,5 mm', d: 44.5, l: 1, watt: 4.8, temp: 45 },
      { id: 'r24', name: '24 LEDs, Ø 66 mm', d: 66, l: 1, watt: 7.2, temp: 50 },
    ],
    tip: 'Farben und Effekte per ESP32 (WLED). 60 mA je LED bei voller Helligkeit weiß.' },
  { id: 'tea', name: 'LED-Teelicht (Batterie)', icon: '🕯️', group: 'Niedervolt', volt: 3, sockD: 38, sockH: 18, sockIn: 18,
    bulbs: [{ id: 'tl', name: 'Teelicht CR2032, flackernd', d: 16, l: 20, watt: 0.1, temp: 28 }],
    tip: 'Ohne Kabel und praktisch ohne Wärme – sicherste Variante, auch für Kinder.' },
  { id: 'strip5', name: 'LED-Streifen 5 V WS2812B (60/m)', icon: '〰️', group: 'LED-Streifen', volt: 5, sockD: 0, sockH: 0, sockIn: 0, bulbs: [],
    strip: { width: 10, wPerM: 18, tempFull: 55 }, tip: 'Adressierbar, per ESP32 (WLED). Ab ca. 1 m Strom an beiden Enden einspeisen.' },
  { id: 'strip12', name: 'LED-Streifen 12 V (2835, 120/m)', icon: '〰️', group: 'LED-Streifen', volt: 12, sockD: 0, sockH: 0, sockIn: 0, bulbs: [],
    strip: { width: 8, wPerM: 9.6, tempFull: 50 }, tip: 'Einfarbig, dimmbar per MOSFET. Steckernetzteil 12 V außerhalb der Lampe.' },
  { id: 'strip24', name: 'LED-Streifen 24 V COB', icon: '〰️', group: 'LED-Streifen', volt: 24, sockD: 0, sockH: 0, sockIn: 0, bulbs: [],
    strip: { width: 8, wPerM: 10, tempFull: 55 }, tip: 'Punktfreies Licht – ideal hinter durchscheinendem Filament.' },
];

export interface SwitchDef { id: string; name: string; shape: 'none' | 'round' | 'rect'; a: number; b: number; depth: number; v230: boolean; tip: string }
export const SWITCHES: SwitchDef[] = [
  { id: 'none', name: 'Ohne Schalter', shape: 'none', a: 0, b: 0, depth: 0, v230: true, tip: 'Ein/Aus über Steckdosenleiste oder Smart-Steckdose.' },
  { id: 'cord', name: 'Schnurschalter im Kabel', shape: 'none', a: 0, b: 0, depth: 0, v230: true, tip: 'Kein Einbau nötig – fertige Zuleitung mit Schnurschalter kaufen (für 230 V die einfachste und sicherste Lösung).' },
  { id: 'rocker', name: 'Wippschalter (Ausschnitt 19 × 13 mm)', shape: 'rect', a: 19.2, b: 13.2, depth: 20, v230: true, tip: 'Einbau-Wippschalter mit Rastnasen für 1–2 mm Wand. Für 230 V nur mit VDE/CE-Zulassung und isolierten Steckhülsen.' },
  { id: 'toggle', name: 'Kippschalter rund Ø 12 mm', shape: 'round', a: 12.2, b: 0, depth: 15, v230: false, tip: 'Mit Mutter verschraubt, Wand max. ca. 4 mm. Nur Niedervolt.' },
  { id: 'push', name: 'Taster rund Ø 16 mm', shape: 'round', a: 16.2, b: 0, depth: 20, v230: false, tip: 'Metall-Taster, z. B. als Eingang für den ESP32 (Ein/Aus, Effekt wechseln).' },
  { id: 'touch', name: 'Touch-Sensor TTP223 (unsichtbar)', shape: 'rect', a: 15.5, b: 11.5, depth: 4, v230: false, tip: 'Klebt innen hinter einer ca. 1 mm dünnen Wand – berühren schaltet. Nur Niedervolt / ESP32.' },
  { id: 'pot', name: 'Drehregler / Dimmer (Welle Ø 7 mm)', shape: 'round', a: 7.2, b: 0, depth: 12, v230: false, tip: 'Poti oder Drehencoder als Dimmer am ESP32 oder am LED-Dimmer-Modul.' },
];

export interface Part { name: string; dims: [number, number, number]; note?: string }
export interface ControlPlan { title: string; parts: Part[]; steps: string[]; cautions: string[]; diagram: string[] }

/** Steuerung je Spannung. esp: mit ESP32, sonst nur Schalter. */
export function controlPlan(volt: Volt, esp: boolean, sw: SwitchDef, watt: number, ledCount: number): ControlPlan {
  const swName = sw.shape === 'none' ? (sw.id === 'cord' ? 'Schnurschalter' : null) : sw.name.replace(/ \(.*\)/, '');
  if (volt === 230) {
    if (!esp) return {
      title: '230 V mit Schalter', parts: [{ name: 'Zuleitung mit Stecker (und ggf. Schnurschalter), 2 × 0,75 mm²', dims: [0, 0, 0] }, { name: 'Zugentlastung / Kabelverschraubung', dims: [15, 15, 15] }],
      steps: ['Fertige Zuleitung mit Stecker verwenden', ...(swName ? [`${swName} in die Phase (L) setzen`] : []), 'Fassung mit Zugentlastung befestigen, Adern in Klemmen (Wago) statt Lötstellen'],
      cautions: ['Lebensgefährliche Spannung – Anschluss nur durch eine Elektrofachkraft.', 'Kein Metall berührbar lassen; Metallteile brauchen Schutzleiter.', 'Nur LED-Leuchtmittel, keine Halogenlampen.'],
      diagram: ['Steckdose 230 V', ...(swName ? [swName] : []), 'Fassung', 'LED-Leuchtmittel'] };
    return {
      title: '230 V mit ESP32 (fertiges Schaltmodul)', parts: [{ name: 'Shelly 1 Mini Gen3 (ESP32, zugelassen) – oder Shelly Dimmer bei dimmbarer LED', dims: [29, 20, 14] }, { name: 'Wago-Klemmen 221', dims: [20, 13, 8] }, { name: 'Zugentlastung', dims: [15, 15, 15] }],
      steps: ['Kein selbstgebautes ESP32-Relais an 230 V – ein zugelassenes ESP32-Modul (z. B. Shelly) verwenden', 'Shelly: L, N an Netz, O an Fassung; Taster/Schalter an SW (Niedervolt-Schalter NICHT zulässig: SW führt 230 V!)', 'Einbinden in Home Assistant / App, Zeitpläne, Dimmen nur mit dimmbarem Leuchtmittel'],
      cautions: ['Lebensgefährliche Spannung – Einbau nur durch eine Elektrofachkraft.', 'Modul braucht Luft: nicht direkt neben das Leuchtmittel, Wärme beachten.', 'Der Schalter am Shelly-Eingang liegt auf Netzpotenzial – nur 230-V-taugliche Schalter verwenden.'],
      diagram: ['Steckdose 230 V', 'Shelly (ESP32)', ...(swName ? [`${swName} an SW`] : []), 'Fassung', 'LED-Leuchtmittel'] };
  }
  const amp = watt / volt;
  const psu = volt === 3 ? 'Batterie (CR2032 bzw. 2 × AA) oder Li-Ion-Akku mit Ladeplatine TP4056' : volt === 5 ? `USB-C-Netzteil 5 V, mind. ${Math.max(1, Math.ceil(amp * 1.2 * 10) / 10)} A` : `Steckernetzteil ${volt} V, mind. ${Math.max(0.5, Math.ceil(amp * 1.2 * 10) / 10)} A (bleibt außerhalb der Lampe)`;
  const parts: Part[] = [{ name: psu, dims: volt === 3 ? [40, 25, 15] : [0, 0, 0], note: volt === 3 ? undefined : 'außerhalb' }];
  const steps: string[] = [];
  const cautions = [`Strom ca. ${amp.toFixed(2).replace('.', ',')} A – Kabelquerschnitt und Netzteil danach wählen, Sicherung vorsehen.`, 'Polung beachten, Lötstellen isolieren (Schrumpfschlauch).'];
  const diagram = [volt === 3 ? 'Batterie / Akku' : `Netzteil ${volt} V`];
  if (swName) { diagram.push(swName); steps.push(`${swName} in die Plus-Leitung (oder als Eingang am ESP32)`); }
  if (esp) {
    parts.push({ name: 'ESP32-C3 SuperMini (WLED / ESPHome)', dims: [23, 18, 5] });
    if (volt === 5 && ledCount > 0) {
      parts.push({ name: 'Widerstand 330 Ω in der Datenleitung, Elko 1000 µF an 5 V/GND', dims: [10, 10, 15] });
      steps.push('ESP32 und LEDs am selben 5-V-Netzteil, GND gemeinsam', 'Datenleitung GPIO → 330 Ω → DIN der LEDs', `In WLED Stromlimit setzen (max. ${(amp * 1000).toFixed(0)} mA bei voll weiß)`);
      diagram.push('ESP32 (WLED)', 'LEDs (Daten + 5 V)');
    } else if (volt === 12 || volt === 24) {
      parts.push({ name: 'Step-down-Wandler auf 5 V (Mini-360)', dims: [17, 11, 4] }, { name: 'MOSFET-Modul (Logic-Level, z. B. IRLZ44N)', dims: [34, 17, 12] });
      steps.push(`Step-down ${volt} V → 5 V für den ESP32`, 'GPIO steuert den MOSFET (PWM = dimmen)', 'LED-Streifen zwischen +' + volt + ' V und MOSFET-Ausgang');
      diagram.push('Step-down 5 V', 'ESP32', 'MOSFET', 'LEDs');
    } else {
      steps.push('LEDs über Transistor/MOSFET am GPIO schalten');
      diagram.push('ESP32', 'LEDs');
    }
  } else {
    if (volt === 12 || volt === 24) { parts.push({ name: 'Mini-LED-Dimmer (optional)', dims: [40, 20, 10] }); diagram.push('LED-Dimmer (optional)'); }
    diagram.push('LEDs');
    steps.push('Leitungen kurz halten, Lötstellen mit Schrumpfschlauch isolieren');
  }
  return { title: `${volt} V${esp ? ' mit ESP32' : ''}`, parts, steps, cautions, diagram };
}

/** Geschätzte Temperatur am Kunststoff: Quelle → Abstand. vent: 0 offen, 1 teilweise, 2 geschlossen. */
export function partTemp(srcTemp: number, gapMm: number, vent: 0 | 1 | 2) {
  const src = srcTemp + [0, 10, 25][vent];
  return 25 + (src - 25) * Math.exp(-Math.max(0, gapMm) / 10);
}
export const VENTS = ['offen (Licht strahlt frei, Luft kann zirkulieren)', 'teilweise geschlossen', 'geschlossen (kaum Luftaustausch)'];

export const SAFETY = 'Strom ist gefährlich. KoschiPrint hilft nur bei Positionierung und Konstruktion der Lampe. Elektrischer Anschluss und Zusammenbau erfolgen auf eigene Gefahr. Arbeiten an 230 V nur durch eine Elektrofachkraft. Gedruckte Kunststoffe sind brennbar: nur LED-Leuchtmittel verwenden und die Lampe nicht unbeaufsichtigt betreiben, bis du die Erwärmung selbst geprüft hast.';
