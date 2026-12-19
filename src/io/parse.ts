import { unzipSync, strFromU8 } from 'fflate';
import type { IndexedMesh } from '../mesh/types';
import { parseGLB } from './glb';

/** Bauteil einer Bambu/Orca-3MF: normal_part wird gedruckt, negative_part abgezogen, modifier_part/support_* nur Einstellungen. */
export interface LoadedPart { name: string; type: string; mesh: IndexedMesh }
/** mesh = nur die gedruckten Teile (normal_part); parts listet alle Bauteile, wenn die Datei sie unterscheidet. */
export interface LoadedObject {
  name: string; mesh: IndexedMesh; parts?: LoadedPart[];
  /** Bauplatte in Bambu Studio / OrcaSlicer (1, 2, …); fehlt bei Dateien ohne Platten */
  plate?: number;
  /** eigener Name der Platte, falls in Bambu Studio vergeben */
  plateName?: string;
}

export function parseFile(name: string, data: ArrayBuffer): LoadedObject[] {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'stl') return [{ name, mesh: parseSTL(data) }];
  if (ext === 'obj') return [{ name, mesh: parseOBJ(new TextDecoder().decode(data)) }];
  if (ext === '3mf') return parse3MF(new Uint8Array(data));
  if (ext === 'glb') return parseGLB(data, name);
  throw new Error(`Dateiformat .${ext} wird nicht unterstützt (STL, OBJ, 3MF, GLB).`);
}

// ---------- STL ----------
export function parseSTL(buf: ArrayBuffer): IndexedMesh {
  const dv = new DataView(buf);
  if (buf.byteLength >= 84) {
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === buf.byteLength) {
      const pos = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) {
        const o = 84 + i * 50 + 12;
        for (let k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(o + k * 4, true);
      }
      return { positions: pos, indices: seq(n * 3) };
    }
  }
  const text = new TextDecoder().decode(buf);
  const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g;
  const out: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(+m[1], +m[2], +m[3]);
  if (!out.length) throw new Error('STL enthält keine Dreiecke.');
  return { positions: new Float32Array(out), indices: seq(out.length / 3) };
}

const seq = (n: number) => { const a = new Uint32Array(n); for (let i = 0; i < n; i++) a[i] = i; return a; };

// ---------- OBJ ----------
export function parseOBJ(text: string): IndexedMesh {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const line of text.split('\n')) {
    const t = line.trim().split(/\s+/);
    if (t[0] === 'v') pos.push(+t[1], +t[2], +t[3]);
    else if (t[0] === 'f') {
      const nv = pos.length / 3;
      const f = t.slice(1).map((s) => { const i = parseInt(s.split('/')[0], 10); return i < 0 ? nv + i : i - 1; });
      for (let i = 1; i + 1 < f.length; i++) idx.push(f[0], f[i], f[i + 1]);
    }
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

// ---------- 3MF (inkl. Bambu Studio / OrcaSlicer Projektdateien mit Komponenten) ----------
type Mat = number[]; // 12 Werte laut 3MF-Spezifikation
const IDENT: Mat = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const parseMat = (s?: string | null): Mat => (s ? s.trim().split(/\s+/).map(Number) : IDENT);
const mul = (a: Mat, b: Mat): Mat => {
  // erst a, dann b (Zeilenvektor-Konvention: p' = p * a * b)
  const r: Mat = new Array(12).fill(0);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 3; j++) {
      let s = i === 3 ? b[9 + j] : 0;
      for (let k = 0; k < 3; k++) s += a[i * 3 + k] * b[k * 3 + j];
      r[i * 3 + j] = s;
    }
  return r;
};

interface ObjDef { name: string; verts?: Float32Array; tris?: Uint32Array; comps: { id: string; path: string; m: Mat }[] }

const attr = (tag: string, name: string) => {
  const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag);
  return m ? xmlText(m[1]) : null;
};
/** XML-Zeichen in Attributen zurückwandeln (&amp; → &). Angezeigt wird immer maskiert. */
const xmlText = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e: string) => {
  const k = e.toLowerCase();
  if (k[0] === '#') { const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Record<string, string>)[k];
});

