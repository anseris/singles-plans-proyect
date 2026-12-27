import assert from 'node:assert/strict';
import test from 'node:test';
import nodemailer from 'nodemailer';
import { brandedEmail } from '../src/services/email-template.js';

test('el correo incluye el logo local, el enlace y texto alternativo sin inyectar HTML', async () => {
  const content = brandedEmail({
    category: 'Aviso', title: 'Ana & <Luis>', message: 'Hola\n<img src=x>',
    action: { label: 'Ver el evento', url: 'https://example.test/evento?a=1&b=2' },
  });
  assert.match(content.html, /Ana &amp; &lt;Luis&gt;/);
  assert.match(content.html, /Hola<br>&lt;img src=x&gt;/);
  assert.match(content.html, /a=1&amp;b=2/);
  assert.match(content.html, /cid:logo@plandeando/);
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
  const result = await transport.sendMail({ ...content, text: 'Hola', to: 'ana@example.test' });
  const mime = result.message.toString();
  assert.match(mime, /Content-ID: <logo@plandeando>/i);
  assert.match(mime, /Content-Disposition: inline/i);
  assert.match(mime, /Content-Type: text\/plain/i);
  assert.match(mime, /Content-Type: text\/html/i);
});

test('la reserva admite mensajes sin botón', () => {
  const { html } = brandedEmail({ category: 'Reserva', title: 'Viaje', message: 'Hola' });
  assert.doesNotMatch(html, /<a href/);
});
