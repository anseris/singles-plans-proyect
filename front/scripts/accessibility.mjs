import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const origin = 'http://localhost:4257';
const user = { id: 'a', name: 'Ana', role: 'user', status: 'active', avatarUrl: '', interests: [] };
const message = {
  id: 'm',
  senderId: 'b',
  createdAt: new Date().toISOString(),
  content: 'Paseo de prueba',
  readAt: null,
};
const thread = {
  id: 'hilo',
  otherUser: { id: 'b', name: 'Luis', avatarUrl: '' },
  canSend: true,
  blockedReason: '',
  lastMessage: message,
  unreadCount: 0,
  messages: [message],
};
const event = {
  _id: 'plan',
  title: 'Paseo de prueba',
  location: 'Madrid',
  description: 'Ruta',
  type: 'event',
  price: 0,
  capacity: 10,
  enrolledCount: 1,
  status: 'published',
  imageUrl: '',
  startsAt: new Date(Date.now() + 86400000).toISOString(),
  endsAt: new Date(Date.now() + 90000000).toISOString(),
};
const data = {
  '/api/events': [event],
  '/api/auth/me': user,
  '/api/auth/login': { token: 'prueba', user, rememberMe: false },
  '/api/messages': [thread],
  '/api/messages/hilo': thread,
};
async function respond(route) {
  const request = route.request(),
    url = new URL(request.url());
  if (url.origin !== origin) return route.abort();
  const path = url.pathname;
  if (path.startsWith('/api/')) {
    if (path === '/api/messages/hilo' && request.method() === 'POST')
      return route.fulfill({
        json: { ...message, id: 'sent', senderId: 'a', content: request.postDataJSON().content },
      });
    return route.fulfill({ json: data[path] ?? [] });
  }
  const file = 'dist/front/browser' + (request.isNavigationRequest() ? '/index.html' : path);
  return existsSync(file) ? route.fulfill({ path: file }) : route.abort();
}
const failures = new Set();
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
);
try {
  for (const width of [360, 390, 768, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: 800 },
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(4500);
    page.on('pageerror', (e) => failures.add(e.message));
    await page.route('**/*', respond);
    const scan = async (name) => {
      await page.waitForTimeout(300);
      if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ path: axe });
      const issues = await page.evaluate(async () => {
        const results = await window.axe.run(document, {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
          },
        });
        return results.violations.flatMap((v) =>
          v.nodes.map((n) => [v.id, n.target.join(' '), n.failureSummary]),
        );
      });
      for (const [id, target, why] of issues) failures.add([width, name, id, target, why].join(' '));
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
        failures.add(name + ' desborda ' + width);
      console.log(width, name, issues.length);
    };
    await page.goto(origin + '/eventos/todos');
    const search = page.locator('.all-events-search input');
    await search.waitFor();
    const card = page.locator('.event-card-open').first();
    await card.waitFor();
    await scan('lista');
    await search.fill('xyz');
    await card.waitFor({ state: 'hidden' });
    await page.locator('.all-events-search-clear').click();
    await card.waitFor();
    await page.locator('.all-events-filter-button').click();
    await scan('filtros');
    assert(
      await page
        .locator('.all-events-filter-close')
        .evaluate((el) => el === document.activeElement),
    );
    await page.keyboard.press('Escape');
    await page.locator('.all-events-filter-close').waitFor({ state: 'hidden' });
    assert(
      await page
        .locator('.all-events-filter-button')
        .evaluate((el) => el === document.activeElement),
    );
    const login = page.locator('.login-link');
    await login.press('Enter');
    await page.locator('dialog[open]').waitFor();
    assert(await page.evaluate(() => !!document.activeElement.closest('dialog')));
    await page.locator('#login-email').fill('incorrecto');
    await page.keyboard.press('Tab');
    await scan('acceso');
    assert.equal(
      await page.locator('#login-email').getAttribute('aria-describedby'),
      'login-email-error',
    );
    await page.locator('#login-email').fill('ana@example.test');
    await page.locator('#login-password').fill('ClaveDePrueba123');
    await page.locator('dialog .sp-password-toggle').click();
    await page.locator('#login-password[type=text]').waitFor();
    await page.getByRole('button', { name: 'Regístrate', exact: true }).click();
    await page.getByRole('button', { name: 'Regístrate con correo electrónico' }).click();
    await page.locator('#register-name').waitFor();
    await scan('registro');
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'hidden' });
    assert(await login.evaluate((el) => el === document.activeElement));
    await page.locator('.all-events-back').press('Enter');
    await page.waitForURL('**/eventos');
    await scan('navegación');
    for (const path of ['/grupos/todos', '/viajes', '/ayuda']) {
      await page.goto(origin + path);
      await page.locator('main > router-outlet + *').first().waitFor({ state: 'attached' });
      assert.equal(new URL(page.url()).pathname, path);
      await scan(path);
    }
    await login.press('Enter');
    await page.locator('#login-email').fill('ana@example.test');
    await page.locator('#login-password').fill('ClaveDePrueba123');
    await page.locator('#login-password').press('Enter');
    await page.locator('.user-menu-trigger:visible').first().waitFor();
    await page.goto(origin + '/mensajes');
    await page.locator('.messages-conversation').first().waitFor();
    await scan('bandeja');
    await page.locator('.messages-conversation').first().press('Enter');
    await page.locator('#message-draft').fill('Mensaje de prueba');
    await scan('chat');
    await page.locator('.messages-send-button').click();
    await page.getByText('Mensaje de prueba', { exact: true }).first().waitFor();
    await page.getByRole('log').getByText('Mensaje de prueba', { exact: true }).waitFor();
    await page.close();
  }
} finally {
  await browser.close();
  console.log([...failures].join('\n'));
}
assert.equal(failures.size, 0);
