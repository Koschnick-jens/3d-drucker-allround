import { db, type LibFile, type LibFolder } from './db';
import { EXT_KIND, SCAN_EXT, extOf, read3mf, readGcode, sha256, matchPrinter } from './meta';
import { renderThumb, bboxSize } from './thumb';
import { parseFile } from '../io/parse';
import { PRINTERS } from '../printers';

/* eslint-disable @typescript-eslint/no-explicit-any */
type DirHandle = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle>; queryPermission?(o: object): Promise<PermissionState>; requestPermission?(o: object): Promise<PermissionState> };

export const canPickFolders = () => typeof (window as any).showDirectoryPicker === 'function';

export async function pickFolder(write = false): Promise<DirHandle> {
  return (window as any).showDirectoryPicker({ id: write ? 'kp-lib-target' : 'kp-lib', mode: write ? 'readwrite' : 'read' });
}

export async function ensurePermission(h: DirHandle, write = false): Promise<boolean> {
  const o = { mode: write ? 'readwrite' : 'read' };
  if (!h.queryPermission) return true;
  if ((await h.queryPermission(o)) === 'granted') return true;
  return (await h.requestPermission?.(o)) === 'granted';
}

interface Entry { path: string; size: number; mtime: number; file: () => Promise<File> }

const SKIP_DIR = /^(\.|node_modules$|__MACOSX$|\$RECYCLE)/;
const MAX_HASH = 600 * 1024 * 1024; // größere Dateien werden nur nach Name/Größe erfasst
const MAX_GEO = 80 * 1024 * 1024; // bis zu dieser Größe Vorschau aus der Geometrie rendern

async function* walk(dir: DirHandle, prefix = ''): AsyncGenerator<Entry> {
  for await (const h of dir.values()) {
    if (h.kind === 'directory') {
      if (!SKIP_DIR.test(h.name)) yield* walk(h as DirHandle, prefix + h.name + '/');
    } else if (SCAN_EXT.has(extOf(h.name)) && !h.name.startsWith('._')) {
      const fh = h as FileSystemFileHandle;
      const f = await fh.getFile();
      yield { path: prefix + h.name, size: f.size, mtime: f.lastModified, file: async () => f };
    }
  }
}

/** Dateien, die über das Ordner-Auswahlfeld (Safari/Firefox) kamen – nur für diese Sitzung öffnbar. */
export const sessionFiles = new Map<string, File>();

export interface ScanProgress { done: number; total: number; current: string; added: number; updated: number }

export async function scanFolder(folder: LibFolder, src: DirHandle | File[], onProgress: (p: ScanProgress) => void, force = false): Promise<ScanProgress> {
  const entries: Entry[] = [];
  if (Array.isArray(src)) {
    for (const f of src) {
      const rel = ((f as any).webkitRelativePath as string || f.name).split('/').slice(1).join('/') || f.name;
      if (!SCAN_EXT.has(extOf(f.name)) || rel.split('/').some((p) => SKIP_DIR.test(p)) || f.name.startsWith('._')) continue;
      entries.push({ path: rel, size: f.size, mtime: f.lastModified, file: async () => f });
    }
  } else {
    onProgress({ done: 0, total: 0, current: 'Ordner durchsuchen …', added: 0, updated: 0 });
    for await (const e of walk(src)) { entries.push(e); if (entries.length % 200 === 0) onProgress({ done: 0, total: entries.length, current: 'Ordner durchsuchen …', added: 0, updated: 0 }); }
  }
  const existing = new Map((await db.allFiles()).filter((f) => f.folderId === folder.id).map((f) => [f.id, f]));
  const now = Date.now();
  const p: ScanProgress = { done: 0, total: entries.length, current: '', added: 0, updated: 0 };
  let batch: LibFile[] = [];
  for (const e of entries) {
    const id = folder.id + '/' + e.path;
    p.current = e.path;
    onProgress(p);
    const old = existing.get(id);
    existing.delete(id);
    if (Array.isArray(src)) sessionFiles.set(id, await e.file());
    if (old && !force && old.bytes === e.size && old.mtime === e.mtime) {
      if (old.missing || old.seen !== now) batch.push({ ...old, seen: now, missing: false });
    } else {
      batch.push(await analyze(folder.id, e, old, now));
      if (old) p.updated++; else p.added++;
    }
    p.done++;
    if (batch.length >= 15) { await db.putFiles(batch); batch = []; await new Promise((r) => setTimeout(r, 0)); }
  }
  // Nicht mehr gefundene Dateien bleiben mit Notizen/Tags erhalten, werden aber als fehlend markiert
  for (const f of existing.values()) if (!f.missing) batch.push({ ...f, missing: true });
  await db.putFiles(batch);
  await db.putFolder({ ...folder, lastScan: now });
  onProgress(p);
  return p;
}

