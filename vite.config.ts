import { defineConfig, type Plugin } from 'vite';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Versionsnummer zählt bei jedem Commit automatisch hoch: <Hauptversion>.<Nebenversion>.<Anzahl Commits>
const pkg = JSON.parse(readFileSync('./package.json', 'utf8')) as { version: string };
const git = (c: string) => { try { return execSync(`git ${c}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
const [maj, min] = pkg.version.split('.');
const count = git('rev-list --count HEAD') || '0';
const hash = git('rev-parse --short HEAD') || 'lokal';
const date = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 16);
const version = `${maj}.${min}.${count}`;
const info = { version, commit: hash, built: date };

/** dist/version.json für das Deploy-Skript (Projektkarte auf koschi-tester) */
const versionFile: Plugin = { name: 'version-json', generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(info, null, 2) }); } };

export default defineConfig({
  base: './', // läuft in jedem Unterordner, z. B. koschi-tester.de/koschiprint/
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['manifold-3d'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  define: { __APP_VERSION__: JSON.stringify(info) },
  // Nur für „npm run dev“: Topologie-Dienst lokal (python3 server/topo/app.py) statt hinter nginx mit Login
  server: { proxy: { '/koschiprint-api/topo': { target: 'http://127.0.0.1:8090', rewrite: (p) => p.replace(/^\/koschiprint-api\/topo/, ''), headers: { 'X-Auth-User': 'dev' } } } },
  plugins: [versionFile],
});
