/**
 * Materialdaten – typische Richtwerte aus Herstellerdatenblättern (Bambu Lab, Polymaker, Prusament, Creality).
 * Werte schwanken je nach Hersteller; sie dienen zum Vergleichen, nicht als Garantie.
 * Skalen 1–5: 5 = sehr gut.
 */
export interface Material {
  id: string;
  name: string;
  kind: 'FDM' | 'Resin';
  nozzle?: [number, number]; // °C
  bed?: [number, number]; // °C
  hdt: number; // Wärmeformbeständigkeit °C (HDT @0,45 MPa), Resin: ca. Erweichung
  strength: number; // Zugfestigkeit
  impact: number; // Schlagzähigkeit / Zähigkeit
  stiffness: number; // Steifigkeit
  flex: number; // Flexibilität
  uv: number; // UV-/Witterungsbeständigkeit
  surface: number; // Optik / Oberflächenqualität
  ease: number; // Druckbarkeit
  creep: number; // Kriechfestigkeit unter Dauerlast
  chem: number; // Chemikalien-/Ölbeständigkeit
  needsEnclosure: boolean;
  abrasive: boolean; // braucht gehärtete Düse
  dryHours?: string; // Trocknung
  pricePerKg: [number, number]; // € Richtwert
  pros: string[];
  cons: string[];
  tips: string[];
}

