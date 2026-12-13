import { zipSync, strToU8 } from 'fflate';
import type { IndexedMesh } from '../mesh/types';

export type PartType = 'normal_part' | 'modifier_part' | 'support_enforcer' | 'support_blocker' | 'negative_part';
export interface ProjectPart { name: string; mesh: IndexedMesh; type: PartType; settings?: Record<string, string> }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function meshXml(m: IndexedMesh): string {
  const parts: string[] = ['<mesh><vertices>\n'];
  const p = m.positions;
  let chunk = '';
  for (let i = 0; i < p.length; i += 3) {
    chunk += `<vertex x="${+p[i].toFixed(5)}" y="${+p[i + 1].toFixed(5)}" z="${+p[i + 2].toFixed(5)}"/>\n`;
    if (chunk.length > 1 << 20) { parts.push(chunk); chunk = ''; }
  }
  parts.push(chunk, '</vertices><triangles>\n');
  chunk = '';
  const ix = m.indices;
  for (let i = 0; i < ix.length; i += 3) {
    chunk += `<triangle v1="${ix[i]}" v2="${ix[i + 1]}" v3="${ix[i + 2]}"/>\n`;
    if (chunk.length > 1 << 20) { parts.push(chunk); chunk = ''; }
  }
  parts.push(chunk, '</triangles></mesh>');
  return parts.join('');
}

/**
 * Projekt-3MF im Format von Bambu Studio / OrcaSlicer:
 * ein Objekt aus mehreren Teilen (Körper, Modifier, Stützen-Erzwinger/-Blocker) mit eigenen Einstellungen
 * in Metadata/model_settings.config. Koordinaten sind absolute Bett-Koordinaten in mm.
 */
export function toProject3MF(name: string, parts: ProjectPart[], objectSettings: Record<string, string> = {}): Uint8Array {
  const n = parts.length;
  const objId = n + 1;
  const model: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="de-DE" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n<metadata name="Application">KoschiPrint</metadata>\n<metadata name="Title">${esc(name)}</metadata>\n<resources>\n`,
  ];
  parts.forEach((p, i) => model.push(`<object id="${i + 1}" type="model" name="${esc(p.name)}">`, meshXml(p.mesh), '</object>\n'));
  model.push(`<object id="${objId}" type="model" name="${esc(name)}"><components>\n`);
  parts.forEach((_, i) => model.push(`<component objectid="${i + 1}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n`));
  model.push(`</components></object>\n</resources>\n<build><item objectid="${objId}" transform="1 0 0 0 1 0 0 0 1 0 0 0" printable="1"/></build>\n</model>\n`);

  const cfg: string[] = ['<?xml version="1.0" encoding="UTF-8"?>\n<config>\n', `  <object id="${objId}">\n    <metadata key="name" value="${esc(name)}"/>\n    <metadata key="extruder" value="1"/>\n`];
  for (const [k, v] of Object.entries(objectSettings)) cfg.push(`    <metadata key="${esc(k)}" value="${esc(v)}"/>\n`);
  parts.forEach((p, i) => {
    cfg.push(`    <part id="${i + 1}" subtype="${p.type}">\n      <metadata key="name" value="${esc(p.name)}"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n`);
    for (const [k, v] of Object.entries(p.settings ?? {})) cfg.push(`      <metadata key="${esc(k)}" value="${esc(v)}"/>\n`);
    cfg.push('    </part>\n');
  });
  cfg.push('  </object>\n</config>\n');

  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="text/xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model.join('')),
    'Metadata/model_settings.config': strToU8(cfg.join('')),
  }, { level: 6 });
}

/** Legt ein Netz mittig auf das Bett (Z=0). Gibt den Versatz zurück, damit Modifier mitverschoben werden können. */
export function placeOnBed(m: IndexedMesh, bed: [number, number, number]): { mesh: IndexedMesh; offset: [number, number, number] } {
  const p = m.positions;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { if (p[i + k] < mn[k]) mn[k] = p[i + k]; if (p[i + k] > mx[k]) mx[k] = p[i + k]; }
  const off: [number, number, number] = [bed[0] / 2 - (mn[0] + mx[0]) / 2, bed[1] / 2 - (mn[1] + mx[1]) / 2, -mn[2]];
  return { mesh: translate(m, off), offset: off };
}

export function translate(m: IndexedMesh, off: [number, number, number]): IndexedMesh {
  const p = m.positions.slice();
  for (let i = 0; i < p.length; i += 3) { p[i] += off[0]; p[i + 1] += off[1]; p[i + 2] += off[2]; }
  return { positions: p, indices: m.indices };
}

export function download(bytes: Uint8Array, filename: string, type = 'model/3mf') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
