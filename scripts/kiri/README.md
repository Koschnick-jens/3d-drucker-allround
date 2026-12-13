# Kiri:Moto-Engine für KoschiPrint neu bauen

Die Dateien in `public/kiri/` sind ein Build von github.com/GridSpace/grid-apps (MIT), Stand siehe `public/kiri/VERSION.txt`.

```
git clone --depth 1 https://github.com/GridSpace/grid-apps /tmp/grid-apps
cd /tmp/grid-apps && npm install --omit=dev --ignore-scripts && npm install --no-save --ignore-scripts esbuild@0.25.5
cp <koschiprint>/scripts/kiri/*.mjs bin/
node bin/build-ext.mjs && node bin/build-engine.mjs
```

Danach `out/kiri-engine.js`, `out/kiri-worker.js`, `out/kiri-minion.js` nach `public/kiri/engine.js|worker.js|minion.js` kopieren,
`src/wasm/kiri-geo.wasm` und `src/wasm/manifold.wasm` nach `public/kiri/wasm/`, und die WASM-Pfade relativ machen:

```
sed -i 's#fetch("/wasm/kiri-geo.wasm")#fetch(new URL("wasm/kiri-geo.wasm",import.meta.url))#' public/kiri/minion.js
sed -i 's#return"\.\./wasm/manifold\.wasm"#return new URL("wasm/manifold.wasm",import.meta.url).href#g' public/kiri/engine.js public/kiri/worker.js
```
(Die Pfade in den Skripten zeigen auf /tmp/grid-apps.)
