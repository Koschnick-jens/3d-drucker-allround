import { BOARDS } from '../klipper/boards';

/** Bauformen des Baukastens. */
export interface Form { id: string; name: string; desc: string; kin: 'corexy' | 'cartesian'; zMotors: 1 | 2 | 3 | 4; zDrive: 'lead8' | 'lead2' | 'belt'; sizes: number[]; zFactor: number; printed: { name: string; url: string }[] }
export const FORMS: Form[] = [
  { id: 'v24', name: 'CoreXY, fliegendes Portal (Voron-2.4-Prinzip)', desc: 'Bett steht fest, das ganze Portal fährt in Z an 4 Riemen. Sehr schnell, geschlossen, aufwendig.', kin: 'corexy', zMotors: 4, zDrive: 'belt', sizes: [250, 300, 350], zFactor: 1,
    printed: [{ name: 'Voron 2.4 – Druckteile (GPL-3.0)', url: 'https://github.com/VoronDesign/Voron-2' }, { name: 'Stealthburner Druckkopf', url: 'https://github.com/VoronDesign/Voron-Stealthburner' }] },
  { id: 'trident', name: 'CoreXY, Bett fährt in Z (Voron-Trident-Prinzip)', desc: 'Bett an 3 Spindeln, automatisches Ausrichten per Z-Tilt. Robust und einfacher als fliegendes Portal.', kin: 'corexy', zMotors: 3, zDrive: 'lead8', sizes: [250, 300, 350], zFactor: 0.83,
    printed: [{ name: 'Voron Trident – Druckteile (GPL-3.0)', url: 'https://github.com/VoronDesign/Voron-Trident' }, { name: 'Stealthburner Druckkopf', url: 'https://github.com/VoronDesign/Voron-Stealthburner' }] },
  { id: 'v0', name: 'Kleiner CoreXY (Voron-0-Prinzip)', desc: '120 mm Würfel, sehr schnell und kompakt, gut als Zweitdrucker für kleine Teile.', kin: 'corexy', zMotors: 1, zDrive: 'lead8', sizes: [120], zFactor: 1,
    printed: [{ name: 'Voron 0.2 – Druckteile (GPL-3.0)', url: 'https://github.com/VoronDesign/Voron-0' }] },
  { id: 'slinger', name: 'Bettschubser (kartesisch, i3-Prinzip)', desc: 'Bett fährt in Y, günstig und einfach. Gut als Umbau eines Ender/Neptune mit Klipper.', kin: 'cartesian', zMotors: 2, zDrive: 'lead8', sizes: [220, 250, 300], zFactor: 1.1,
    printed: [{ name: 'Druckteile je nach Basisdrucker (Printables-Suche)', url: 'https://www.printables.com/search/models?q=klipper%20upgrade' }] },
];

export interface Req { size: number; enclosure: boolean; shaper: boolean; camera: boolean; probe: boolean; toolheadCan: boolean; speed: 'normal' | 'schnell' | 'sehr schnell'; filamentSensor: boolean; screen: boolean }

export interface Opt { id: string; name: string; price: [number, number]; note: string; search?: string; tags?: string[] }
export interface Cat { id: string; title: string; why: string; qty: (f: Form, r: Req) => number; unit?: string; show?: (f: Form, r: Req) => boolean; options: (f: Form, r: Req) => Opt[]; pick?: (f: Form, r: Req) => string }

const fast = (r: Req) => r.speed !== 'normal';
const zCount = (f: Form) => f.zMotors;

