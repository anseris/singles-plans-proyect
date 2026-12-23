import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plandeando-'));
const chrome = spawn(
  process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless',
    '--disable-background-networking',
    '--no-first-run',
    '--user-data-dir=' + dir,
    '--remote-debugging-port=0',
    'about:blank',
  ],
  { windowsHide: true },
);
const sleep = (n) => new Promise((r) => setTimeout(r, n));
try {
  const port = await new Promise((resolve, reject) => {
    chrome.on('error', reject);
    chrome.once('exit', () => reject(Error('Chrome se ha cerrado')));
    chrome.stderr.on('data', (d) => {
      const p = String(d).match(/127.0.0.1:(\d+)/);
      if (p) resolve(p[1]);
    });
  });
  const page = (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(
    (p) => p.type === 'page',
  );
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    pending.get(m.id)?.(m);
    pending.delete(m.id);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      pending.set(++id, (m) => (m.error ? reject(m.error) : resolve(m.result)));
      ws.send(JSON.stringify({ method, params, id }));
    });
  const js = async (expression) => {
    const v = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (v.exceptionDetails) throw Error(v.exceptionDetails.exception.description);
    return v.result.value;
  };
  await Promise.race([
    (await import('./pwa-scenario.mjs')).default({ send, js, sleep }),
    new Promise((_, reject) => setTimeout(() => reject(Error('timeout')), 35000).unref()),
  ]);
} finally {
  if (chrome.exitCode === null && !chrome.signalCode)
    await new Promise((resolve) => {
      chrome.once('exit', resolve);
      chrome.kill();
    });
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
