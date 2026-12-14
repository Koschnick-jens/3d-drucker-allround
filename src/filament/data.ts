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

/** Düsenempfehlung je Material (Größe und Düsenmaterial). */
export interface NozzleAdvice { sizes: string; best: string; material: string; why: string }
export function nozzleAdvice(m: Material, printer?: { id: string; hardenedNozzleStock?: boolean }): NozzleAdvice | null {
  if (m.kind !== 'FDM') return null;
  const big = printer?.id === 'p1s' || printer?.id === 'k1max' ? '0,8 mm ist bei P1S und K1 Max die größte Düse vom Hersteller. 1,0 mm nur mit High-Flow-Hotend am Eigenbau.' : '0,8–1,0 mm nur mit High-Flow-Hotend und kräftigem Extruder.';
  if (m.abrasive) return {
    sizes: '0,6–1,0 mm', best: m.id === 'pa-cf' ? '0,6 mm (bei großen Teilen 0,8 mm)' : '0,6 mm',
    material: 'gehärteter Stahl (oder Hartmetall/Rubin)',
    why: `Kohle-/Glasfasern schleifen Messing und Edelstahl in wenigen hundert Gramm aus und verstopfen enge Düsen. Ab 0,6 mm laufen die Fasern sauber durch, Teile werden fester und der Druck schneller. 0,4 mm nicht empfohlen – auch gehärtet setzen sich Fasern und Pigmente schnell fest und die Düse verstopft (so auch die einhellige Erfahrung in den Foren). ${big} Gehärtete Düsen leiten Wärme schlechter: Temperatur um 5–10 °C anheben.${printer?.id === 'p1s' && !printer.hardenedNozzleStock ? ' Dein P1S hat ab Werk Edelstahl, also erst umrüsten.' : printer?.hardenedNozzleStock ? ' Dein Drucker hat ab Werk eine gehärtete Düse.' : ''}` };
  if (m.id === 'tpu') return { sizes: '0,4–0,6 mm', best: '0,4 mm', material: 'Messing oder Edelstahl', why: 'Weiches Filament knickt bei hohem Gegendruck aus. Keine 0,2-mm-Düse, langsam drucken (≈ 3–4 mm³/s).' };
  if (m.id === 'pla-silk') return { sizes: '0,4 mm', best: '0,4 mm', material: 'Messing oder Edelstahl', why: 'Für vollen Glanz feine Linien und langsame Außenwände. Größere Düsen machen die Oberfläche matter.' };
  return { sizes: '0,2–0,8 mm', best: '0,4 mm (0,6 mm für Funktionsteile)', material: 'Messing, Edelstahl oder gehärtet',
    why: `0,2 mm für feine Details und Miniaturen, 0,4 mm als Allrounder, 0,6 mm für stabile Funktionsteile und doppelt so schnelle Drucke. ${big} Achtung bei Sondervarianten mit Füllstoffen oder viel Pigment (CF/GF, Glow-in-the-dark, Holz, Metall, Marmor/Stein): gehärtete Düse ab 0,6 mm, 0,4 mm verstopft leicht.` };
}
/** Faustregeln je Düsengröße für Schichthöhe und Linienbreite. */
export const NOZZLE_RULES = [
  { d: '0,2 mm', layer: '0,06–0,14 mm', use: 'Miniaturen, feine Schrift', note: 'Langsam, verstopft leicht, nicht für CF/GF.' },
  { d: '0,4 mm', layer: '0,08–0,28 mm', use: 'Allround', note: 'Standard ab Werk. Nicht für CF/GF und stark pigmentierte/gefüllte Filamente – verstopft auch gehärtet leicht.' },
  { d: '0,6 mm', layer: '0,18–0,42 mm', use: 'Funktionsteile, CF/GF-Filamente', note: 'Kleinste empfohlene Größe für CF/GF, Glow, Holz und Metall (gehärtet). Fester und schneller, Details etwas gröber.' },
  { d: '0,8 mm', layer: '0,24–0,56 mm', use: 'Große, robuste Teile', note: 'Sehr schnell, braucht hohen Volumenfluss.' },
  { d: '1,0 mm', layer: '0,3–0,7 mm', use: 'Sehr große Teile, Vasen', note: 'Nur mit High-Flow-Hotend, nicht ab Werk für P1S/K1 Max.' },
];

