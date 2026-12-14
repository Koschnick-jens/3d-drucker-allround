import { db, exportJson, importJson, type LibFile, type LibFolder, type Kind } from './db';
import { KIND_LABEL, fmtTime, fmtBytes } from './meta';
import { canPickFolders, pickFolder, ensurePermission, scanFolder, getFile, copySorted, targetPath, sessionFiles, type Scheme } from './scan';
import { PRINTERS } from '../printers';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const PAGE = 240;

type Sort = 'name' | 'new' | 'size' | 'time' | 'weight' | 'rating' | 'path';

export function mountLibrary(root: HTMLElement, openInRepair: (f: File) => void) {
  let files: LibFile[] = [];
  let folders: LibFolder[] = [];
  let sel: string | null = null;
  let shown = PAGE;
  const f = { q: '', kind: '' as Kind | '', printer: '', material: '', tag: '', dupes: false, missing: false, sort: 'new' as Sort };
  const urls = new Map<string, string>();
  let busyMsg = '';
  let loaded = false;

  const thumbUrl = (r: LibFile) => {
    if (!r.thumb) return '';
    const k = r.id + ':' + r.mtime;
    if (!urls.has(k)) urls.set(k, URL.createObjectURL(r.thumb));
    return urls.get(k)!;
  };

  async function reload() {
    [files, folders] = await Promise.all([db.allFiles(), db.allFolders()]);
    loaded = true;
    render();
  }

  const dupeGroups = () => {
    const m = new Map<string, LibFile[]>();
    for (const r of files) if (r.hash && !r.missing) { const a = m.get(r.hash) ?? []; a.push(r); m.set(r.hash, a); }
    return new Map([...m].filter(([, a]) => a.length > 1));
  };

  function filtered(dupes: Map<string, LibFile[]>) {
    const q = f.q.trim().toLowerCase();
    const list = files.filter((r) =>
      (!q || (r.path + ' ' + r.note + ' ' + r.tags.join(' ') + ' ' + (r.meta.title ?? '') + ' ' + (r.meta.designer ?? '')).toLowerCase().includes(q)) &&
      (!f.kind || r.kind === f.kind) &&
      (!f.printer || (f.printer === '-' ? !r.meta.printerId : r.meta.printerId === f.printer)) &&
      (!f.material || r.meta.materials?.includes(f.material)) &&
      (!f.tag || r.tags.includes(f.tag)) &&
      (!f.dupes || (r.hash && dupes.has(r.hash))) &&
      (f.missing ? r.missing : !r.missing));
    const by: Record<Sort, (a: LibFile, b: LibFile) => number> = {
      name: (a, b) => a.name.localeCompare(b.name, 'de'),
      path: (a, b) => a.path.localeCompare(b.path, 'de'),
      new: (a, b) => b.mtime - a.mtime,
      size: (a, b) => b.bytes - a.bytes,
      time: (a, b) => (b.meta.printTimeS ?? 0) - (a.meta.printTimeS ?? 0),
      weight: (a, b) => (b.meta.filamentG ?? 0) - (a.meta.filamentG ?? 0),
      rating: (a, b) => b.rating - a.rating,
    };
    list.sort(f.dupes ? (a, b) => (a.hash ?? '').localeCompare(b.hash ?? '') || a.path.localeCompare(b.path) : by[f.sort]);
    return list;
  }

  const options = (vals: [string, string][], cur: string, all: string) => `<option value="">${all}</option>` + vals.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');

  function card(r: LibFile, dupes: Map<string, LibFile[]>) {
    const pr = PRINTERS.find((p) => p.id === r.meta.printerId);
    const d = r.hash && dupes.has(r.hash);
    const u = thumbUrl(r);
    return `<button class="lcard ${sel === r.id ? 'on' : ''} ${r.missing ? 'gone' : ''}" data-id="${esc(r.id)}">
      <div class="lthumb">${u ? `<img src="${u}" alt="" loading="lazy">` : `<span>${r.ext.toUpperCase()}</span>`}${d ? '<i class="ldup" title="Doppelt">2×</i>' : ''}</div>
      <div class="lname" title="${esc(r.path)}">${esc(r.meta.title || r.name)}</div>
      <div class="lsub">${esc([pr?.name.replace(/^(Bambu Lab|Creality|Elegoo|Anycubic Photon Mono) /, ''), r.meta.materials?.slice(0, 2).join('/'), fmtTime(r.meta.printTimeS), r.meta.filamentG ? fmt(r.meta.filamentG) + ' g' : ''].filter(Boolean).join(' · ') || KIND_LABEL[r.kind])}</div>
      ${r.rating ? `<div class="lstars">${'★'.repeat(r.rating)}</div>` : ''}
    </button>`;
  }

  function overview(dupes: Map<string, LibFile[]>) {
    const live = files.filter((r) => !r.missing);
    const wasted = [...dupes.values()].reduce((a, g) => a + g.slice(1).reduce((s, r) => s + r.bytes, 0), 0);
    const byPrinter = PRINTERS.map((p) => [p.name, live.filter((r) => r.meta.printerId === p.id).length] as const);
    return `<h3>📚 Modell-Bibliothek</h3>
      <p class="muted">Eigene Datenbank im Browser (IndexedDB). Deine Dateien werden nur gelesen, nichts wird hochgeladen oder verändert.</p>
      <table class="stats">
        <tr><td>Dateien</td><td>${fmt(live.length)}</td></tr>
        <tr><td>Gesamtgröße</td><td>${fmtBytes(live.reduce((a, r) => a + r.bytes, 0))}</td></tr>
        <tr><td>Doppelte Gruppen</td><td>${dupes.size}${wasted ? ` (${fmtBytes(wasted)} doppelt)` : ''}</td></tr>
        ${byPrinter.map(([n, c]) => `<tr><td>${n}</td><td>${c}</td></tr>`).join('')}
        ${files.length - live.length ? `<tr><td>Nicht mehr gefunden</td><td>${files.length - live.length}</td></tr>` : ''}
      </table>
      <h4>Ordner</h4>
      ${folders.length ? folders.map((x) => `<div class="lfolder"><b>📁 ${esc(x.name)}</b><span class="muted">${files.filter((r) => r.folderId === x.id && !r.missing).length} Dateien${x.lastScan ? ' · ' + new Date(x.lastScan).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : ''}${x.handle ? '' : ' · nur Lesen in dieser Sitzung'}</span>
        <span class="lfa"><button class="btn sm" data-rescan="${esc(x.id)}">Neu scannen</button><button class="btn sm" data-rmfolder="${esc(x.id)}">Entfernen</button></span></div>`).join('') : '<p class="muted">Noch kein Ordner. Oben „Ordner hinzufügen“ wählen, z. B. deinen Ordner mit STL- und 3MF-Dateien.</p>'}
      ${canPickFolders() ? '' : '<p class="muted">Dein Browser kann Ordner nur einmalig lesen (Safari/Firefox). Mit Chrome oder Edge merkt sich KoschiPrint die Ordner und kann sie jederzeit neu scannen und Dateien öffnen.</p>'}
      <h4>Sortierte Kopie</h4>
      <p class="muted">Kopiert die gerade gefilterten Dateien geordnet in einen Zielordner. Die Originale bleiben, wo sie sind.</p>
      <label class="inline"><b>Ordnen nach</b><select id="l-scheme"><option value="printer-material">Drucker / Material</option><option value="printer">Drucker</option><option value="material">Material</option><option value="kind">Dateityp</option></select></label>
      <button class="btn" id="l-copy" ${canPickFolders() ? '' : 'disabled title="Nur in Chrome/Edge"'}>Sortierte Kopie anlegen …</button>
      <h4>Sicherung</h4>
      <div class="lrow"><button class="btn" id="l-export">Datenbank exportieren</button><label class="btn">Importieren<input type="file" id="l-import" accept=".json" hidden></label></div>
      <p class="muted">Tags, Notizen und Bewertungen stecken nur in dieser Datenbank – ab und zu exportieren.</p>
      <button class="btn danger" id="l-clear">Datenbank leeren</button>`;
  }

  function detail(r: LibFile, dupes: Map<string, LibFile[]>) {
    const m = r.meta;
    const pr = PRINTERS.find((p) => p.id === m.printerId);
    const folder = folders.find((x) => x.id === r.folderId);
    const same = r.hash ? (dupes.get(r.hash) ?? []).filter((x) => x.id !== r.id) : [];
    const rows: [string, string | undefined][] = [
      ['Typ', KIND_LABEL[r.kind] + ` (.${r.ext})`],
      ['Ordner', folder?.name + ' / ' + r.path.split('/').slice(0, -1).join('/')],
      ['Größe', fmtBytes(r.bytes)],
      ['Geändert', new Date(r.mtime).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })],
      ['Titel', m.title], ['Designer', m.designer],
      ['Drucker', pr?.name ?? m.printer], ['Slicer', m.slicer],
      ['Material', m.materials?.join(', ')],
      ['Düse', m.nozzle ? fmt(m.nozzle, 1) + ' mm' : undefined],
      ['Schichthöhe', m.layerHeight ? fmt(m.layerHeight, 2) + ' mm' : undefined],
      ['Druckzeit', fmtTime(m.printTimeS) || undefined],
      ['Filament', m.filamentG ? fmt(m.filamentG, 1) + ' g' : undefined],
      ['Platten', m.plates ? String(m.plates) : undefined],
      ['Objekte', m.objects ? String(m.objects) : undefined],
      ['Maße', m.size ? m.size.map((v) => fmt(v, 1)).join(' × ') + ' mm' : undefined],
      ['Dreiecke', m.triangles ? fmt(m.triangles) : undefined],
      ['SHA-256', r.hash ? `<code title="${r.hash}">${r.hash.slice(0, 16)}…</code>` : undefined],
    ];
    const u = thumbUrl(r);
    const canOpen = ['stl', 'obj', '3mf', 'glb'].includes(r.ext);
    return `${u ? `<img class="lbig" src="${u}" alt="">` : ''}
      <h3 style="word-break:break-word">${esc(m.title || r.name)}</h3>
      ${r.missing ? '<div class="issue warn">Beim letzten Scan nicht mehr gefunden (verschoben oder gelöscht).</div>' : ''}
      ${same.length ? `<div class="issue warn">Doppelt vorhanden (gleicher Inhalt):<br>${same.map((x) => `<a href="#" data-goto="${esc(x.id)}">${esc(x.path)}</a>`).join('<br>')}</div>` : ''}
      <div class="lrow">${canOpen ? '<button class="btn primary" id="l-open">In „Prüfen & Reparieren“ öffnen</button>' : ''}<button class="btn" id="l-dl">Datei speichern</button></div>
      <div class="lstarsel">${[1, 2, 3, 4, 5].map((n) => `<button data-star="${n}" class="${n <= r.rating ? 'on' : ''}">★</button>`).join('')}</div>
      <label class="lfield">Tags (mit Komma trennen)<input id="l-tags" class="txt" value="${esc(r.tags.join(', '))}" placeholder="z. B. Geschenk, Ersatzteil, gedruckt"></label>
      <label class="lfield">Notiz<textarea id="l-note" class="txt" rows="3" placeholder="Druckerfahrung, Einstellungen …">${esc(r.note)}</textarea></label>
      <table class="stats">${rows.filter(([, v]) => v).map(([k, v]) => `<tr><td>${k}</td><td>${k === 'SHA-256' ? v : esc(v!)}</td></tr>`).join('')}</table>
      <p class="muted">Sortierte Kopie würde landen in: ${esc(targetPath(r, (document.getElementById('l-scheme') as HTMLSelectElement | null)?.value as Scheme || 'printer-material').join(' / '))}</p>
      <div class="lrow"><button class="btn" id="l-back">← Übersicht</button><button class="btn danger" id="l-del">Aus Bibliothek entfernen</button></div>`;
  }

  function render() {
    const dupes = dupeGroups();
    const list = filtered(dupes);
    const mats = [...new Set(files.flatMap((r) => r.meta.materials ?? []))].sort();
    const tags = [...new Set(files.flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b, 'de'));
    const cur = sel ? files.find((r) => r.id === sel) : undefined;
    const kinds = Object.entries(KIND_LABEL).filter(([k]) => files.some((r) => r.kind === k)) as [string, string][];
    root.innerHTML = `
      <div class="toolbar">
        <button class="btn primary" id="l-add">📁 Ordner hinzufügen</button>
        ${canPickFolders() ? '' : '<input type="file" id="l-dir" webkitdirectory multiple hidden>'}
        <button class="btn" id="l-rescan" ${folders.some((x) => x.handle) ? '' : 'disabled'}>Alle neu scannen</button>
        <input id="l-q" class="txt lsearch" placeholder="Suchen: Name, Pfad, Tag, Notiz …" value="${esc(f.q)}">
        <select id="l-kind">${options(kinds, f.kind, 'Alle Typen')}</select>
        <select id="l-printer">${options([...PRINTERS.map((p) => [p.id, p.name] as [string, string]), ['-', 'Ohne Drucker']], f.printer, 'Alle Drucker')}</select>
        <select id="l-mat">${options(mats.map((m) => [m, m]), f.material, 'Alle Materialien')}</select>
        ${tags.length ? `<select id="l-tag">${options(tags.map((t) => [t, t]), f.tag, 'Alle Tags')}</select>` : ''}
        <select id="l-sort">${(['new', 'name', 'path', 'size', 'time', 'weight', 'rating'] as Sort[]).map((s) => `<option value="${s}" ${f.sort === s ? 'selected' : ''}>${{ new: 'Neueste zuerst', name: 'Name', path: 'Ordner/Pfad', size: 'Größte zuerst', time: 'Längste Druckzeit', weight: 'Meistes Filament', rating: 'Beste Bewertung' }[s]}</option>`).join('')}</select>
        <label><input type="checkbox" id="l-dupes" ${f.dupes ? 'checked' : ''}> nur Doppelte</label>
        ${files.some((r) => r.missing) ? `<label><input type="checkbox" id="l-missing" ${f.missing ? 'checked' : ''}> fehlende</label>` : ''}
      </div>
      <div class="work">
        <div class="lgrid-wrap">
          ${busyMsg ? `<div class="issue ok lbusy"><div class="spinner"></div> ${esc(busyMsg)}</div>` : ''}
          ${!loaded ? '' : files.length ? `<p class="muted lcount">${fmt(list.length)} von ${fmt(files.filter((r) => !r.missing).length)} Dateien</p>
            <div class="lgrid">${list.slice(0, shown).map((r) => card(r, dupes)).join('')}</div>
            ${list.length > shown ? `<button class="btn" id="l-more" style="margin:12px 0">Weitere ${fmt(Math.min(PAGE, list.length - shown))} anzeigen</button>` : ''}`
            : `<div class="soon"><div class="big">📚</div><h2>Modell-Bibliothek</h2><p>Wähle einen Ordner mit deinen 3D-Dateien. KoschiPrint liest STL, OBJ, 3MF, G-Code, Resin-Dateien (CTB, GOO, PM7 …) und CAD-Dateien ein und merkt sich:</p>
              <ul><li>Vorschaubild (aus Bambu-/Orca-3MF und G-Code oder selbst gerendert)</li><li>Drucker, Material, Druckzeit und Filamentgewicht aus geslicten Dateien</li><li>Maße und Dreiecke der Modelle</li><li>doppelte Dateien per SHA-256 – auch wenn sie anders heißen</li><li>deine Tags, Notizen und Sterne</li></ul>
              <p class="muted">Alles bleibt in deinem Browser. Beim nächsten Scan werden nur neue oder geänderte Dateien gelesen.</p></div>`}
        </div>
        <div class="panel" id="l-panel">${cur ? detail(cur, dupes) : overview(dupes)}</div>
      </div>`;
    wire(list);
  }

  const $ = <T extends HTMLElement>(id: string) => root.querySelector('#' + id) as T | null;

  async function runScan(folder: LibFolder, src: Parameters<typeof scanFolder>[1]) {
    busyMsg = 'Scan startet …'; render();
    let last = 0;
    try {
      const r = await scanFolder(folder, src, (p) => {
        if (Date.now() - last < 250) return;
        last = Date.now();
        busyMsg = p.total ? `${folder.name}: ${p.done}/${p.total} – ${p.current}` : p.current;
        const el = root.querySelector('.lbusy');
        if (el) el.lastChild!.textContent = ' ' + busyMsg; else render();
      });
      busyMsg = '';
      await reload();
      root.querySelector('.lgrid-wrap')?.insertAdjacentHTML('afterbegin', `<div class="issue ok">${esc(folder.name)}: ${r.total} Dateien geprüft, ${r.added} neu, ${r.updated} aktualisiert.</div>`);
    } catch (e) {
      busyMsg = '';
      render();
      root.querySelector('.lgrid-wrap')?.insertAdjacentHTML('afterbegin', `<div class="issue error">Scan abgebrochen: ${esc(String((e as Error).message ?? e))}</div>`);
    }
  }

  async function addFolder() {
    if (canPickFolders()) {
      let h;
      try { h = await pickFolder(); } catch { return; } // abgebrochen
      const same = await Promise.all(folders.map(async (x) => x.handle && (await x.handle.isSameEntry(h)) ? x : null));
      const folder = same.find(Boolean) ?? { id: crypto.randomUUID(), name: h.name, handle: h, added: Date.now() };
      await db.putFolder(folder);
      folders = await db.allFolders();
      await runScan(folder, h);
    } else $<HTMLInputElement>('l-dir')?.click();
  }

  function wire(list: LibFile[]) {
    $('l-add')!.onclick = addFolder;
    const dir = $<HTMLInputElement>('l-dir');
    if (dir) dir.onchange = async () => {
      const fl = [...(dir.files ?? [])];
      if (!fl.length) return;
      const name = ((fl[0] as File & { webkitRelativePath: string }).webkitRelativePath || 'Ordner').split('/')[0];
      const folder = folders.find((x) => x.name === name && !x.handle) ?? { id: crypto.randomUUID(), name, added: Date.now() };
      await db.putFolder(folder);
      folders = await db.allFolders();
      await runScan(folder, fl);
    };
    $('l-rescan')!.onclick = async () => {
      for (const x of folders) if (x.handle && (await ensurePermission(x.handle))) await runScan(x, x.handle as Parameters<typeof scanFolder>[1]);
    };
    const q = $<HTMLInputElement>('l-q')!;
    let t: ReturnType<typeof setTimeout>;
    q.oninput = () => { clearTimeout(t); t = setTimeout(() => { f.q = q.value; shown = PAGE; render(); const n = $<HTMLInputElement>('l-q')!; n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); };
    const bindSel = (id: string, k: 'kind' | 'printer' | 'material' | 'tag' | 'sort') => { const s = $<HTMLSelectElement>(id); if (s) s.onchange = () => { (f as Record<string, unknown>)[k] = s.value; shown = PAGE; render(); }; };
    bindSel('l-kind', 'kind'); bindSel('l-printer', 'printer'); bindSel('l-mat', 'material'); bindSel('l-tag', 'tag'); bindSel('l-sort', 'sort');
    const d = $<HTMLInputElement>('l-dupes')!; d.onchange = () => { f.dupes = d.checked; shown = PAGE; render(); };
    const mi = $<HTMLInputElement>('l-missing'); if (mi) mi.onchange = () => { f.missing = mi.checked; render(); };
    const more = $('l-more'); if (more) more.onclick = () => { shown += PAGE; render(); };
    root.querySelectorAll<HTMLElement>('.lcard').forEach((c) => (c.onclick = () => { sel = c.dataset.id!; render(); }));
    root.querySelectorAll<HTMLElement>('[data-goto]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); sel = a.dataset.goto!; render(); }));

    // Übersicht
    root.querySelectorAll<HTMLElement>('[data-rescan]').forEach((b) => (b.onclick = async () => {
      const x = folders.find((y) => y.id === b.dataset.rescan)!;
      if (x.handle) { if (await ensurePermission(x.handle)) await runScan(x, x.handle as Parameters<typeof scanFolder>[1]); }
      else $<HTMLInputElement>('l-dir')?.click();
    }));
    root.querySelectorAll<HTMLElement>('[data-rmfolder]').forEach((b) => (b.onclick = async () => {
      const x = folders.find((y) => y.id === b.dataset.rmfolder)!;
      if (!confirm(`„${x.name}“ mit allen Einträgen, Tags und Notizen aus der Bibliothek entfernen? Die Dateien selbst bleiben.`)) return;
      await db.deleteFolder(x.id); await reload();
    }));
    const ex = $('l-export'); if (ex) ex.onclick = async () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await exportJson());
      a.download = `koschiprint-bibliothek-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    const im = $<HTMLInputElement>('l-import'); if (im) im.onchange = async () => {
      const file = im.files?.[0]; if (!file) return;
      try { const n = await importJson(await file.text()); await reload(); alert(`${n} Einträge importiert.`); } catch (e) { alert(String((e as Error).message)); }
    };
    const cl = $('l-clear'); if (cl) cl.onclick = async () => { if (confirm('Ganze Bibliothek mit allen Tags und Notizen löschen? Die Dateien selbst bleiben.')) { await db.clear(); sessionFiles.clear(); sel = null; await reload(); } };
    const cp = $('l-copy'); if (cp) cp.onclick = async () => {
      const scheme = $<HTMLSelectElement>('l-scheme')!.value as Scheme;
      const todo = list.filter((r) => !r.missing);
      if (!confirm(`${todo.length} gefilterte Dateien sortiert (${$<HTMLSelectElement>('l-scheme')!.selectedOptions[0].text}) in einen Zielordner kopieren?`)) return;
      try {
        const r = await copySorted(todo, folders, scheme, (dn, tot, n) => { busyMsg = `Kopieren ${dn}/${tot} ${n}`; const el = root.querySelector('.lbusy'); if (el) el.lastChild!.textContent = ' ' + busyMsg; else render(); });
        busyMsg = ''; render();
        root.querySelector('.lgrid-wrap')?.insertAdjacentHTML('afterbegin', `<div class="issue ok">${r.copied} kopiert, ${r.skipped} schon vorhanden${r.failed.length ? `, ${r.failed.length} nicht lesbar (Ordner neu verbinden)` : ''}.</div>`);
      } catch (e) { busyMsg = ''; render(); if ((e as Error).name !== 'AbortError') alert(String((e as Error).message)); }
    };

    // Detail
    const cur = sel ? files.find((r) => r.id === sel) : undefined;
    if (!cur) return;
    const save = async (patch: Partial<LibFile>) => { Object.assign(cur, patch); await db.putFile(cur); };
    $('l-back')!.onclick = () => { sel = null; render(); };
    $('l-del')!.onclick = async () => { await db.deleteFile(cur.id); sel = null; await reload(); };
    const tg = $<HTMLInputElement>('l-tags')!;
    tg.onchange = async () => { await save({ tags: [...new Set(tg.value.split(',').map((s) => s.trim()).filter(Boolean))] }); render(); };
    const nt = $<HTMLTextAreaElement>('l-note')!;
    nt.onchange = () => save({ note: nt.value });
    root.querySelectorAll<HTMLElement>('[data-star]').forEach((b) => (b.onclick = async () => { const n = +b.dataset.star!; await save({ rating: cur.rating === n ? 0 : n }); render(); }));
    const fileOrWarn = async () => {
      const file = await getFile(cur, folders);
      if (!file) alert('Datei nicht erreichbar. Ordner neu scannen (in Safari/Firefox nach dem Neuladen den Ordner erneut wählen).');
      return file;
    };
    const op = $('l-open'); if (op) op.onclick = async () => { const file = await fileOrWarn(); if (file) openInRepair(file); };
    $('l-dl')!.onclick = async () => {
      const file = await fileOrWarn(); if (!file) return;
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = cur.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
  }

  return { refresh: () => { if (!loaded) reload(); else render(); } };
}
