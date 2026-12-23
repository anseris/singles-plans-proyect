import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
export default async function ({ send, js, sleep }) {
  let v = 1,
    disconnected = false;
  const server = http.createServer((req, res) => {
    if (disconnected) return req.socket.destroy();
    let p = req.url.split('?')[0];
    if (/^\/(api|uploads)\//.test(p)) {
      res.setHeader('Cache-Control', 'no-store');
      res.end('[]');
      return;
    }
    if (!/^\/[\w.-]+\.[a-z]+$/.test(p)) p = '/index.html';
    const file = 'dist/front/browser' + p;
    if (!fs.existsSync(file)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader(
      'Content-Type',
      {
        js: 'application/javascript',
        css: 'text/css',
        html: 'text/html',
        webmanifest: 'application/manifest+json',
        png: 'image/png',
        svg: 'image/svg+xml',
      }[p.split('.').pop()] || 'application/octet-stream',
    );
    res.setHeader('Cache-Control', 'no-store');
    if (p === '/sw.js' && v === 2)
      res.end(fs.readFileSync(file, 'utf8').replace("VERSION = '", "VERSION = 'next-"));
    else res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const wait = async (exp) => {
      for (let i = 0; i < 80; i++) {
        await sleep(150);
        if (await js(exp).catch(() => false)) return;
      }
      throw Error(exp + ' ' + (await js('document.body.innerText.slice(0,200)')));
    };
    await send('Network.enable');
    await send('Network.setBlockedURLs', { urls: ['https://*'] });
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await send('Page.navigate', { url: base + '/eventos/todos' });
    await wait('navigator.serviceWorker.controller && document.readyState==="complete"');
    assert.deepEqual((await send('Page.getInstallabilityErrors')).installabilityErrors, []);
    assert(await js(`location.pathname==='/eventos/todos' && document.body.scrollWidth<=390`));
    const before = await js(
      '(async()=> (await (await caches.open((await caches.keys())[0])).keys()).map(r=>r.url))()',
    );
    await js(
      "Promise.all(['/api/me','/uploads/user.jpg','/logo.svg?x=1'].map(url=>fetch(url,{headers:{Authorization:'Bearer demo'}}))).then(()=>true)",
    );
    const entries = await js(
      '(async()=> (await (await caches.open((await caches.keys())[0])).keys()).map(r=>new URL(r.url).pathname))()',
    );
    assert.deepEqual(
      await js(
        '(async()=> (await (await caches.open((await caches.keys())[0])).keys()).map(r=>r.url))()',
      ),
      before,
    );
    assert(
      entries.includes('/offline.html') &&
        entries.every((x) => /^\/(chunk-|main-|styles-|icon-|favicon|logo|offline)/.test(x)),
    );
    v = 2;
    // Simula la publicación de otra versión en el mismo origen.
    await send('Page.reload', { ignoreCache: false });
    await wait("!!document.querySelector('.version-notice button')");
    await js("setTimeout(()=>document.querySelector('.version-notice button').click(),100)");
    await wait(
      "caches.keys().then(k=>k.length===1 && k[0].includes('next-') && !document.querySelector('.version-notice') && document.readyState==='complete')",
    );
    assert.equal(await js('location.pathname'), '/eventos/todos');
    disconnected = true;
    await send('Page.navigate', { url: base + '/viajes/detalles/123?prueba=1' });
    await wait("document.title.startsWith('Sin conexión')");
    await wait('document.images[0]?.naturalWidth===192');
    assert(await js(`fetch('/api/me').then(()=>false,()=>true)`));
    assert(await js('document.body.scrollWidth<=390'));
    disconnected = false;
    await js("setTimeout(()=>document.querySelector('a').click(),100)");
    await wait("document.querySelector('app-root')&&document.readyState==='complete'");
    assert.equal(await js('location.href'), base + '/viajes/detalles/123?prueba=1');
    console.log('PWA verificada en Chrome con vista móvil.');
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
