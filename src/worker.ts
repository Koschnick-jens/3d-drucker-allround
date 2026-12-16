import { scaleAbout, bboxCenter } from './mesh/xform';
/// <reference lib="webworker" />
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { parseFile, mergeMeshes, type LoadedPart } from './io/parse';
import { weld } from './mesh/weld';
import { analyze } from './mesh/analyze';
import { repair } from './mesh/repair';
import { toBinarySTL, to3MF } from './io/export';
import type { IndexedMesh } from './mesh/types';

let wasmP: ReturnType<typeof Module> | null = null;
const getWasm = () => (wasmP ??= Module({ locateFile: () => wasmUrl }).then((w) => { w.setup(); return w; }));

const originals: { name: string; mesh: IndexedMesh; parts?: LoadedPart[]; on?: boolean[] }[] = [];
/** Teile-Info für die Oberfläche: gedruckte Teile ohne Netz (groß), Negativ-/Modifier-Teile mit Netz für die Vorschau. */
const partInfo = (o: (typeof originals)[number]) => o.parts?.map((p, i) => ({ name: p.name, type: p.type, tris: p.mesh.indices.length / 3, on: o.on![i], mesh: p.type === 'normal_part' ? null : copy(p.mesh) }));
function compose(o: (typeof originals)[number]) {
  const normal = o.parts!.filter((p, i) => p.type === 'normal_part' && o.on![i]);
  if (!normal.length) throw new Error('Mindestens ein gedrucktes Teil muss aktiv bleiben.');
  return weld(mergeMeshes(normal.map((p) => p.mesh)));
}
/** Zieht aktive Negativteile ab (wie Bambu Studio beim Slicen). Braucht ein geschlossenes Netz. */
function subtractNegatives(o: (typeof originals)[number], mesh: IndexedMesh, wasm: Awaited<ReturnType<typeof getWasm>>, log: { steps: string[] }, scale: number[] = [], back: (number | null)[] = []): IndexedMesh {
  const negs = (o.parts ?? []).map((p, i) => ({ ...p, f: scale[i] ?? 1, back: back[i] ?? null, sh: [0, 0, 0], i })).filter((p) => p.type === 'negative_part' && o.on![p.i]).map((p) => ({ ...p, mesh: scaleAbout(p.mesh, p.f, p.sh) }));
  if (!negs.length) return mesh;
  const toM = (m: IndexedMesh) => { const x = new wasm.Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices }); x.merge(); return new wasm.Manifold(x); };
  const base = toM(mesh);
  if (base.status() !== 'NoError') { log.steps.push('Negativteile nicht abgezogen: Modell ist nach der Reparatur noch nicht geschlossen.'); return mesh; }
    // „Rückseite stehen lassen“: Negativteil hinter Mitte + back (in +Y = hinten) abschneiden
  const cut = negs.map((n) => { const m = toM(n.mesh); if (n.back == null) return m; const { c } = bboxCenter(n.mesh); return m.trimByPlane([0, -1, 0], -(c[1] + n.back)); });
  const r = base.subtract(wasm.Manifold.union(cut));
  const out = r.getMesh();
  const pos = new Float32Array(out.numVert * 3);
  for (let i = 0; i < out.numVert; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = out.vertProperties[i * out.numProp + k];
  log.steps.push(`${negs.length} Negativteil${negs.length > 1 ? 'e' : ''} abgezogen (${negs.map((n) => n.name + (Math.abs(n.f - 1) > 1e-6 ? ` ${Math.round(n.f * 100)} %` : '') + (n.back != null ? `, Rückseite ab ${n.back} mm stehen gelassen` : '')).join(', ')})`);
  return { positions: pos, indices: new Uint32Array(out.triVerts) };
}
const repaired = new Map<number, IndexedMesh>();

const progress = (msg: string) => postMessage({ type: 'progress', msg });
const copy = (m: IndexedMesh): IndexedMesh => ({ positions: m.positions.slice(), indices: m.indices.slice() });

