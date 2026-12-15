/** Eingebaute Beispielbilder (im Browser gezeichnet, keine fremden Bilder) zum Ausprobieren der Bild-Generatoren. */
export function sampleImage(kind: 'photo' | 'silhouette'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 800; c.height = 500;
  const g = c.getContext('2d')!;
  if (kind === 'photo') {
    // Abendhimmel mit Mond, Bergen und Bäumen – weiche Verläufe zeigen den Lithophane-Effekt gut
    const sky = g.createLinearGradient(0, 0, 0, 500);
    sky.addColorStop(0, '#1c2433'); sky.addColorStop(0.55, '#8a93a6'); sky.addColorStop(1, '#e9e2d0');
    g.fillStyle = sky; g.fillRect(0, 0, 800, 500);
    const moon = g.createRadialGradient(600, 120, 10, 600, 120, 70);
    moon.addColorStop(0, '#ffffff'); moon.addColorStop(0.8, '#f2f2ea'); moon.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = moon; g.beginPath(); g.arc(600, 120, 70, 0, 7); g.fill();
    g.fillStyle = '#b9b6ab'; for (const [x, y, r] of [[580, 100, 12], [625, 140, 9], [600, 150, 6]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    const hill = (col: string, base: number, amp: number, f: number) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, 500); for (let x = 0; x <= 800; x += 10) g.lineTo(x, base - amp * Math.sin(x * f) - amp * 0.5 * Math.sin(x * f * 2.7 + 1)); g.lineTo(800, 500); g.fill(); };
    hill('#5a6070', 330, 60, 0.009); hill('#3a3f4a', 390, 40, 0.014); hill('#22252b', 450, 25, 0.02);
    g.fillStyle = '#15171b';
    for (let i = 0; i < 9; i++) { const x = 40 + i * 90 + (i % 2) * 30, h = 70 + (i * 37) % 60; g.beginPath(); g.moveTo(x, 470 - h); g.lineTo(x - 22, 470); g.lineTo(x + 22, 470); g.fill(); }
    g.fillStyle = '#f5f1e6'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.fillText('KoschiPrint', 400, 250);
  } else {
    // Silhouette: Baum mit Vögeln und Mond, schwarz auf weiß (schwarz = Material = Schatten)
    g.fillStyle = '#fff'; g.fillRect(0, 0, 800, 500);
    g.fillStyle = '#000';
    g.beginPath(); g.arc(620, 110, 60, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(645, 95, 55, 0, 7); g.fill();
    g.fillStyle = '#000';
    g.fillRect(0, 440, 800, 60);
    const branch = (x: number, y: number, a: number, l: number, wd: number, d: number) => {
      if (d === 0 || l < 8) return;
      const x2 = x + l * Math.cos(a), y2 = y - l * Math.sin(a);
      g.lineWidth = wd; g.lineCap = 'round'; g.strokeStyle = '#000'; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
      branch(x2, y2, a + 0.45, l * 0.72, wd * 0.7, d - 1); branch(x2, y2, a - 0.38, l * 0.75, wd * 0.7, d - 1);
    };
    branch(260, 445, Math.PI / 2, 120, 26, 8);
    const bird = (x: number, y: number, s: number) => { g.lineWidth = 5; g.beginPath(); g.moveTo(x - s, y - s * 0.4); g.quadraticCurveTo(x - s * 0.4, y - s * 0.6, x, y); g.quadraticCurveTo(x + s * 0.4, y - s * 0.6, x + s, y - s * 0.4); g.stroke(); };
    bird(480, 200, 26); bird(540, 250, 20); bird(430, 260, 16);
    g.font = 'bold 60px sans-serif'; g.textAlign = 'center'; g.fillText('Gute Nacht', 560, 400);
  }
  return c;
}