/** Dichte in g/cm³ (Richtwerte der Hersteller). */
export const DENSITY: Record<string, number> = { pla: 1.24, 'pla-silk': 1.24, 'pla-cf': 1.29, petg: 1.27, 'petg-cf': 1.3, abs: 1.04, asa: 1.07, tpu: 1.21, pc: 1.2, 'pa-cf': 1.2, 'resin-std': 1.15, 'resin-abs': 1.15, 'resin-ww': 1.12, 'resin-tough': 1.15, 'resin-flex': 1.1 };
export const density = (m?: Material | null) => (m ? DENSITY[m.id] ?? 1.24 : 1.24);

export interface MatCheckCtx { maxTemp?: number; outdoor?: boolean; mechanical?: boolean; flexible?: boolean; printer?: { type: string; enclosed: boolean; hardenedNozzleStock?: boolean; maxNozzle?: number; maxBed?: number; name: string }; recommended?: Material | null; heatSource?: string }
/** Prüft ein selbst gewähltes Material gegen den Einsatz und liefert Warnungen (leer = passt). */
export function materialCheck(m: Material, c: MatCheckCtx): { level: 'warn' | 'error'; text: string }[] {
  const out: { level: 'warn' | 'error'; text: string }[] = [];
  const pr = c.printer;
  if (pr && pr.type !== m.kind) out.push({ level: 'error', text: `${m.name} ist ${m.kind === 'Resin' ? 'Resin' : 'Filament'} – der ${pr.name} druckt ${pr.type === 'Resin' ? 'Resin' : 'Filament'}.` });
  if (c.maxTemp != null) {
    if (m.hdt <= c.maxTemp) out.push({ level: 'error', text: `Wird zu heiß: ${m.name} wird ab ca. ${m.hdt} °C weich, erwartet sind bis ${Math.round(c.maxTemp)} °C${c.heatSource ? ` (${c.heatSource})` : ''}. Teil kann sich verformen oder schmelzen.` });
    else if (m.hdt < c.maxTemp + 15) out.push({ level: 'warn', text: `Knapp: ${m.name} wird ab ca. ${m.hdt} °C weich, erwartet sind bis ${Math.round(c.maxTemp)} °C${c.heatSource ? ` (${c.heatSource})` : ''}. Weniger als 15 °C Reserve – bei Dauerwärme kann es sich langsam verziehen.` });
  }
  if (c.outdoor && m.uv < 3) out.push({ level: 'warn', text: `${m.name} ist nicht UV-beständig – draußen wird es spröde und bleicht aus (besser ASA).` });
  if (c.mechanical && c.recommended && m.strength + m.creep < c.recommended.strength + c.recommended.creep - 2) out.push({ level: 'warn', text: `Für Belastung deutlich schwächer als die Empfehlung ${c.recommended.name}.` });
  if (c.flexible && m.flex < 3) out.push({ level: 'warn', text: `${m.name} ist steif – für biegsame Teile TPU nehmen.` });
  if (pr && m.kind === 'FDM') {
    if (m.abrasive && !pr.hardenedNozzleStock) out.push({ level: 'warn', text: `${m.name} braucht eine gehärtete Düse ab 0,6 mm – der ${pr.name} hat ab Werk keine.` });
    if (m.needsEnclosure && !pr.enclosed) out.push({ level: 'warn', text: `${m.name} braucht einen geschlossenen Bauraum (Verzug, Risse).` });
    if (m.nozzle && pr.maxNozzle && m.nozzle[0] > pr.maxNozzle) out.push({ level: 'error', text: `${m.name} braucht mindestens ${m.nozzle[0]} °C Düse – der ${pr.name} schafft nur ${pr.maxNozzle} °C.` });
    if (m.bed && pr.maxBed && m.bed[0] > pr.maxBed) out.push({ level: 'warn', text: `${m.name} will ${m.bed[0]} °C Bett – der ${pr.name} schafft ${pr.maxBed} °C.` });
  }
  return out;
}