function parseModelXml(xml: string, path: string, store: Map<string, ObjDef>) {
  const objRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/g;
  let om: RegExpExecArray | null;
  while ((om = objRe.exec(xml))) {
    const head = om[1], body = om[2];
    const id = attr(head, 'id')!;
    const def: ObjDef = { name: attr(head, 'name') ?? `Objekt ${id}`, comps: [] };
    const vStart = body.indexOf('<vertices');
    if (vStart >= 0) {
      const verts: number[] = [];
      const vr = /<vertex\s+x="([^"]+)"\s+y="([^"]+)"\s+z="([^"]+)"/g;
      vr.lastIndex = vStart;
      let vm: RegExpExecArray | null;
      const vEnd = body.indexOf('</vertices>');
      while ((vm = vr.exec(body)) && vm.index < vEnd) verts.push(+vm[1], +vm[2], +vm[3]);
      const tris: number[] = [];
      const tr = /<triangle\s+v1="(\d+)"\s+v2="(\d+)"\s+v3="(\d+)"/g;
      tr.lastIndex = vEnd;
      let tm: RegExpExecArray | null;
      while ((tm = tr.exec(body))) tris.push(+tm[1], +tm[2], +tm[3]);
      def.verts = new Float32Array(verts);
      def.tris = new Uint32Array(tris);
    }
    const cr = /<component\b([^>]*)\/?>/g;
    let cm: RegExpExecArray | null;
    while ((cm = cr.exec(body))) {
      def.comps.push({ id: attr(cm[1], 'objectid')!, path: (attr(cm[1], 'p:path') ?? path).replace(/^\//, ''), m: parseMat(attr(cm[1], 'transform')) });
    }
    store.set(path + '#' + id, def);
  }
}

/** Liest Metadata/model_settings.config (Bambu Studio / OrcaSlicer): Objekt-ID → Bauteil-ID → Typ und Name. */
function partSettings(xml: string | null) {
  const map = new Map<string, Map<string, { type: string; name: string | null }>>();
  if (!xml) return map;
  const objRe = /<object\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/object>/g;
  let om: RegExpExecArray | null;
  while ((om = objRe.exec(xml))) {
    const parts = new Map<string, { type: string; name: string | null }>();
    const pr = /<part\s+([^>]*)>([\s\S]*?)<\/part>/g;
    let pm: RegExpExecArray | null;
    while ((pm = pr.exec(om[2]))) {
      const id = attr(pm[1], 'id'), type = attr(pm[1], 'subtype') ?? 'normal_part';
      const nm = /<metadata\s+key="name"\s+value="([^"]*)"/.exec(pm[2]);
      if (id) parts.set(id, { type, name: nm ? xmlText(nm[1]) : null });
    }
    map.set(om[1], parts);
  }
  return map;
}

/** Objektnamen aus Metadata/model_settings.config (die 3D-Datei selbst hat oft nur Nummern). */
function objectNames(xml: string | null) {
  const map = new Map<string, string>();
  if (!xml) return map;
  const or = /<object\s+id="([^"]+)"[^>]*>([\s\S]*?)<\/object>/g;
  let om: RegExpExecArray | null;
  while ((om = or.exec(xml))) {
    const head = om[2].split(/<part\b/)[0];
    const nm = /<metadata\s+key="name"\s+value="([^"]*)"/.exec(head);
    if (nm && nm[1].trim()) map.set(om[1], xmlText(nm[1].trim()));
  }
  return map;
}

/** Bauplatten aus Metadata/model_settings.config: Objekt-ID → Plattennummer und -name. */
function plateSettings(xml: string | null) {
  const map = new Map<string, { plate: number; name: string }>();
  if (!xml) return map;
  const pr = /<plate>([\s\S]*?)<\/plate>/g;
  let pm: RegExpExecArray | null;
  while ((pm = pr.exec(xml))) {
    const id = /<metadata\s+key="plater_id"\s+value="(\d+)"/.exec(pm[1]);
    if (!id) continue;
    const name = xmlText(/<metadata\s+key="plater_name"\s+value="([^"]*)"/.exec(pm[1])?.[1] ?? '');
    const or = /<metadata\s+key="object_id"\s+value="([^"]+)"/g;
    let om: RegExpExecArray | null;
    while ((om = or.exec(pm[1]))) if (!map.has(om[1])) map.set(om[1], { plate: +id[1], name });
  }
  return map;
}

