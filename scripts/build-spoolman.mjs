// Baut src/filament/spoolman.json aus einer SpoolmanDB-Kopie (github.com/Donkie/SpoolmanDB, MIT).
// Aufruf: git clone --depth 1 https://github.com/Donkie/SpoolmanDB /tmp/SpoolmanDB && node scripts/build-spoolman.mjs /tmp/SpoolmanDB
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const dir = process.argv[2] ?? '/tmp/SpoolmanDB';
/** SpoolmanDB-Material → KoschiPrint-Material-ID */
const map = (mat, name) => {
  const m = mat.toUpperCase();
  if (/SUPPORT/i.test(name)) return null;
  if (m === 'PLA' || m === 'PLA+' || m === 'HTPLA+' || m === 'PLAX') return /silk/i.test(name) ? 'pla-silk' : 'pla';
  if (m === 'PLA-CF') return 'pla-cf';
  if (m === 'PETG' || m === 'PCTG' || m === 'HTPET+') return 'petg';
  if (/^PETG-CF/.test(m)) return 'petg-cf';
  if (/^ABS\+?$/.test(m) || /^ABS\+(MATTE|GLOSS)$/.test(m)) return 'abs';
  if (m === 'ASA' || m === 'ASA-X' || m === 'EASYASA') return 'asa';
  if (/^TPU(-9[0-8]A)?$/.test(m)) return 'tpu';
  if (m === 'PC' || m === 'PC+ABS' || m === 'PC+FR') return 'pc';
  if (/^(PA|PA6|PA11|PA12|PAHT)-CF\d*$/.test(m)) return 'pa-cf';
  return null;
};
const out = {};
for (const f of readdirSync(`${dir}/filaments`)) {
  const j = JSON.parse(readFileSync(`${dir}/filaments/${f}`, 'utf8'));
  for (const x of j.filaments) {
    const id = map(x.material, x.name);
    if (!id || !(x.diameters ?? []).includes(1.75)) continue;
    const label = x.name.replace('{color_name}', '').replace(/\s+/g, ' ').trim() || x.material;
    const colors = (x.colors ?? []).map((c) => c.hex ?? c.hexes?.[0]).filter(Boolean);
    (out[id] ??= []).push({ b: j.manufacturer, n: label === x.material ? x.material : `${x.material} ${label}`, t: x.extruder_temp_range ?? (x.extruder_temp ? [x.extruder_temp] : undefined), bed: x.bed_temp_range ?? (x.bed_temp ? [x.bed_temp] : undefined), d: x.density, c: colors.slice(0, 16), cn: colors.length });
  }
}
for (const k of Object.keys(out)) out[k].sort((a, b) => b.cn - a.cn || a.b.localeCompare(b.b));
let rev = ''; try { rev = execSync('git log -1 --format=%h_%cs', { cwd: dir }).toString().trim(); } catch { /* egal */ }
writeFileSync('src/filament/spoolman.json', JSON.stringify({ source: 'SpoolmanDB (MIT) ' + rev, materials: out }));
console.log(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])));
