import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';

const output = new URL('../dist/front/browser/', import.meta.url);
const worker = await readFile(new URL('./worker.js', import.meta.url), 'utf8');
const digest = async name => createHash('sha256')
  .update(await readFile(new URL(name, output))).digest('base64');

const assets = {};
for (const name of (await readdir(output)).sort()) {
  if (/^(?:main|chunk|polyfills|styles)-[\w-]+\.(?:js|css)$/.test(name)
    || /^(?:offline\.html|icon-(?:180|192|512)\.png|favicon\.svg|logo(?:-mark)?\.svg)$/.test(name)) {
    assets['/' + name] = 'sha256-' + await digest(name);
  }
}
if (!assets['/offline.html'] || !Object.keys(assets).some(key => key.startsWith('/main-'))) {
  throw new Error('Falta la compilación de producción o la página sin conexión.');
}
const version = createHash('sha256').update(worker).update(JSON.stringify(assets))
  .update(await digest('index.html')).digest('hex').slice(0, 20);
await writeFile(new URL('sw.js', output),
  `const VERSION = '${version}';\nconst ASSETS = ${JSON.stringify(assets, null, 2)};\n${worker}`);