export function parse3MF(bytes: Uint8Array): LoadedObject[] {
  const files = unzipSync(bytes, { filter: (f) => { const n = f.name.toLowerCase(); return n.endsWith('.model') || n === 'metadata/model_settings.config'; } });
  const cfgKey = Object.keys(files).find((p) => p.toLowerCase() === 'metadata/model_settings.config');
  const cfgXml = cfgKey ? strFromU8(files[cfgKey]) : null;
  const settings = partSettings(cfgXml), plates = plateSettings(cfgXml), names = objectNames(cfgXml);
  if (cfgKey) delete files[cfgKey];
  const store = new Map<string, ObjDef>();
  for (const [p, data] of Object.entries(files)) parseModelXml(strFromU8(data), p, store);
  const rootPath = Object.keys(files).find((p) => p.toLowerCase() === '3d/3dmodel.model') ?? Object.keys(files)[0];
  const rootXml = strFromU8(files[rootPath]);
  const out: LoadedObject[] = [];
  const itemRe = /<item\b([^>]*)\/?>/g;
  let im: RegExpExecArray | null;
  while ((im = itemRe.exec(rootXml))) {
    const id = attr(im[1], 'objectid')!;
    if (attr(im[1], 'printable') === '0') continue;
    const path = (attr(im[1], 'p:path') ?? rootPath).replace(/^\//, '');
    type Acc = { pos: number[]; idx: number[] };
    const visit = (key: string, m: Mat, depth: number, acc: Acc) => {
      const def = store.get(key);
      if (!def || depth > 16) return;
      if (def.verts && def.tris) {
        const base = acc.pos.length / 3;
        const v = def.verts;
        for (let i = 0; i < v.length; i += 3) {
          const x = v[i], y = v[i + 1], z = v[i + 2];
          acc.pos.push(x * m[0] + y * m[3] + z * m[6] + m[9], x * m[1] + y * m[4] + z * m[7] + m[10], x * m[2] + y * m[5] + z * m[8] + m[11]);
        }
        for (let i = 0; i < def.tris.length; i++) acc.idx.push(def.tris[i] + base);
      }
      for (const c of def.comps) visit(c.path + '#' + c.id, mul(c.m, m), depth + 1, acc);
    };
    const key = path + '#' + id, root = store.get(key);
    if (!root) continue;
    const m0 = parseMat(attr(im[1], 'transform'));
    const cfg = settings.get(id);
    const toMesh = (a: Acc): IndexedMesh => ({ positions: new Float32Array(a.pos), indices: new Uint32Array(a.idx) });
    const parts: LoadedPart[] = [];
    if (root.comps.length && !root.verts) {
      for (const c of root.comps) {
        const acc: Acc = { pos: [], idx: [] };
        visit(c.path + '#' + c.id, mul(c.m, m0), 1, acc);
        if (!acc.idx.length) continue;
        const ps = cfg?.get(c.id);
        parts.push({ name: ps?.name ?? store.get(c.path + '#' + c.id)?.name ?? `Teil ${c.id}`, type: ps?.type ?? 'normal_part', mesh: toMesh(acc) });
      }
    } else {
      const acc: Acc = { pos: [], idx: [] };
      visit(key, m0, 0, acc);
      if (acc.idx.length) parts.push({ name: root.name, type: 'normal_part', mesh: toMesh(acc) });
    }
    const normal = parts.filter((p) => p.type === 'normal_part');
    if (!normal.length) continue;
    const pl = plates.get(id);
    out.push({ name: names.get(id) ?? root.name, mesh: mergeMeshes(normal.map((p) => p.mesh)), parts: parts.length > 1 ? parts : undefined, plate: pl?.plate, plateName: pl?.name || undefined });
  }
  if (!out.length) throw new Error('In der 3MF wurden keine Netze gefunden.');
  // nach Platte sortieren (Reihenfolge innerhalb der Platte bleibt)
  if (out.some((o) => o.plate)) out.sort((a, b) => (a.plate ?? 999) - (b.plate ?? 999));
  return out;
}

export function mergeMeshes(list: IndexedMesh[]): IndexedMesh {
  if (list.length === 1) return list[0];
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.positions.length; ni += m.indices.length; }
  const pos = new Float32Array(nv), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const m of list) {
    pos.set(m.positions, ov);
    for (let i = 0; i < m.indices.length; i++) idx[oi + i] = m.indices[i] + ov / 3;
    ov += m.positions.length; oi += m.indices.length;
  }
  return { positions: pos, indices: idx };
}
