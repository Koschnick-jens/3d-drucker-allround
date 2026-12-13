import { build } from 'esbuild';
process.chdir('/tmp/grid-apps');
const o = { define: { 'process.env.QTS_DEBUG': 'false', 'process.env.NODE_ENV': '"production"' }, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, logLevel: 'error', external: ['module','node:module','fs','path','crypto'] };
await build({ ...o, entryPoints: ['bin/webpack-three-bundle.js'], outfile: 'src/ext/three.js' });
await build({ ...o, entryPoints: ['bin/webpack-jszip-bundle.js'], outfile: 'src/ext/jszip-esm.js' });
await build({ ...o, entryPoints: ['bin/webpack-quickjs-bundle.js'], outfile: 'src/ext/quickjs.js' });
console.log('ext ok');