export const MATERIALS: Material[] = [
  { id: 'pla', name: 'PLA (Basic/Matte)', kind: 'FDM', nozzle: [200, 220], bed: [55, 65], hdt: 55, strength: 4, impact: 2, stiffness: 4, flex: 1, uv: 2, surface: 4, ease: 5, creep: 2, chem: 2, needsEnclosure: false, abrasive: false, pricePerKg: [15, 22],
    pros: ['Sehr leicht zu drucken, kaum Verzug', 'Hohe Steifigkeit und gute Maßhaltigkeit', 'Große Farbauswahl, günstig'],
    cons: ['Wird ab ca. 55 °C weich – nicht ins Auto oder in die Sonne', 'Spröde bei Schlag, kriecht unter Dauerlast'],
    tips: ['Bei P1S/K1 Max Tür bzw. Deckel einen Spalt öffnen, sonst Hitzestau und Düsenverstopfung', 'Lüfter 100 %'] },
  { id: 'pla-silk', name: 'PLA Silk', kind: 'FDM', nozzle: [210, 230], bed: [55, 65], hdt: 53, strength: 2, impact: 2, stiffness: 3, flex: 1, uv: 2, surface: 5, ease: 4, creep: 2, chem: 2, needsEnclosure: false, abrasive: false, pricePerKg: [18, 26],
    pros: ['Seidenglanz, kaschiert Schichtlinien sehr gut', 'Ideal für Figuren und Deko'],
    cons: ['Schwache Schichthaftung – nicht für belastete Teile', 'Etwas langsamer drucken für vollen Glanz'],
    tips: ['Außenwand langsam (≤ 60 mm/s) für maximalen Glanz', 'Etwas höhere Temperatur verbessert Haftung'] },
  { id: 'pla-cf', name: 'PLA-CF', kind: 'FDM', nozzle: [210, 230], bed: [55, 65], hdt: 57, strength: 4, impact: 2, stiffness: 5, flex: 1, uv: 2, surface: 4, ease: 4, creep: 3, chem: 2, needsEnclosure: false, abrasive: true, pricePerKg: [28, 38],
    pros: ['Sehr steif und maßhaltig, matte technische Optik', 'Druckt fast so einfach wie PLA'],
    cons: ['Abrasiv – braucht gehärtete Düse', 'Hitze wie PLA, spröde'],
    tips: ['P1S: gehärtete Stahldüse nachrüsten (Serie ist Edelstahl); K1 Max hat ab Werk eine gehärtete Düse', 'Düse 0,4 mm reicht, 0,6 mm reduziert Verstopfungsrisiko'] },
  { id: 'petg', name: 'PETG', kind: 'FDM', nozzle: [230, 255], bed: [70, 80], hdt: 70, strength: 3, impact: 4, stiffness: 3, flex: 2, uv: 3, surface: 3, ease: 4, creep: 3, chem: 4, needsEnclosure: false, abrasive: false, dryHours: '65 °C, 6–8 h', pricePerKg: [16, 24],
    pros: ['Zäh statt spröde, gute Schichthaftung', 'Chemikalien- und wasserbeständig', 'Kein Gehäuse nötig'],
    cons: ['Fädenziehen, glänzt leicht', 'Wird ab ca. 70 °C weich'],
    tips: ['Auf glatter PEI-Platte Trennmittel/Klebestift nutzen, sonst reißt es Stücke aus', 'Lüfter 30–50 %, Retraction sauber einstellen'] },
  { id: 'petg-cf', name: 'PETG-CF', kind: 'FDM', nozzle: [240, 260], bed: [70, 80], hdt: 75, strength: 4, impact: 3, stiffness: 4, flex: 1, uv: 3, surface: 4, ease: 4, creep: 4, chem: 4, needsEnclosure: false, abrasive: true, dryHours: '65 °C, 8 h', pricePerKg: [30, 40],
    pros: ['Steifer als PETG, sehr matte Oberfläche, kaum Fäden', 'Gut für Halterungen und Gehäuse'],
    cons: ['Abrasiv – gehärtete Düse nötig'],
    tips: ['Trocken halten, sonst Blasen und raue Oberfläche'] },
  { id: 'abs', name: 'ABS', kind: 'FDM', nozzle: [240, 270], bed: [90, 100], hdt: 95, strength: 3, impact: 4, stiffness: 3, flex: 2, uv: 2, surface: 3, ease: 3, creep: 3, chem: 3, needsEnclosure: true, abrasive: false, pricePerKg: [16, 24],
    pros: ['Hitzebeständig bis ca. 95 °C, schlagzäh', 'Mit Aceton glättbar und klebbar'],
    cons: ['Verzieht sich ohne Gehäuse, riecht', 'Vergilbt und versprödet im Freien'],
    tips: ['Gehäuse geschlossen lassen, Lüfter 0–20 %', 'Abluft/Filter: P1S nutzt Aktivkohlefilter, trotzdem lüften'] },
  { id: 'asa', name: 'ASA', kind: 'FDM', nozzle: [240, 270], bed: [90, 100], hdt: 95, strength: 3, impact: 4, stiffness: 3, flex: 2, uv: 5, surface: 4, ease: 3, creep: 3, chem: 3, needsEnclosure: true, abrasive: false, pricePerKg: [22, 30],
    pros: ['Wie ABS, aber UV- und witterungsbeständig', 'Erste Wahl für Außenteile und Autoteile'],
    cons: ['Braucht Gehäuse, etwas teurer als ABS'],
    tips: ['Gehäuse geschlossen, Lüfter 0–30 %', 'Bei großen Teilen Brim gegen Ecken-Verzug'] },
  { id: 'tpu', name: 'TPU 95A', kind: 'FDM', nozzle: [220, 240], bed: [35, 50], hdt: 60, strength: 2, impact: 5, stiffness: 1, flex: 5, uv: 3, surface: 3, ease: 3, creep: 2, chem: 4, needsEnclosure: false, abrasive: false, dryHours: '55 °C, 6 h', pricePerKg: [25, 38],
    pros: ['Gummiartig und flexibel, extrem zäh', 'Dämpfer, Füße, Dichtungen, Schutzhüllen'],
    cons: ['Langsam drucken, nicht über das AMS (P1S) führen'],
    tips: ['Max. ca. 3,6 mm³/s Fluss', 'P1S: externe Spule, nicht durch das AMS'] },
  { id: 'pc', name: 'PC (Polycarbonat)', kind: 'FDM', nozzle: [260, 290], bed: [100, 110], hdt: 115, strength: 4, impact: 5, stiffness: 4, flex: 2, uv: 3, surface: 3, ease: 2, creep: 4, chem: 3, needsEnclosure: true, abrasive: false, dryHours: '70 °C, 8 h', pricePerKg: [30, 45],
    pros: ['Sehr hitze- und schlagfest', 'Für hoch belastete, warme Teile'],
    cons: ['Anspruchsvoll: hohe Bett- und Düsentemperatur, starker Verzug', 'P1S/K1 Max kommen mit dem Bett nur auf ca. 100 °C'],
    tips: ['Gehäuse vorheizen, Brim, Lüfter aus', 'Gut getrocknet drucken'] },
  { id: 'pa-cf', name: 'PA-CF / PAHT-CF (Nylon)', kind: 'FDM', nozzle: [260, 300], bed: [80, 100], hdt: 150, strength: 5, impact: 4, stiffness: 5, flex: 1, uv: 3, surface: 4, ease: 2, creep: 5, chem: 5, needsEnclosure: true, abrasive: true, dryHours: '80 °C, 12 h – direkt aus der Trockenbox drucken', pricePerKg: [55, 80],
    pros: ['Höchste Festigkeit und Hitzebeständigkeit im Hobbybereich', 'Für Zahnräder, Halter am Motor, Werkzeuge'],
    cons: ['Sehr feuchteempfindlich, abrasiv, teuer'],
    tips: ['Gehärtete Düse Pflicht', 'Nach dem Druck ggf. tempern für volle Festigkeit'] },

  { id: 'resin-std', name: 'Standard-Resin', kind: 'Resin', hdt: 50, strength: 3, impact: 1, stiffness: 4, flex: 1, uv: 1, surface: 5, ease: 5, creep: 2, chem: 2, needsEnclosure: false, abrasive: false, pricePerKg: [20, 35],
    pros: ['Feinste Details, günstig', 'Ideal für Figuren und Miniaturen'],
    cons: ['Spröde, bricht bei dünnen Stellen', 'Vergilbt bei Dauer-UV'],
    tips: ['Mars 2: Belichtung ca. 2–3 s, M7: ca. 1,5–2,5 s – mit Testmatrix kalibrieren', 'Hohl drucken mit Ablauflöchern spart Harz und Saugnapfkräfte'] },
  { id: 'resin-abs', name: 'ABS-like Resin', kind: 'Resin', hdt: 60, strength: 4, impact: 3, stiffness: 3, flex: 2, uv: 2, surface: 5, ease: 5, creep: 3, chem: 3, needsEnclosure: false, abrasive: false, pricePerKg: [28, 40],
    pros: ['Deutlich zäher als Standard-Resin bei gleicher Detailtreue', 'Guter Allrounder für Figuren mit dünnen Teilen'],
    cons: ['Etwas längere Belichtung'],
    tips: ['Belichtung ca. 10–20 % über Standard-Resin'] },
  { id: 'resin-ww', name: 'Wasserwaschbares Resin', kind: 'Resin', hdt: 45, strength: 2, impact: 1, stiffness: 3, flex: 1, uv: 1, surface: 5, ease: 4, creep: 2, chem: 1, needsEnclosure: false, abrasive: false, pricePerKg: [25, 38],
    pros: ['Kein IPA nötig, Reinigung mit Wasser'],
    cons: ['Spröder, nimmt Feuchtigkeit auf', 'Waschwasser trotzdem nicht in den Abfluss'],
    tips: ['Waschwasser in der Sonne aushärten lassen und als Sondermüll entsorgen'] },
  { id: 'resin-tough', name: 'Tough-/Engineering-Resin', kind: 'Resin', hdt: 70, strength: 4, impact: 4, stiffness: 3, flex: 2, uv: 2, surface: 4, ease: 4, creep: 3, chem: 3, needsEnclosure: false, abrasive: false, pricePerKg: [40, 70],
    pros: ['Schlagzäh, für Clips, Schnappverbindungen und Funktionsteile'],
    cons: ['Teurer, etwas weniger Detail als Standard'],
    tips: ['Nachhärtung nach Herstellerangabe, nicht überhärten'] },
  { id: 'resin-flex', name: 'Flex-Resin (≈ 70A)', kind: 'Resin', hdt: 40, strength: 1, impact: 5, stiffness: 1, flex: 5, uv: 2, surface: 4, ease: 3, creep: 1, chem: 2, needsEnclosure: false, abrasive: false, pricePerKg: [45, 70],
    pros: ['Gummiartig, für Dichtungen und Griffe'],
    cons: ['Schwierig zu stützen, oft mit Standard-Resin gemischt'],
    tips: ['Dickere Stützen, langsame Hubgeschwindigkeit'] },
];
