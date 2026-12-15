/**
 * Lampenbau – Leuchtmittel, Fassungen, Schalter und Steuerungen.
 * Alle Maße und Temperaturen sind Richtwerte (Herstellerangaben typischer Produkte) – vor dem Druck nachmessen.
 */
export type Volt = 3 | 5 | 12 | 24 | 230;
export interface Bulb { id: string; name: string; d: number; l: number; watt: number; temp: number; note?: string; halogen?: boolean; volt?: Volt }
export interface LightDef {
  id: string; name: string; icon: string; group: 'Eigene Maße' | 'Netzspannung 230 V' | 'Röhren & Kompakt 230 V' | 'Niedervolt' | 'LED-Streifen';
  /** druckbares Zusatzteil (Lichtsäule) statt Fassung */
  column?: boolean;
  volt: Volt;
  /** Fassung bzw. Modul: Ø und Höhe (wird nicht gedruckt, nur Platz geschaffen) */
  sockD: number; sockH: number; sockIn: number;
  bulbs: Bulb[];
  strip?: { width: number; wPerM: number; tempFull: number };
  tip: string;
}

export const LIGHTS: LightDef[] = [
  { id: 'custom', name: 'Eigene Fassung (Maße eingeben)', icon: '📏', group: 'Eigene Maße', volt: 230, sockD: 28, sockH: 16, sockIn: 0,
    bulbs: [{ id: 'own', name: 'Eigenes Leuchtmittel', d: 48.2, l: 48, watt: 5, temp: 65 }],
    tip: 'Vorbelegt mit deiner Keramikfassung: Ø 28 × 16 mm, Lampe mit Fassung 64 mm hoch, oben Ø 48,2 mm. Alle Werte unten änderbar.' },
  { id: 'gu10', name: 'GU10 (Stiftabstand 10 mm)', icon: '💡', group: 'Netzspannung 230 V', volt: 230, sockD: 28, sockH: 16, sockIn: 0,
    bulbs: [
      { id: 'jens', name: 'Dein LED-Spot Ø 48,2 mm (gesamt 64 mm)', d: 48.2, l: 48, watt: 5, temp: 65 },
      { id: 'led5', name: 'LED-Spot 5 W (Ø 50 mm)', d: 50, l: 48, watt: 5, temp: 65 },
      { id: 'led7', name: 'LED-Spot 7 W (Ø 50 mm)', d: 50, l: 48, watt: 7, temp: 75 },
      { id: 'hal35', name: 'Halogen 35 W', d: 50, l: 48, watt: 35, temp: 200, halogen: true, note: 'Halogen wird viel zu heiß für gedruckte Kunststoffe.' },
    ],
    tip: 'Keramikfassung wie deine: Ø 28 × 16 mm, Kabel hinten raus (andere Fassungen 25–35 mm – nachmessen). Lampe mit Fassung 64 mm (gemessen 63,9). Nur LED verwenden.' },
  { id: 'b22', name: 'B22 (Bajonett)', icon: '💡', group: 'Netzspannung 230 V', volt: 230, sockD: 35, sockH: 45, sockIn: 25,
    bulbs: [{ id: 'a60', name: 'LED-Birne A60 8 W', d: 60, l: 85, watt: 8, temp: 70 }], tip: 'Bajonettfassung (v. a. UK/Frankreich). Fassung mit Schraubring einklemmen.' },
  { id: 'b15', name: 'B15 (Bajonett klein)', icon: '🕯️', group: 'Netzspannung 230 V', volt: 230, sockD: 24, sockH: 30, sockIn: 20,
    bulbs: [{ id: 'c35', name: 'LED-Kerze 4 W', d: 35, l: 70, watt: 4, temp: 60 }], tip: 'Kleine Bajonettfassung, z. B. für Kerzenlampen.' },
  { id: 'gx53', name: 'GX53 (flach)', icon: '⚪', group: 'Netzspannung 230 V', volt: 230, sockD: 75, sockH: 12, sockIn: 12,
    bulbs: [{ id: 'gx', name: 'LED-Scheibe 6 W', d: 75, l: 25, watt: 6, temp: 60 }], tip: 'Sehr flache Scheibe – gut für breite, niedrige Figuren oder Deckel.' },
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
  { id: 'r7s', name: 'R7s (Stab, beidseitig)', icon: '➖', group: 'Röhren & Kompakt 230 V', volt: 230, sockD: 22, sockH: 20, sockIn: 10,
    bulbs: [{ id: 'r78', name: 'LED-Stab 78 mm, 7 W', d: 22, l: 78, watt: 7, temp: 75 }, { id: 'r118', name: 'LED-Stab 118 mm, 12 W', d: 24, l: 118, watt: 12, temp: 80 }, { id: 'hal', name: 'Halogenstab 118 mm, 120 W', d: 12, l: 118, watt: 120, temp: 450, halogen: true, note: 'Halogen wird viel zu heiß für gedruckte Kunststoffe.' }],
    tip: 'Stab mit Kontakt an beiden Enden – hier als ein Körper entlang der Achse angenähert (Fassung = ein Ende). LED-Stäbe haben Lüfter-Rippen und brauchen Luft.' },
  { id: 't4', name: 'T4 (Röhre Ø 13 mm)', icon: '📏', group: 'Röhren & Kompakt 230 V', volt: 230, sockD: 20, sockH: 15, sockIn: 10,
    bulbs: [{ id: 't4l', name: 'LED-Röhre T4 ~ 220 mm, 4 W', d: 13, l: 220, watt: 4, temp: 45 }], tip: 'Dünne Röhre für lange, schlanke Figuren (z. B. Säulen, Schwerter). Fassung an beiden Enden.' },
  { id: 't5', name: 'T5 / G5 (Röhre Ø 16 mm)', icon: '📏', group: 'Röhren & Kompakt 230 V', volt: 230, sockD: 22, sockH: 15, sockIn: 10,
    bulbs: [{ id: 't5a', name: 'LED-Röhre T5 288 mm, 4 W', d: 16, l: 288, watt: 4, temp: 45 }, { id: 't5b', name: 'LED-Röhre T5 549 mm, 8 W', d: 16, l: 549, watt: 8, temp: 45 }],
    tip: 'Ab 288 mm Länge – nur für große, geteilte Drucke. Fassung an beiden Enden.' },
  { id: 't8', name: 'T8 / G13 (Röhre Ø 26 mm)', icon: '📏', group: 'Röhren & Kompakt 230 V', volt: 230, sockD: 30, sockH: 20, sockIn: 10,
    bulbs: [{ id: 't8a', name: 'LED-Röhre T8 600 mm, 9 W', d: 26, l: 600, watt: 9, temp: 45 }], tip: 'Sehr lang (600 mm+) – passt in keinen der Drucker am Stück, nur für mehrteilige Leuchten.' },
  { id: 'gry10q3', name: 'GRY10q-3 (2D-Leuchte)', icon: '🔲', group: 'Röhren & Kompakt 230 V', volt: 230, sockD: 40, sockH: 25, sockIn: 15,
    bulbs: [{ id: '2d16', name: '2D 16 W, 140 × 140 mm', d: 140, l: 28, watt: 16, temp: 60 }], tip: 'Flache, quadratische Schleife mit 4-Pin-Sockel. Als Scheibe Ø 140 mm angenähert. Gibt es als LED-Ersatz.' },
  { id: 'gr10q', name: 'GR10q (Ring-Leuchtstoff)', icon: '⭕', group: 'Röhren & Kompakt 230 V', volt: 230, sockD: 40, sockH: 25, sockIn: 15,
    bulbs: [{ id: 'gr22', name: 'Ring 22 W, Ø 216 mm', d: 216, l: 30, watt: 22, temp: 60 }], tip: 'Großer Ring mit 4-Pin-Sockel – nur für große Lampenschirme. Als Scheibe angenähert.' },
  { id: 'g23', name: 'G23 (Kompakt, 2 Pin)', icon: '🔦', group: 'Röhren & Kompakt 230 V', volt: 230, sockD: 30, sockH: 25, sockIn: 15,
    bulbs: [{ id: 'g23a', name: 'LED-Ersatz G23 6 W, ~ 165 mm', d: 30, l: 140, watt: 6, temp: 55 }], tip: 'Kompakte Doppelröhre mit Steckfassung – ideal für hohe, schmale Figuren.' },
  { id: 'gy635', name: 'GY6.35 (12 V Stiftsockel)', icon: '🔸', group: 'Niedervolt', volt: 12, sockD: 16, sockH: 14, sockIn: 14,
    bulbs: [{ id: 'gyled', name: 'LED-Stift 2,5 W', d: 15, l: 45, watt: 2.5, temp: 55 }, { id: 'gyhal', name: 'Halogen 35 W', d: 12, l: 44, watt: 35, temp: 300, halogen: true, note: 'Halogen wird viel zu heiß für gedruckte Kunststoffe.' }],
    tip: 'Wie G4, aber dickere Stifte (6,35 mm Abstand). 12 V, Netzteil außerhalb.' },
  { id: 'gu53', name: 'GU5.3 / MR16 (12 V)', icon: '💡', group: 'Niedervolt', volt: 12, sockD: 22, sockH: 15, sockIn: 15,
    bulbs: [{ id: 'mr16', name: 'LED-Spot MR16 5 W (Ø 50 mm)', d: 50, l: 45, watt: 5, temp: 65 }, { id: 'mr11', name: 'LED-Spot MR11 3 W (Ø 35 mm)', d: 35, l: 37, watt: 3, temp: 55 }],
    tip: '12-V-Spot mit Stiftsockel, Netzteil außerhalb. Sicherer als 230 V.' },
  { id: 'g4', name: 'G4 (12 V Stiftsockel)', icon: '🔸', group: 'Niedervolt', volt: 12, sockD: 14, sockH: 12, sockIn: 12,
    bulbs: [{ id: 'g4led', name: 'LED-Stift 1,5 W', d: 10, l: 30, watt: 1.5, temp: 50 }], tip: 'Winzig – für schmale Figuren, Laternen, Augen.' },
  { id: 'e10', name: 'E10 (Mini-Schraub, 3–12 V)', icon: '🔹', group: 'Niedervolt', volt: 12, sockD: 14, sockH: 18, sockIn: 18,
    bulbs: [{ id: 'e10led', name: 'LED E10 0,5 W', d: 11, l: 24, watt: 0.5, temp: 35 }], tip: 'Kleine Schraubfassung wie bei Taschenlampen/Modellbau.' },
  { id: 'cob', name: 'COB-LED-Modul 12 V (nicht wechselbar)', icon: '🟡', group: 'Niedervolt', volt: 12, sockD: 32, sockH: 6, sockIn: 6,
    bulbs: [{ id: 'cob3', name: 'Rund Ø 32 mm, 3 W', d: 32, l: 2, watt: 3, temp: 70, note: 'Ohne Alu-Kühlkörper wird das Modul heiß – auf Alu kleben.' }],
    tip: 'Flaches Modul auf Alu-Platine, z. B. hinter einer dünnen, durchscheinenden Wand.' },
  { id: 'smd', name: 'LED-SMD-Modul 12 V (nicht wechselbar)', icon: '🟠', group: 'Niedervolt', volt: 12, sockD: 30, sockH: 4, sockIn: 4,
    bulbs: [{ id: 'smd30', name: 'Rund Ø 30 mm, 12 SMD, 2 W', d: 30, l: 2, watt: 2, temp: 50 }, { id: 'smd50', name: 'Rund Ø 50 mm, 24 SMD, 4 W', d: 50, l: 2, watt: 4, temp: 55 }],
    tip: 'Platine mit aufgelöteten LEDs – flach, lässt sich einkleben. Nicht wechselbar, deshalb gut zugänglich einbauen.' },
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
  // Bambu Lab LED Lamp Kit 001 (MH001): runde LED-Einheit, USB-C, wird von unten in einen Aufnahmering gedreht.
  // Ringmaße nachgemessen an einem Kit-kompatiblen Schirm: außen Ø 70, Bohrung Ø 60, 4 Rastnasen – siehe src/litho/core.ts kitRing().
  { id: 'kit001', name: 'Bambu Lab LED Lamp Kit 001 (USB-C, Drehverschluss)', icon: '🔆', group: 'Niedervolt', volt: 5, sockD: 60, sockH: 15, sockIn: 0,
    bulbs: [{ id: 'kit', name: 'LED-Einheit Kit 001', d: 58, l: 22, watt: 3, temp: 40 }],
    tip: 'Fertige LED-Einheit mit USB-C von Bambu Lab, viele MakerWorld-Schirme passen nach unserer Erfahrung darauf. Der Schirm bekommt unten den Aufnahmering (Ø 70/60 mm) – vor dem großen Druck den Ring einzeln testen.' },
  // Bambu Lab „Ring LED Magnetic Control Switch Light“ (KC002/003/004/011/014): Ø 18 × 6,5 mm, 12 LEDs, 3 V, CR1632, Magnetschalter 1 cm
  { id: 'bambu-ring', name: 'Bambu Lab Ring-LED (Magnetschalter, Knopfzelle)', icon: '🧲', group: 'Niedervolt', volt: 3, sockD: 18.4, sockH: 6.7, sockIn: 6.7,
    bulbs: [
      { id: 'bw', name: 'Weiß (KC002)', d: 18, l: 1, watt: 0.2, temp: 28 },
      { id: 'bww', name: 'Warmweiß (KC014)', d: 18, l: 1, watt: 0.2, temp: 28 },
      { id: 'bb', name: 'Blau (KC003)', d: 18, l: 1, watt: 0.2, temp: 28 },
      { id: 'br', name: 'Rot (KC004)', d: 18, l: 1, watt: 0.2, temp: 28 },
      { id: 'bg', name: 'Grün (KC011)', d: 18, l: 1, watt: 0.2, temp: 28 },
    ],
    tip: 'Ø 18 × 6,5 mm, 12 LEDs, Knopfzelle CR1632, an/aus mit dem beiliegenden Magneten (ca. 1 cm Abstand). Ohne Kabel, ohne ESP – sitzt unten in einer Tasche im Fuß und leuchtet nach oben in die Figur.' },
  { id: 'column', name: 'LED-Lichtsäule innen (5–24 V)', icon: '🗼', group: 'LED-Streifen', volt: 12, sockD: 20, sockH: 60, sockIn: 0, column: true,
    bulbs: [
      { id: 'c5', name: '5 V WS2812B, 10 mm breit (adressierbar)', d: 10, l: 0, watt: 0, temp: 55, volt: 5 },
      { id: 'c12', name: '12 V 2835, 8 mm breit', d: 8, l: 0, watt: 0, temp: 50, volt: 12 },
      { id: 'c24', name: '24 V COB, 8 mm breit', d: 8, l: 0, watt: 0, temp: 55, volt: 24 },
    ],
    strip: { width: 10, wPerM: 9.6, tempFull: 55 },
    tip: 'Gedruckte Säule (wird mit ausgegeben), um die der LED-Streifen gewickelt wird – leuchtet die Figur von innen gleichmäßig aus. Innen hohl für die Kabel. Ø und Höhe unten einstellen.' },
  { id: 'strip', name: 'LED-Streifen ohne Fassung (Nut oder Kanal)', icon: '〰️', group: 'LED-Streifen', volt: 12, sockD: 0, sockH: 0, sockIn: 0, bulbs: [],
    strip: { width: 10, wPerM: 9.6, tempFull: 50 },
    tip: 'Streifen direkt ins Modell: als offene Nut außen (mit Diffusor) oder als Kanal 1,2 mm unter der Oberfläche – leuchtet durch helles, dünnes Filament. Typ und Spannung unten wählen.' },
];