onmessage = async (ev: MessageEvent) => {
  const d = ev.data;
  try {
    if (d.type === 'load') {
      progress('Datei lesen …');
      originals.length = 0; repaired.clear();
      const objs = parseFile(d.name, d.buffer);
      const out = [];
      for (const o of objs) {
        progress(`Prüfe „${o.name}“ …`);
        const welded = weld(o.mesh);
        const rec = { name: o.name, mesh: welded, parts: o.parts, on: o.parts?.map(() => true) };
        originals.push(rec);
        const report = analyze(welded);
        const view = copy(welded);
        out.push({ name: o.name, mesh: view, report, parts: partInfo(rec), plate: o.plate ?? 1, plateName: o.plateName, whole: false });
      }
      // Bauplatten mit mehreren Objekten: zusätzlich „ganze Platte“ – alle Objekte zusammen, Teile einzeln abschaltbar
      const plateNos = [...new Set(objs.map((o) => o.plate ?? 1))];
      for (const pn of plateNos) {
        const members = objs.map((o, i) => ({ o, i })).filter((x) => (x.o.plate ?? 1) === pn);
        if (members.length < 2) continue;
        progress(`Platte ${pn}: alle Teile zusammen …`);
        const parts: LoadedPart[] = members.flatMap(({ o }) => o.parts ?? [{ name: o.name, type: 'normal_part', mesh: o.mesh }]);
        const rec = { name: `Platte ${pn}`, mesh: weld(mergeMeshes(parts.filter((x) => x.type === 'normal_part').map((x) => x.mesh))), parts, on: parts.map(() => true) };
        originals.push(rec);
        out.push({ name: `Platte ${pn} – ganze Platte (${members.length} Objekte)`, mesh: copy(rec.mesh), report: analyze(rec.mesh), parts: partInfo(rec), plate: pn, plateName: members[0].o.plateName, whole: true, members: members.map((x) => x.i) });
      }
      postMessage({ type: 'loaded', objects: out });
      getWasm(); // schon mal vorladen
    } else if (d.type === 'add') {
      // Modell aus einem anderen Modul (z. B. Topologie-Ergebnis) zum Prüfen und Reparieren aufnehmen
      const mesh = weld(d.mesh as IndexedMesh);
      originals.push({ name: d.name, mesh });
      postMessage({ type: 'added', index: originals.length - 1, name: d.name, mesh: copy(mesh), report: analyze(mesh) });
    } else if (d.type === 'repair') {
      const wasm = await getWasm();
      const o = originals[d.index];
      const r = repair(o.mesh, wasm, progress);
      const log = r.log;
      if (o.parts?.some((p, i) => p.type === 'negative_part' && o.on![i])) progress('Negativteile abziehen …');
      const mesh = subtractNegatives(o, r.mesh, wasm, log, d.scale, d.back);
      repaired.set(d.index, mesh);
      progress('Ergebnis prüfen …');
      const report = analyze(mesh);
      postMessage({ type: 'repaired', index: d.index, mesh: copy(mesh), report, log });
    } else if (d.type === 'parts') {
      const o = originals[d.index];
      if (!o.parts) return;
      o.on = d.on;
      progress('Teile neu zusammenstellen …');
      o.mesh = compose(o);
      repaired.delete(d.index);
      const report = analyze(o.mesh);
      postMessage({ type: 'reloaded', index: d.index, mesh: copy(o.mesh), report, parts: partInfo(o) });
    } else if (d.type === 'export') {
      const m = repaired.get(d.index) ?? originals[d.index].mesh;
      progress('Datei erzeugen …');
      const bytes = d.format === 'stl' ? toBinarySTL(m) : to3MF(m, originals[d.index].name);
      postMessage({ type: 'exported', format: d.format, bytes }, [bytes.buffer]);
    }
  } catch (e) {
    postMessage({ type: 'error', msg: e instanceof Error ? e.message : String(e) });
  }
};
