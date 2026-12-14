import { zipSync, strToU8 } from 'fflate';
import type { IndexedMesh } from '../mesh/types';

export function toBinarySTL(m: IndexedMesh): Uint8Array {
  const nt = m.indices.length / 3;
  const buf = new ArrayBuffer(84 + nt * 50);
  const dv = new DataView(buf);
  const head = 'KoschiPrint repariert';
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, nt, true);
  const p = m.positions;
  for (let t = 0; t < nt; t++) {
    const o = 84 + t * 50;
    const a = m.indices[t * 3] * 3, b = m.indices[t * 3 + 1] * 3, c = m.indices[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    dv.setFloat32(o, nx, true); dv.setFloat32(o + 4, ny, true); dv.setFloat32(o + 8, nz, true);
    [a, b, c].forEach((v, k) => { for (let j = 0; j < 3; j++) dv.setFloat32(o + 12 + k * 12 + j * 4, p[v + j], true); });
  }
  return new Uint8Array(buf);
}

/** Schlanke 3MF – öffnet sich in Bambu Studio und OrcaSlicer. 3MF erhält die Topologie, STL nicht. */
export function to3MF(m: IndexedMesh, name = 'KoschiPrint'): Uint8Array {
  return to3MFMulti([{ mesh: m, name }]);
}

/** Mehrere getrennte Objekte in einer 3MF (z. B. Modell + Bodenplatte + Stifte). */
export function to3MFMulti(objs: { mesh: IndexedMesh; name: string }[]): Uint8Array {
  const parts: string[] = [];
  parts.push(`<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="de-DE" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n<metadata name="Application">KoschiPrint</metadata>\n<resources>\n`);
  objs.forEach(({ mesh: m, name }, oi) => {
    const p = m.positions;
    parts.push(`<object id="${oi + 1}" name="${name.replace(/[<&"]/g, '')}" type="model"><mesh><vertices>\n`);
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
    parts.push(chunk, '</triangles></mesh></object>\n');
  });
  parts.push(`</resources>\n<build>${objs.map((_, i) => `<item objectid="${i + 1}"/>`).join('')}</build>\n</model>\n`);
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(parts.join('')),
  }, { level: 6 });
}
