import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Group } from '../src/models/group.model.js';
import { Follow } from '../src/models/follow.model.js';
import nodemailer from 'nodemailer';
import { Event } from '../src/models/event.model.js';
import { GroupMembership } from '../src/models/group-membership.model.js';
import {
  api,
  createTestUser,
  resetDatabase,
  setupTestApi,
  teardownTestApi,
  tokenFor,
} from './helpers.js';

const SOCIAL_URLS = {
  facebookUrl: 'https://facebook.com/ana',
  instagramUrl: 'https://instagram.com/ana',
  twitterUrl: 'https://twitter.com/ana',
  linkedinUrl: 'https://linkedin.com/in/ana',
};

async function addGroupMembership(userId: unknown) {
  const owner = await createTestUser();
  const group = await Group.create({
    name: `Grupo ${Date.now()}-${Math.random()}`,
    description: 'Grupo de prueba',
    city: 'Madrid',
    createdBy: owner._id,
  });
  await GroupMembership.create({ group: group._id, user: userId });
  return group;
}

describe('Perfil público: visibilidad', () => {
  before(setupTestApi);

  test('el teléfono es privado hasta autorizarlo y vuelve a ocultarse al quitarlo', async () => {
    const user = await createTestUser();
    const token = tokenFor(user);
    const viewer = tokenFor(await createTestUser());
    const phone = '+34 600 000 000';
    const update = (fields: object) => api('/api/auth/me', {
      method: 'PATCH', token, body: { name: user.name, location: 'Madrid', ...fields },
    });
    const profile = '/api/users/' + user.id;
    const visible = async () => (await api(profile, { token: viewer })).body.phone;
    assert.equal((await update({ phone: 'texto' })).status, 400);
    assert.equal((await update({ phone })).body.phone, phone);
    assert.equal(await visible(), undefined);
    assert.equal((await update({ showPhone: true })).status, 200);
    assert.equal(await visible(), phone);
    assert.equal((await api(profile)).body.phone, undefined);
    assert.equal((await update({ phone: '' })).body.showPhone, false);
    assert.equal(await visible(), undefined);
  });
  after(teardownTestApi);
  beforeEach(resetDatabase);

  test('separa seguimientos por cuenta, dirección y estado y protege su retirada', async () => {
    const ana = await createTestUser({ name: 'Ana' });
    const leo = await createTestUser({ name: 'Leo' });
    const a = tokenFor(ana);
    const b = tokenFor(leo);
    const third = tokenFor(await createTestUser());
    const path = '/api/users/follows';
    const list = async (token: string) => (await api(path, { token })).body;
    const request = () => api('/api/users/' + leo.id + '/follow', { token: a, method: 'POST' });
    const accept = (id: string) => api('/api/users/follow-requests/' + id, {
      token: b, method: 'POST', body: { action: 'accept' },
    });
    const remove = (token: string, id: string, status: string) =>
      api(path + '/' + id + '?status=' + status, { token, method: 'DELETE' });
    assert.equal((await api(path)).status, 401);
    await request();
    const [sent] = await list(a);
    const [received] = await list(b);
    assert.equal(sent.sent, true);
    assert.equal(sent.name, 'Leo');
    assert.equal(received.sent, false);
    assert.equal(received.name, 'Ana');
    assert.equal(received.status, 'pending');
    assert.equal(received.email, undefined);
    assert.deepEqual(await list(third), []);
    assert.equal((await remove(b, sent.id, 'pending')).status, 404);
    assert.equal((await remove(a, sent.id, 'pending')).status, 204);
    assert.equal((await accept(sent.id)).status, 404);
    for (const token of [a, b]) {
      await request();
      const [{ id }] = await list(b);
      assert.equal((await accept(id)).status, 200);
      assert.equal((await list(a))[0].status, 'accepted');
      assert.equal((await list(b))[0].status, 'accepted');
      assert.equal((await remove(a, id, 'pending')).status, 404);
      assert.equal((await remove(third, id, 'accepted')).status, 404);
      assert.equal((await remove(token, id, 'accepted')).status, 204);
      assert.deepEqual(await list(a), []);
      assert.deepEqual(await list(b), []);
    }
  });

  test('solo el destinatario decide y solo el seguimiento aceptado recibe avisos', async (t) => {
    const previous = process.env;
    t.after(() => { process.env = previous; });
    process.env = {
      ...previous, SMTP_HOST: 'test.invalid', SMTP_PORT: '587', SMTP_USER: 'test',
      SMTP_PASSWORD: 'test', SMTP_FROM: 'test@example.test',
    };
    const mail: string[] = [];
    t.mock.method(nodemailer, 'createTransport', () => ({
      sendMail: async ({ to }: { to: { address: string } }) => mail.push(to.address),
    }));
    const ana = await createTestUser({ name: 'Ana' });
    const leo = await createTestUser({ name: 'Leo' });
    const a = tokenFor(ana);
    const b = tokenFor(leo);
    const path = '/api/users/' + leo.id;
    const request = (token?: string) => api(path + '/follow', { method: 'POST', token });
    const notices = async (token: string) => (await api('/api/receipts', { token })).body;
    const decide = (id: string, token: string, action: string) =>
      api('/api/users/follow-requests/' + id, { method: 'POST', token, body: { action } });
    assert.equal((await request()).status, 401);
    assert.equal((await request(b)).status, 400);
    assert.equal((await request(a)).status, 201);
    assert.equal((await request(a)).status, 409);
    assert.deepEqual(mail, [leo.email]);
    const [first] = await notices(b);
    assert.ok(first.followRequest);
    assert.match(first.message, /Ana/);
    assert.equal((await decide(first.id, a, 'accept')).status, 404);
    assert.equal((await decide(first.id, b, 'deny')).status, 200);
    assert.deepEqual(await notices(b), []);
    assert.equal((await request(a)).status, 201);
    const [second] = await notices(b);
    assert.equal((await decide(second.id, b, 'accept')).status, 200);
    assert.equal((await decide(second.id, b, 'deny')).status, 404);
    assert.equal((await api(path, { token: a })).body.followStatus, 'accepted');
    const group = await addGroupMembership(leo._id);
    const event = await Event.create({
      title: 'Excursión', description: 'Ruta', type: 'event', location: 'Madrid',
      startsAt: new Date(Date.now() + 86400000), endsAt: new Date(Date.now() + 90000000),
      capacity: 10, group: group._id, createdBy: ana._id, status: 'published',
    });
    const enroll = () => api('/api/events/' + event.id + '/enroll', {
      method: 'POST', token: b, body: { joinGroup: false },
    });
    assert.equal((await enroll()).status, 201);
    assert.equal((await enroll()).status, 409);
    const [notice] = await notices(a);
    assert.equal(notice.eventId, event.id);
    assert.match(notice.message, /Leo.*Excursión/);
    assert.deepEqual(mail, [leo.email, leo.email, ana.email]);
    const read = '/api/receipts/' + notice.id + '/read';
    assert.equal((await api(read, { token: b, method: 'POST' })).status, 409);
    assert.equal((await api(read, { token: a, method: 'POST' })).status, 200);
    assert.deepEqual(await notices(a), []);
    assert.equal((await api(path + '/block', { token: a, method: 'POST' })).status, 204);
    assert.equal((await request(a)).status, 403);
  });

  test('el seguimiento aceptado abre un chat privado y permite responder mientras siga vigente', async () => {
    const ana = await createTestUser();
    const leo = await createTestUser();
    const a = tokenFor(ana);
    const b = tokenFor(leo);
    const follow = await Follow.create({ follower: ana._id, followed: leo._id });
    const open = () => api('/api/messages/conversations', {
      method: 'POST', token: a, body: { recipientId: leo.id },
    });
    assert.equal((await open()).status, 403);
    follow.status = 'accepted';
    await follow.save();
    const profile = await api('/api/users/' + leo.id, { token: a });
    assert.equal(profile.body.canContact, true);
    const chat = await open();
    assert.equal(chat.status, 200);
    const send = (token: string) => api('/api/messages/' + chat.body.id, {
      method: 'POST', token, body: { content: 'Hola' },
    });
    assert.equal((await send(a)).status, 201);
    assert.equal((await send(b)).status, 201);
    assert.equal((await open()).body.id, chat.body.id);
    leo.contactPermission = 'nadie';
    await leo.save();
    assert.equal((await send(a)).status, 403);
    await follow.deleteOne();
    assert.equal((await send(b)).status, 403);
  });

  test('muestra solo lo permitido por defecto y nunca la edad ni el email', async () => {
    const user = await createTestUser({
      name: 'Ana',
      location: 'Madrid',
      aboutMe: 'Me gusta viajar',
      birthDate: new Date('1990-05-05T00:00:00.000Z'),
      gender: 'mujer',
      interests: ['Viajes', 'Cine'],
      maritalStatus: 'soltero',
      occupation: 'tecnologia',
      ...SOCIAL_URLS,
    });
    await addGroupMembership(user._id);

    const response = await api(`/api/users/${String(user._id)}`);

    assert.equal(response.status, 200);
    assert.equal(response.body.name, 'Ana');
    assert.equal(response.body.location, 'Madrid');
    assert.deepEqual(response.body.interests, ['Viajes', 'Cine']);

    // Datos sensibles que nunca deben salir en el perfil público.
    assert.equal(Object.hasOwn(response.body, 'email'), false);
    assert.equal(Object.hasOwn(response.body, 'birthDate'), false);
    assert.equal(Object.hasOwn(response.body, 'age'), false);
    assert.equal(Object.hasOwn(response.body, 'gender'), false);

    // Visibilidad desactivada por defecto.
    assert.equal(Object.hasOwn(response.body, 'maritalStatus'), false);
    assert.equal(Object.hasOwn(response.body, 'occupation'), false);
    assert.equal(Object.hasOwn(response.body, 'socialLinks'), false);
    assert.deepEqual(response.body.groups, []);
  });

  test('expone trabajo, estado civil, redes y grupos cuando se activan', async () => {
    const user = await createTestUser({
      name: 'Ana',
      interests: ['Viajes'],
      maritalStatus: 'soltero',
      occupation: 'tecnologia',
      showMaritalStatus: true,
      showOccupation: true,
      showSocialLinks: true,
      showGroups: true,
      ...SOCIAL_URLS,
    });
    const group = await addGroupMembership(user._id);

    const response = await api(`/api/users/${String(user._id)}`);

    assert.equal(response.status, 200);
    assert.equal(response.body.maritalStatus, 'soltero');
    assert.equal(response.body.occupation, 'tecnologia');
    assert.deepEqual(response.body.socialLinks, {
      facebook: SOCIAL_URLS.facebookUrl,
      instagram: SOCIAL_URLS.instagramUrl,
      twitter: SOCIAL_URLS.twitterUrl,
      linkedin: SOCIAL_URLS.linkedinUrl,
    });
    assert.equal(response.body.groups.length, 1);
    assert.equal(response.body.groups[0].id, String(group._id));
    assert.equal(response.body.groups[0].name, group.name);
    assert.equal(response.body.groups[0].city, 'Madrid');
    assert.equal(response.body.groups[0].status, 'active');
    assert.equal(Object.hasOwn(response.body, 'birthDate'), false);
    assert.equal(Object.hasOwn(response.body, 'email'), false);
  });

  test('oculta los valores "prefiero-no-decirlo" aunque la sección esté visible', async () => {
    const user = await createTestUser({
      maritalStatus: 'prefiero-no-decirlo',
      occupation: 'prefiero-no-decirlo',
      showMaritalStatus: true,
      showOccupation: true,
    });

    const response = await api(`/api/users/${String(user._id)}`);

    assert.equal(response.status, 200);
    assert.equal(Object.hasOwn(response.body, 'maritalStatus'), false);
    assert.equal(Object.hasOwn(response.body, 'occupation'), false);
  });

  test('no incluye redes sociales si no hay enlaces configurados', async () => {
    const user = await createTestUser({ showSocialLinks: true });

    const response = await api(`/api/users/${String(user._id)}`);

    assert.equal(response.status, 200);
    assert.equal(Object.hasOwn(response.body, 'socialLinks'), false);
  });

  test('respeta los cambios de visibilidad guardados desde el perfil', async () => {
    const user = await createTestUser({
      occupation: 'tecnologia',
      maritalStatus: 'soltero',
      interests: ['Viajes'],
      ...SOCIAL_URLS,
    });
    const token = tokenFor(user);

    const patch = await api('/api/auth/me', {
      method: 'PATCH',
      token,
      body: {
        name: 'Ana Actualizada',
        location: 'Madrid',
        showOccupation: true,
        showMaritalStatus: true,
        showSocialLinks: true,
        showInterests: false,
        occupation: 'tecnologia',
        maritalStatus: 'soltero',
        interests: JSON.stringify(['Viajes', 'Cine']),
        facebookUrl: SOCIAL_URLS.facebookUrl,
      },
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.showOccupation, true);
    assert.equal(patch.body.showSocialLinks, true);
    assert.equal(patch.body.showInterests, false);

    const response = await api(`/api/users/${String(user._id)}`);

    assert.equal(response.status, 200);
    assert.equal(response.body.name, 'Ana Actualizada');
    assert.equal(response.body.occupation, 'tecnologia');
    assert.equal(response.body.maritalStatus, 'soltero');
    assert.equal(response.body.socialLinks.facebook, SOCIAL_URLS.facebookUrl);
    assert.deepEqual(response.body.interests, []);
    assert.equal(Object.hasOwn(response.body, 'birthDate'), false);
  });

  test('devuelve 404 para cuentas desactivadas', async () => {
    const user = await createTestUser({ deactivatedAt: new Date() });

    const response = await api(`/api/users/${String(user._id)}`);

    assert.equal(response.status, 404);
  });

  test('devuelve 404 para identificadores no válidos', async () => {
    const response = await api('/api/users/no-es-un-object-id');

    assert.equal(response.status, 404);
  });
});