/** LED-Streifen-Typen (Breite, Anschlüsse, Spannungen, Steuerung). Werte typischer Streifen. */
export interface StripType { id: string; name: string; width: number; pins: string; channels: number; addr: boolean; volts: Volt[]; wPerM: Record<number, number>; ledsPerM: number; tempFull: number; tip: string }
export const STRIP_TYPES: StripType[] = [
  { id: 'mono', name: 'Einfarbig (1 Kanal)', width: 8, pins: '2 Adern: V+, −', channels: 1, addr: false, volts: [5, 12, 24], wPerM: { 5: 6, 12: 9.6, 24: 9.6 }, ledsPerM: 120, tempFull: 50,
    tip: 'Eine Lichtfarbe (z. B. warmweiß). Einfachster Streifen, dimmbar mit einem MOSFET/Dimmer.' },
  { id: 'cct', name: 'CCT (warm- bis kaltweiß, 2 Kanäle)', width: 10, pins: '3 Adern: V+, WW, CW', channels: 2, addr: false, volts: [12, 24], wPerM: { 12: 14.4, 24: 14.4 }, ledsPerM: 120, tempFull: 50,
    tip: 'Weißton einstellbar von ca. 2700 K bis 6500 K. Braucht 2 PWM-Kanäle.' },
  { id: 'rgb', name: 'RGB (3 Kanäle)', width: 10, pins: '4 Adern: V+, R, G, B', channels: 3, addr: false, volts: [12, 24], wPerM: { 12: 14.4, 24: 14.4 }, ledsPerM: 60, tempFull: 50,
    tip: 'Alle Farben, aber der ganze Streifen leuchtet gleich. Weiß wirkt bläulich.' },
  { id: 'rgbw', name: 'RGBW (4 Kanäle)', width: 12, pins: '5 Adern: V+, R, G, B, W', channels: 4, addr: false, volts: [12, 24], wPerM: { 12: 19.2, 24: 19.2 }, ledsPerM: 60, tempFull: 55,
    tip: 'RGB plus echter Weiß-Chip – schönes Weiß und Farben. Breiter (12 mm).' },
  { id: 'rgbcct', name: 'RGB+CCT (5 Kanäle)', width: 12, pins: '6 Adern: V+, R, G, B, WW, CW', channels: 5, addr: false, volts: [24], wPerM: { 24: 20 }, ledsPerM: 60, tempFull: 55,
    tip: 'Farben und einstellbarer Weißton – der vielseitigste, aber 6 Adern und meist nur 24 V.' },
  { id: 'ws2812', name: 'Adressierbar RGB WS2812B (Daten)', width: 10, pins: '3 Pins: 5 V, DIN, GND', channels: 0, addr: true, volts: [5], wPerM: { 5: 18 }, ledsPerM: 60, tempFull: 55,
    tip: 'Jede LED einzeln steuerbar (Effekte, Lauflicht) – ideal mit ESP32 + WLED.' },
  { id: 'ws2815', name: 'Adressierbar RGB WS2815 12 V (Daten)', width: 10, pins: '4 Pins: 12 V, DI, BI (Backup), GND', channels: 0, addr: true, volts: [12], wPerM: { 12: 14.4 }, ledsPerM: 60, tempFull: 55,
    tip: 'Wie WS2812B, aber 12 V: weniger Spannungsabfall bei langen Streifen, Backup-Datenleitung.' },
  { id: 'sk6812', name: 'Adressierbar RGBW SK6812 (Daten)', width: 12, pins: '3 Pins: 5 V, DIN, GND', channels: 0, addr: true, volts: [5], wPerM: { 5: 18 }, ledsPerM: 60, tempFull: 55,
    tip: 'Einzeln steuerbar mit echtem Weiß-Chip. In WLED als „SK6812 RGBW“ einstellen.' },
  { id: 'filament', name: 'Flexibles LED-Filament 3 V (biegsamer COB-Faden)', width: 3, pins: '2 Enden: + (meist rot markiert) und −', channels: 1, addr: false, volts: [3], wPerM: { 3: 3.5 }, ledsPerM: 0, tempFull: 40,
    tip: 'Biegsamer Leuchtfaden (typisch 130–300 mm, Ø ca. 2–3 mm, 3 V, ohne Kühlkörper). Frei als Kurve verlegbar – mehrere Punkte anklicken. Biegeradius ≥ 10 mm, nicht knicken. An 3 V (2 × AA) direkt oder an 5 V/USB nur mit Vorwiderstand bzw. Konstantstrom-Modul. Werte typischer Fäden – auf der Produktseite deines Sets nachsehen.' },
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
export function controlPlan(volt: Volt, esp: boolean, sw: SwitchDef, watt: number, ledCount: number, channels = 1): ControlPlan {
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
      parts.push({ name: 'Step-down-Wandler auf 5 V (Mini-360)', dims: [17, 11, 4] });
      if (ledCount > 0) {
        parts.push({ name: 'Pegelwandler 3,3 → 5 V (z. B. SN74AHCT125) für die Datenleitung', dims: [20, 15, 5] });
        steps.push(`Step-down ${volt} V → 5 V für den ESP32`, 'Datenleitung GPIO → Pegelwandler → DI des Streifens (BI an GND oder an DI der 2. LED)', 'In WLED Streifentyp WS2815 wählen und Stromlimit setzen');
        diagram.push('Step-down 5 V', 'ESP32 (WLED)', 'LEDs (Daten)');
      } else {
        const ch = Math.max(1, channels);
        parts.push({ name: `MOSFET-Modul (Logic-Level, z. B. IRLZ44N) × ${ch}${ch > 1 ? ' – je Farbkanal einer' : ''}`, dims: [34, 17, 12] });
        steps.push(`Step-down ${volt} V → 5 V für den ESP32`, `${ch} GPIO${ch > 1 ? 's' : ''} steuern ${ch > 1 ? 'je einen' : 'den'} MOSFET (PWM = dimmen${ch > 1 ? '/Farbe mischen' : ''})`, `Gemeinsames +${volt} V an V+ des Streifens, MOSFET-Ausgänge an die Farbadern`);
        diagram.push('Step-down 5 V', 'ESP32', `MOSFET × ${ch}`, 'LEDs');
      }
    } else {
      steps.push('LEDs über Transistor/MOSFET am GPIO schalten');
      diagram.push('ESP32', 'LEDs');
    }
  } else {
    if (volt === 12 || volt === 24 || ledCount > 0) { const ch = Math.max(1, channels); const n = ledCount > 0 ? 'Controller für adressierbare LEDs (z. B. SP110E)' : ch === 1 ? 'Mini-LED-Dimmer (optional)' : `${['', '', 'CCT', 'RGB', 'RGBW', 'RGB+CCT'][ch]}-Controller mit Fernbedienung (${ch} Kanäle)`; parts.push({ name: n, dims: [40, 20, 10] }); diagram.push(n.replace(/ \(.*\)/, '')); }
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