async function analyze(folderId: string, e: Entry, old: LibFile | undefined, now: number): Promise<LibFile> {
  const name = e.path.split('/').pop()!;
  const ext = extOf(name);
  const kind = EXT_KIND[ext] ?? 'other';
  const rec: LibFile = {
    id: folderId + '/' + e.path, folderId, path: e.path, name, ext, kind, bytes: e.size, mtime: e.mtime,
    meta: {}, tags: old?.tags ?? [], note: old?.note ?? '', rating: old?.rating ?? 0, added: old?.added ?? now, seen: now,
  };
  if (e.size > MAX_HASH) { rec.meta.printerId = matchPrinter(e.path, ext); return rec; }
  try {
    const file = await e.file();
    const buf = await file.arrayBuffer();
    rec.hash = await sha256(buf);
    const bytes = new Uint8Array(buf);
    if (ext === '3mf') { const x = read3mf(bytes); rec.meta = x.meta; rec.thumb = x.thumb; }
    else if (kind === 'gcode' && ext !== 'bgcode') { const x = readGcode(bytes); rec.meta = x.meta; rec.thumb = x.thumb; }
    if (['stl', 'obj', '3mf', 'glb'].includes(ext) && e.size <= MAX_GEO) {
      try {
        const objs = parseFile(name, buf);
        const meshes = objs.map((o) => o.mesh);
        rec.meta.triangles = meshes.reduce((a, m) => a + m.indices.length / 3, 0);
        rec.meta.size = bboxSize(meshes);
        rec.meta.objects ??= objs.length;
        if (!rec.thumb) rec.thumb = await renderThumb(meshes);
      } catch { /* Geometrie nicht lesbar – Datei trotzdem aufnehmen */ }
    }
  } catch { /* Lesefehler */ }
  // Drucker aus Pfad erraten, wenn die Datei selbst nichts sagt (z. B. Ordner "K1 Max/…")
  rec.meta.printerId ??= matchPrinter(e.path, ext);
  if (rec.meta.printerId && !rec.meta.printer) rec.meta.printer = PRINTERS.find((p) => p.id === rec.meta.printerId)?.name;
  return rec;
}

/** Datei aus der Bibliothek wieder öffnen (braucht Ordnerzugriff oder Datei aus dieser Sitzung). */
export async function getFile(rec: LibFile, folders: LibFolder[]): Promise<File | null> {
  const s = sessionFiles.get(rec.id);
  if (s) return s;
  const f = folders.find((x) => x.id === rec.folderId);
  if (!f?.handle) return null;
  const h = f.handle as DirHandle;
  if (!(await ensurePermission(h))) return null;
  let dir: FileSystemDirectoryHandle = h;
  const parts = rec.path.split('/');
  try {
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
    return await (await dir.getFileHandle(parts[parts.length - 1])).getFile();
  } catch { return null; }
}

export type Scheme = 'printer' | 'printer-material' | 'kind' | 'material';

/** Zielpfad für die sortierte Kopie */
export function targetPath(rec: LibFile, scheme: Scheme): string[] {
  const printer = rec.meta.printer ? PRINTERS.find((p) => p.id === rec.meta.printerId)?.name ?? rec.meta.printer : 'Ohne Drucker';
  const material = rec.meta.materials?.[0] ?? (rec.kind === 'resin' ? 'Resin' : 'Ohne Material');
  const kind = { model: 'Modelle', project: '3MF-Projekte', gcode: 'G-Code', resin: 'Resin', cad: 'CAD', other: 'Sonstiges' }[rec.kind];
  const clean = (s: string) => s.replace(/[\\/:*?"<>|]/g, '-').trim() || '_';
  const dirs = scheme === 'printer' ? [printer] : scheme === 'printer-material' ? [printer, material] : scheme === 'kind' ? [kind] : [material];
  return [...dirs.map(clean), rec.name];
}

/** Sortierte KOPIE in einen Zielordner schreiben – Originale bleiben unangetastet. */
export async function copySorted(files: LibFile[], folders: LibFolder[], scheme: Scheme, onProgress: (done: number, total: number, name: string) => void): Promise<{ copied: number; skipped: number; failed: string[] }> {
  const target = await pickFolder(true);
  if (!(await ensurePermission(target, true))) throw new Error('Kein Schreibzugriff auf den Zielordner.');
  let copied = 0, skipped = 0, i = 0;
  const failed: string[] = [];
  for (const rec of files) {
    onProgress(i++, files.length, rec.name);
    const src = await getFile(rec, folders);
    if (!src) { failed.push(rec.path); continue; }
    const parts = targetPath(rec, scheme);
    let dir: FileSystemDirectoryHandle = target;
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
    let name = parts[parts.length - 1];
    try {
      const ex = await (await dir.getFileHandle(name)).getFile();
      if (ex.size === src.size) { skipped++; continue; }
      name = name.replace(/(\.[^.]+)$/, `_${rec.hash?.slice(0, 6) ?? Date.now()}$1`);
    } catch { /* existiert nicht */ }
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(src);
    await w.close();
    copied++;
  }
  onProgress(files.length, files.length, '');
  return { copied, skipped, failed };
}
