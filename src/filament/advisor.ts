import { MATERIALS, type Material } from './data';
import type { Printer } from '../printers';

export type Purpose = 'deko' | 'funktion' | 'mechanik' | 'aussen' | 'hitze' | 'flex';

export interface Needs {
  purpose: Purpose;
  maxTemp: number; // °C im Einsatz
  load: number; // 0–3
  impact: number; // 0–3
  outdoor: boolean;
  flexible: boolean;
  looks: number; // 0–3 Wichtigkeit Optik
  chemicals: boolean;
  budget: number; // €/kg max
  hasHardenedNozzle: boolean;
}

export const PURPOSES: { id: Purpose; label: string; defaults: Partial<Needs> }[] = [
  { id: 'deko', label: 'Deko / Figur', defaults: { maxTemp: 35, load: 0, impact: 0, looks: 3, outdoor: false, flexible: false } },
  { id: 'funktion', label: 'Funktionsteil (Halter, Gehäuse)', defaults: { maxTemp: 45, load: 1, impact: 1, looks: 1, outdoor: false, flexible: false } },
  { id: 'mechanik', label: 'Mechanisch belastet (Zahnrad, Hebel)', defaults: { maxTemp: 50, load: 3, impact: 2, looks: 0, outdoor: false, flexible: false } },
  { id: 'aussen', label: 'Draußen / Sonne', defaults: { maxTemp: 65, load: 1, impact: 2, looks: 1, outdoor: true, flexible: false } },
  { id: 'hitze', label: 'Warm (Auto, Motor, Drucker)', defaults: { maxTemp: 85, load: 2, impact: 1, looks: 0, outdoor: false, flexible: false } },
  { id: 'flex', label: 'Flexibel (Dämpfer, Dichtung)', defaults: { maxTemp: 40, load: 1, impact: 3, looks: 0, outdoor: false, flexible: true } },
];

export interface Recommendation { mat: Material; score: number; fit: 'top' | 'ok' | 'no'; reasons: string[]; warnings: string[] }

export function recommend(needs: Needs, printer: Printer): Recommendation[] {
  const list = MATERIALS.filter((m) => m.kind === printer.type);
  const out: Recommendation[] = list.map((m) => {
    const reasons: string[] = [];
    const warnings: string[] = [];
    let score = 0;
    let ko = false;

    // Temperatur – harte Grenze mit 10 °C Sicherheitsabstand
    const margin = m.hdt - needs.maxTemp;
    if (margin < 0) { ko = true; warnings.push(`Wird bei ${needs.maxTemp} °C weich (Wärmeformbeständigkeit ca. ${m.hdt} °C).`); }
    else if (margin < 10) { score -= 2; warnings.push(`Nur ${margin} °C Reserve bis zur Erweichung (ca. ${m.hdt} °C) – knapp.`); }
    else { score += 1; reasons.push(`Hält ${needs.maxTemp} °C mit ${margin} °C Reserve aus (erweicht erst ab ca. ${m.hdt} °C).`); }

    if (needs.flexible) {
      if (m.flex >= 4) { score += 6; reasons.push('Gummiartig flexibel – genau das, was ein Dämpfer oder eine Dichtung braucht.'); }
      else { ko = true; warnings.push('Nicht flexibel.'); }
    } else if (m.flex >= 5) { score -= 4; warnings.push('Zu weich für ein formstabiles Teil.'); }

    if (needs.load) {
      const s = (m.strength + m.stiffness + m.creep) / 3;
      score += (s - 3) * needs.load;
      if (s >= 4) reasons.push(`Hohe Festigkeit/Steifigkeit (${m.strength}/5, ${m.stiffness}/5) und ${m.creep >= 4 ? 'gute' : 'brauchbare'} Kriechfestigkeit unter Dauerlast.`);
      else if (s < 3 && needs.load >= 2) warnings.push('Für hohe Dauerlast eher zu schwach oder kriecht.');
    }
    if (needs.impact) {
      score += (m.impact - 3) * needs.impact;
      if (m.impact >= 4) reasons.push('Zäh – bricht bei Schlag oder Sturz nicht so leicht.');
      else if (m.impact <= 2 && needs.impact >= 2) warnings.push('Spröde – kann bei Schlag brechen.');
    }
    if (needs.outdoor) {
      score += (m.uv - 3) * 2;
      if (m.uv >= 5) reasons.push('UV- und witterungsbeständig, vergilbt und versprödet draußen nicht.');
      else if (m.uv <= 2) warnings.push('Nicht UV-beständig – vergilbt/versprödet draußen.');
    }
    if (needs.looks) {
      score += (m.surface - 3) * needs.looks;
      if (m.surface >= 5) reasons.push('Sehr schöne Oberfläche, Schichtlinien fallen kaum auf.');
    }
    if (needs.chemicals) {
      score += m.chem - 3;
      if (m.chem >= 4) reasons.push('Beständig gegen Öl, Fett und viele Reiniger.'); else warnings.push('Nur mäßig chemikalienbeständig.');
    }
    score += (m.ease - 3) * 1.5;
    if (m.ease >= 5) reasons.push('Sehr einfach zu drucken, kaum Fehldrucke.');
    if (m.ease <= 2) warnings.push('Anspruchsvoll zu drucken.');

    // Drucker
    if (m.needsEnclosure && !printer.enclosed) { score -= 3; warnings.push(`Braucht ein Gehäuse – der ${printer.name} ist offen.`); }
    else if (m.needsEnclosure) reasons.push(`Der ${printer.name} ist geschlossen – passt.`);
    if (m.abrasive && !needs.hasHardenedNozzle) { score -= 3; warnings.push('Abrasiv: zerstört Edelstahl-/Messingdüsen. Erst gehärtete Düse einbauen, 0,6 mm oder größer (0,4 mm verstopft auch gehärtet leicht).'); }
    if (m.nozzle && printer.maxNozzle && m.nozzle[0] > printer.maxNozzle) { ko = true; warnings.push(`Braucht mind. ${m.nozzle[0]} °C Düse, der ${printer.name} schafft ${printer.maxNozzle} °C.`); }
    if (m.bed && printer.maxBed && m.bed[1] > printer.maxBed) { score -= 2.5; warnings.push(`Empfohlenes Bett ${m.bed[0]}–${m.bed[1]} °C, der ${printer.name} schafft ${printer.maxBed} °C – mit Brim und vorgeheiztem Gehäuse trotzdem machbar.`); }

    if (m.pricePerKg[0] > needs.budget) { score -= 2; warnings.push(`Teurer als dein Budget (ca. ${m.pricePerKg[0]}–${m.pricePerKg[1]} €/kg).`); }

    return { mat: m, score, fit: ko ? 'no' : 'ok', reasons, warnings };
  });
  out.sort((a, b) => (a.fit === 'no' ? 1 : 0) - (b.fit === 'no' ? 1 : 0) || b.score - a.score);
  const first = out.find((r) => r.fit !== 'no');
  if (first) first.fit = 'top';
  return out;
}
