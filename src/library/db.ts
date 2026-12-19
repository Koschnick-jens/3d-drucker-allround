/**
 * Eigene Datenbank der Modell-Bibliothek – liegt in IndexedDB im Browser.
 * Nichts wird hochgeladen. Sicherung über Export/Import als JSON.
 */

export type Kind = 'model' | 'project' | 'gcode' | 'resin' | 'cad' | 'other';

export interface FileMeta {
  title?: string;
  designer?: string;
  slicer?: string;
  printer?: string; // erkannter Druckername (z. B. "Bambu Lab P1S")
  printerId?: string; // id aus printers.ts, wenn zuordenbar
  nozzle?: number;
  layerHeight?: number;
  materials?: string[]; // z. B. ["PLA", "PETG"]
  filamentG?: number;
  printTimeS?: number;
  plates?: number;
  objects?: number;
  triangles?: number;
  size?: [number, number, number]; // mm
}

export interface LibFile {
  id: string; // folderId + '/' + path
  folderId: string;
  path: string; // relativ zum Ordner, inkl. Unterordnern
  name: string;
  ext: string;
  kind: Kind;
  bytes: number;
  mtime: number;
  hash?: string; // SHA-256 hex
  meta: FileMeta;
  thumb?: Blob;
  tags: string[];
  note: string;
  rating: number; // 0–5
  added: number;
  seen: number; // letzter Scan, in dem die Datei gefunden wurde
  missing?: boolean;
}

export interface LibFolder {
  id: string;
  name: string;
  handle?: FileSystemDirectoryHandle; // nur Chrome/Edge – erlaubt erneutes Scannen und Öffnen
  added: number;
  lastScan?: number;
}

const DB_NAME = 'koschiprint-library';
const VERSION = 1;
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('files')) {
        const s = db.createObjectStore('files', { keyPath: 'id' });
        s.createIndex('folderId', 'folderId');
        s.createIndex('hash', 'hash');
      }
      if (!db.objectStoreNames.contains('folders')) db.createObjectStore('folders', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

async function store(name: 'files' | 'folders', mode: IDBTransactionMode = 'readonly') {
  return (await open()).transaction(name, mode).objectStore(name);
}

export const db = {
  async allFiles(): Promise<LibFile[]> { return req((await store('files')).getAll()); },
  async getFile(id: string): Promise<LibFile | undefined> { return req((await store('files')).get(id)); },
  async putFile(f: LibFile) { await req((await store('files', 'readwrite')).put(f)); },
  async putFiles(list: LibFile[]) {
    if (!list.length) return;
    const tx = (await open()).transaction('files', 'readwrite');
    const s = tx.objectStore('files');
    for (const f of list) s.put(f);
    await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  },
  async deleteFile(id: string) { await req((await store('files', 'readwrite')).delete(id)); },
  async allFolders(): Promise<LibFolder[]> { return req((await store('folders')).getAll()); },
  async putFolder(f: LibFolder) { await req((await store('folders', 'readwrite')).put(f)); },
  async deleteFolder(id: string) {
    const files = (await this.allFiles()).filter((f) => f.folderId === id);
    const tx = (await open()).transaction(['files', 'folders'], 'readwrite');
    for (const f of files) tx.objectStore('files').delete(f.id);
    tx.objectStore('folders').delete(id);
    await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  },
  async clear() {
    const tx = (await open()).transaction(['files', 'folders'], 'readwrite');
    tx.objectStore('files').clear();
    tx.objectStore('folders').clear();
    await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  },
};

// ---------- Sicherung ----------
const blobToDataUrl = (b: Blob) => new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(b); });
const dataUrlToBlob = async (u: string) => (await fetch(u)).blob();

/** Ganze Datenbank als JSON (ohne Ordner-Zugriffsrechte, die kann der Browser nicht exportieren). */
export async function exportJson(): Promise<Blob> {
  const files = await db.allFiles();
  const folders = (await db.allFolders()).map(({ handle: _h, ...f }) => f);
  const out = await Promise.all(files.map(async ({ thumb, ...f }) => ({ ...f, thumb: thumb ? await blobToDataUrl(thumb) : undefined })));
  return new Blob([JSON.stringify({ app: 'KoschiPrint-Bibliothek', version: 1, exported: new Date().toISOString(), folders, files: out })], { type: 'application/json' });
}

export async function importJson(text: string): Promise<number> {
  const data = JSON.parse(text);
  if (data?.app !== 'KoschiPrint-Bibliothek') throw new Error('Keine KoschiPrint-Bibliothek-Sicherung.');
  for (const f of data.folders as LibFolder[]) {
    const old = (await db.allFolders()).find((x) => x.id === f.id);
    await db.putFolder({ ...f, handle: old?.handle });
  }
  const files: LibFile[] = await Promise.all((data.files as (Omit<LibFile, 'thumb'> & { thumb?: string })[]).map(async (f) => ({ ...f, thumb: f.thumb ? await dataUrlToBlob(f.thumb) : undefined })));
  await db.putFiles(files);
  return files.length;
}
