/** Menüpunkt „Schattenlampen-Designer“ – eigene Seite auf Basis der Generator-Seite. */
import { mountGenerator } from '../generator/page';
import { SHADOW_GENS } from './gens';

export const mountShadow = (root: HTMLElement) => mountGenerator(root, {
  gens: SHADOW_GENS, first: 'cyl', prefix: 'sh', sample: 'silhouette',
  help: `<h4>So entsteht das Schattenbild</h4><p class="muted">Eine kleine, klare LED wirkt wie ein Punkt: Jeder Lichtstrahl geht geradeaus durch die Schablone an die Wand.
    Für „auf eine Wand“ wird jeder Punkt der Zylinderwand von der LED aus auf die Wand projiziert und dort im Bild nachgeschaut – so erscheint das Motiv
    an der Wand unverzerrt, obwohl es auf dem Zylinder gestreckt aussieht. Lampe und Wandabstand so aufstellen wie eingestellt.</p>
    <p class="muted">Regeln: Wand 1,2–3 mm, Stege ≥ 0,8 mm, Details ≥ 0,5 mm, dunkles mattes Filament. Schwarz im Bild = Material = Schatten.</p>`,
});