export const CATS: Cat[] = [
  { id: 'frame', title: 'Rahmen (Aluprofile)', why: 'Steifigkeit entscheidet über Ringing und Maßhaltigkeit.', qty: () => 1, unit: 'Satz',
    pick: (f) => (f.id === 'v0' ? 'f1515' : f.id === 'slinger' ? 'f2040' : 'f2020m'),
    options: () => [
      { id: 'f2020m', name: '2020 Nut 6, Voron-Satz zugeschnitten (Misumi-Qualität)', price: [90, 160], note: 'Exakt geschnitten und gebohrt – passt zu Voron-Anleitungen.' },
      { id: 'f2020', name: '2020 Nut 6, Standard (Meterware, selbst schneiden)', price: [50, 90], note: 'Günstig, Schnittkanten müssen rechtwinklig sein.' },
      { id: 'f2040', name: '2040 / 2020 V-Slot Mix', price: [40, 80], note: 'Typisch für Bettschubser mit Rollen.' },
      { id: 'f3030', name: '3030 Nut 8', price: [90, 160], note: 'Sehr steif, für große Bauräume ab 350 mm.' },
      { id: 'f1515', name: '1515 (Voron-0-Satz)', price: [45, 80], note: 'Für kleine Drucker bis 150 mm.' },
    ] },
  { id: 'board', title: 'Mainboard', why: 'Muss genug Treiberplätze für alle Motoren haben.', qty: () => 1,
    pick: (f, r) => (f.zMotors + 2 + (r.toolheadCan ? 0 : 1) > 5 ? 'generic-bigtreetech-octopus-pro-v1.1' : f.id === 'v0' ? 'generic-bigtreetech-skr-pico-v1.0' : 'generic-bigtreetech-manta-m5p'),
    options: (f, r) => { const need = f.zMotors + 2 + (r.toolheadCan ? 0 : 1); return BOARDS.map((b) => ({ id: b.id, name: `${b.name} (${b.drivers} Treiber)`, price: b.price, note: (b.drivers < need ? `⚠ zu wenig Treiber (${need} nötig). ` : '') + b.note, tags: b.drivers < need ? ['zu klein'] : [] })); } },
  { id: 'host', title: 'Klipper-Rechner', why: 'Führt Klipper, Moonraker und die Weboberfläche aus.', qty: () => 1, pick: () => 'pi5',
    options: () => [
      { id: 'pi5', name: 'Raspberry Pi 5 (4 GB)', price: [60, 75], note: 'Schnell, Kamera und KlipperScreen problemlos.' },
      { id: 'pi4', name: 'Raspberry Pi 4 (2 GB)', price: [45, 60], note: 'Bewährt, reicht für einen Drucker.' },
      { id: 'cb1', name: 'BTT CB1 (nur mit Manta-Board)', price: [25, 35], note: 'Steckt direkt auf dem Manta, spart Verkabelung.' },
      { id: 'cb2', name: 'BTT CB2 (nur mit Manta-Board)', price: [40, 55], note: 'Schneller als CB1, eMMC an Bord.' },
      { id: 'opi', name: 'Orange Pi Zero 3 (2 GB)', price: [25, 35], note: 'Günstig, braucht passendes Armbian.' },
      { id: 'nuc', name: 'Gebrauchter Mini-PC (x86)', price: [50, 100], note: 'Viel Leistung, mehrere Drucker möglich.' },
    ] },
  { id: 'mxy', title: 'Schrittmotoren X/Y', why: 'Drehmoment bei hoher Drehzahl bestimmt die mögliche Beschleunigung.', qty: () => 2,
    pick: (_, r) => (fast(r) ? 'ldo2504' : 'so2004'),
    options: () => [
      { id: 'ldo2504', name: 'LDO 42STH48-2504AC (1,8°)', price: [18, 26], note: 'Voron-Standard, gut bis ca. 10 000 mm/s².' },
      { id: 'ldo2804', name: 'LDO 42STH48-2804AH (1,8°, für 48 V)', price: [20, 30], note: 'Für TMC5160 mit 48 V – sehr hohe Geschwindigkeiten.' },
      { id: 'ldo09', name: 'LDO 42STH48-2004AH (0,9°)', price: [20, 28], note: 'Feinere Auflösung, weniger Drehmoment bei hoher Drehzahl.' },
      { id: 'so2004', name: 'StepperOnline 17HS19-2004S1', price: [10, 16], note: 'Günstig und solide für normale Geschwindigkeiten.' },
      { id: 'moons', name: 'Moons MS17HD6P4200', price: [25, 40], note: 'Sehr laufruhig, gefragt für Voron-Builds.' },
    ] },
  { id: 'mz', title: 'Z-Motoren', why: 'Bei Spindelantrieb mit integrierter T8-Spindel bestellen.', qty: (f) => zCount(f),
    pick: (f) => (f.zDrive === 'belt' ? 'ldoz' : 'ldot8'),
    options: (f) => f.zDrive === 'belt' ? [
      { id: 'ldoz', name: 'LDO 42STH40-1684AC', price: [14, 20], note: 'Voron-2.4-Z-Motor für Riemenantrieb.' },
      { id: 'soz', name: 'StepperOnline 17HS16-2004S1', price: [9, 14], note: 'Günstige Alternative.' },
    ] : [
      { id: 'ldot8', name: 'LDO 42STH40-1004ASR mit T8-Spindel', price: [22, 32], note: 'Spindel direkt am Motor, Länge passend zum Bauraum wählen.' },
      { id: 'sot8', name: 'StepperOnline Motor mit T8×8-Spindel', price: [16, 24], note: 'Günstig, Rundlauf vorher prüfen.' },
      { id: 'sep', name: 'Motor + separate T8-Spindel mit Kupplung', price: [14, 20], note: 'Flexibel, aber Kupplung kann Z-Wobble übertragen.' },
    ] },
  { id: 'rails', title: 'Linearführungen', why: 'Präzise, spielfreie Bewegung der Achsen.', qty: (f) => (f.kin === 'corexy' ? 3 : 0) + (f.id === 'trident' ? 4 : f.id === 'v24' ? 4 : 0), unit: 'Schienen',
    show: (f) => f.id !== 'slinger', pick: () => 'mgnc',
    options: () => [
      { id: 'hiwin', name: 'Hiwin MGN9/MGN12 (Original)', price: [35, 60], note: 'Beste Qualität, vorgespannt.' },
      { id: 'mgnc', name: 'MGN9/MGN12 China, gute Händler', price: [12, 25], note: 'Vor Einbau reinigen und neu fetten.' },
      { id: 'cnc', name: 'Chinesische MGN „Premium“ (Z1-Vorspannung)', price: [20, 35], note: 'Kompromiss aus Preis und Spiel.' },
    ] },
  { id: 'hotend', title: 'Hotend', why: 'Schmelzleistung begrenzt die Druckgeschwindigkeit.', qty: () => 1,
    pick: (_, r) => (r.speed === 'sehr schnell' ? 'uhf' : 'dragon'),
    options: () => [
      { id: 'dragon', name: 'Phaetus Dragon HF', price: [55, 75], note: 'Bewährt, ca. 25 mm³/s.' },
      { id: 'uhf', name: 'Phaetus Dragon UHF / Rapido 2 UHF', price: [70, 100], note: 'Für sehr schnelles Drucken, 40+ mm³/s.' },
      { id: 'revo', name: 'E3D Revo Voron', price: [90, 130], note: 'Düsenwechsel ohne Werkzeug, Heizkern integriert.' },
      { id: 'dfly', name: 'Dragonfly BMO', price: [35, 50], note: 'Kompakt, gutes Preis-Leistungs-Verhältnis.' },
      { id: 'chc', name: 'Keramik-Heizkern-Hotend (CHC/„Bambu-Stil“)', price: [20, 40], note: 'Schnelles Aufheizen, günstig, Qualität schwankt.' },
      { id: 'v6', name: 'E3D V6 (Klon)', price: [10, 20], note: 'Nur für langsames Drucken.' },
    ] },
  { id: 'extruder', title: 'Extruder', why: 'Direktantrieb mit Untersetzung für präzisen Vorschub.', qty: () => 1, pick: (f) => (f.id === 'slinger' ? 'orbiter' : 'cw2'),
    options: () => [
      { id: 'cw2', name: 'Clockwork 2 (Druckteile + BMG-Zahnräder)', price: [20, 35], note: 'Voron-Standard im Stealthburner.' },
      { id: 'orbiter', name: 'Orbiter 2.0', price: [45, 70], note: 'Sehr leicht, ideal für Bettschubser.' },
      { id: 'galileo', name: 'Galileo 2 (Planetengetriebe)', price: [35, 55], note: 'Kompakt, passt in Stealthburner.' },
      { id: 'lgx', name: 'Bondtech LGX Lite Pro', price: [70, 95], note: 'Premium, sehr gleichmäßiger Vorschub.' },
      { id: 'sherpa', name: 'Sherpa Mini', price: [25, 45], note: 'Leicht, Open-Source-Design.' },
    ] },
  { id: 'toolhead', title: 'Toolhead-Board', why: 'Nur ein Kabel (CAN oder USB) zum Druckkopf statt 15 Adern.', qty: () => 1, show: (_, r) => r.toolheadCan, pick: () => 'ebb36',
    options: () => [
      { id: 'ebb36', name: 'BTT EBB36 v1.2 (CAN)', price: [20, 30], note: 'Mit ADXL345, für Stealthburner/36er-Motor. In der Klipper-Config vorkonfiguriert.' },
      { id: 'ebb42', name: 'BTT EBB42 v1.2 (CAN)', price: [20, 30], note: 'Für 42er-Extrudermotor.' },
      { id: 'sht36', name: 'Mellow Fly SHT36 v2', price: [25, 35], note: 'Alternative mit Max31865 für PT100.' },
      { id: 'nitehawk', name: 'LDO Nitehawk-SB (USB)', price: [40, 55], note: 'USB statt CAN, Stealthburner-spezifisch.' },
      { id: 'u2c', name: 'BTT U2C (USB-CAN-Adapter)', price: [12, 18], note: 'Nötig, wenn das Mainboard keinen CAN-Bridge-Modus nutzt.' },
    ] },
  { id: 'probe', title: 'Z-Sensor', why: 'Automatisches Nivellieren und Bed Mesh.', qty: () => 1, show: (_, r) => r.probe,
    pick: (f) => (f.id === 'slinger' ? 'bltouch' : f.id === 'v0' ? 'endstop' : 'beacon'),
    options: () => [
      { id: 'beacon', name: 'Beacon RevH (Wirbelstrom + Kontakt)', price: [75, 95], note: 'Mesh in Sekunden, mit ADXL – sehr komfortabel.' },
      { id: 'cartographer', name: 'Cartographer 3D', price: [60, 85], note: 'Wirbelstrom mit Touch-Modus.' },
      { id: 'eddy', name: 'BTT Eddy USB', price: [20, 30], note: 'Günstiger Wirbelstrom-Sensor, Klipper-nativ.' },
      { id: 'tap', name: 'Voron Tap (OptoTap + Schiene)', price: [25, 40], note: 'Düse ist der Sensor – kein Versatz.' },
      { id: 'klicky', name: 'Klicky (Mikroschalter, magnetisch)', price: [8, 15], note: 'Sehr günstig, braucht Docking-Makros.' },
      { id: 'bltouch', name: 'BLTouch v3.1 (Original)', price: [35, 45], note: 'Klassiker für Bettschubser.' },
      { id: 'ind', name: 'Induktiver Sensor PL-08N', price: [5, 12], note: 'Nur auf Stahlplatten, temperaturabhängig.' },
      { id: 'endstop', name: 'Nur Z-Endschalter', price: [2, 5], note: 'Keine Mesh-Funktion.' },
    ] },
  { id: 'bed', title: 'Heizbett und Druckplatte', why: 'Gleichmäßige Wärme und gute Haftung.', qty: () => 1, pick: (f) => (f.id === 'v0' || f.id === 'slinger' ? 'dc' : 'ac'),
    options: (f, r) => ([
      { id: 'ac', name: `Alu-Gussplatte ${r.size} mm + Silikon-Heizmatte 230 V + SSR`, price: [70, 130], note: 'Schnell aufgeheizt, für Gehäusedrucker. SSR und Thermosicherung Pflicht!' },
      { id: 'dc', name: `Heizbett 24 V ${r.size} mm (Alu)`, price: [25, 50], note: 'Einfach, für kleine Betten ausreichend.' },
      { id: 'pei', name: 'Federstahlblech mit texturiertem PEI (zusätzlich)', price: [20, 40], note: 'Teile lösen sich nach dem Abkühlen fast von selbst.' },
    ] as Opt[]).filter((o) => !(f.id === 'v0' && o.id === 'ac')) },
  { id: 'psu', title: 'Netzteil', why: 'Reserve für Motoren und Heizbett (24-V-Bett braucht mehr).', qty: () => 1, pick: (f) => (f.id === 'v0' ? 'lrs150' : 'lrs200'),
    options: () => [
      { id: 'lrs150', name: 'Mean Well LRS-150-24', price: [20, 30], note: 'Für kleine Drucker.' },
      { id: 'lrs200', name: 'Mean Well LRS-200-24', price: [25, 35], note: 'Standard bei AC-Bett.' },
      { id: 'lrs350', name: 'Mean Well LRS-350-24', price: [35, 50], note: 'Für 24-V-Bett ab 300 mm.' },
      { id: 'uhp350', name: 'Mean Well UHP-350-24 (lüfterlos)', price: [55, 75], note: 'Leise, sehr hochwertig.' },
      { id: 'rs25', name: 'Mean Well RS-25-5 (5 V für den Pi)', price: [10, 15], note: 'Eigene Versorgung für den Klipper-Rechner.' },
    ] },
  { id: 'cam', title: 'Kamera', why: 'Fernüberwachung und Zeitraffer.', qty: () => 1, show: (_, r) => r.camera, pick: () => 'picam3',
    options: () => [
      { id: 'picam3', name: 'Raspberry Pi Camera Module 3', price: [28, 40], note: 'Autofokus, gute Bildqualität.' },
      { id: 'c270', name: 'Logitech C270 (USB)', price: [20, 30], note: 'Einfach, funktioniert mit crowsnest.' },
      { id: 'endo', name: 'USB-Endoskop-Kamera', price: [10, 20], note: 'Klein, gut für die Düsenansicht.' },
    ] },
  { id: 'screen', title: 'Display', why: 'Bedienung direkt am Drucker (KlipperScreen).', qty: () => 1, show: (_, r) => r.screen, pick: () => 'hdmi5',
    options: () => [
      { id: 'hdmi5', name: 'BTT HDMI5 (5 Zoll, Touch)', price: [40, 55], note: 'KlipperScreen-tauglich.' },
      { id: 'hdmi7', name: 'BTT HDMI7 (7 Zoll, Touch)', price: [55, 70], note: 'Größer, gut ablesbar.' },
      { id: 'pitouch', name: 'Raspberry Pi Touch Display 2', price: [60, 80], note: 'Direkt per DSI am Pi.' },
    ] },
  { id: 'enc', title: 'Gehäuse', why: 'Pflicht für ABS/ASA, hält die Wärme gleichmäßig.', qty: () => 1, show: (_, r) => r.enclosure, pick: () => 'acryl',
    options: () => [
      { id: 'acryl', name: 'Acryl-/Polycarbonat-Paneele zugeschnitten + Magnete', price: [70, 140], note: 'Klassisches Voron-Gehäuse.' },
      { id: 'filter', name: 'Aktivkohle-/HEPA-Filter (Nevermore)', price: [20, 45], note: 'Gegen Styrol-Geruch bei ABS/ASA.' },
    ] },
  { id: 'misc', title: 'Kleinteile', why: 'Riemen, Lager, Schrauben, Kabel, Kettenführung.', qty: () => 1, pick: () => 'kit',
    options: () => [
      { id: 'kit', name: 'Schrauben-/Mutternsatz, Riemen GT2 6/9 mm, Lager, Kabel', price: [60, 120], note: 'Gates-Riemen bevorzugen.' },
      { id: 'kitp', name: 'Premium: Gates-Riemen, Original-Lager, PTFE-Litzen', price: [100, 170], note: 'Weniger Ärger beim Einstellen.' },
    ] },
];

export const searchUrl = (q: string) => [
  { label: 'Amazon', url: `https://www.amazon.de/s?k=${encodeURIComponent(q)}` },
  { label: 'AliExpress', url: `https://www.aliexpress.com/wholesale?SearchText=${encodeURIComponent(q)}` },
  { label: 'idealo', url: `https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q=${encodeURIComponent(q)}` },
];
