import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import { sendPasswordResetEmail } from '../src/services/password-reset-email.js';
import { ChatConversation } from '../src/models/chat-conversation.model.js';
import { ChatMessage } from '../src/models/chat-message.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Event } from '../src/models/event.model.js';
import { Group } from '../src/models/group.model.js';
import { GroupMembership } from '../src/models/group-membership.model.js';
import { User } from '../src/models/user.model.js';
import {
  TEST_PASSWORD,
  api,
  createTestUser,
  resetDatabase,
  setupTestApi,
  teardownTestApi,
  tokenFor,
} from './helpers.js';

test('Recuperación con alias de Gmail solo adapta el destino en Resend de prueba', async (t) => {
  const previous = process.env;
  t.after(() => { process.env = previous; });
  process.env = {
    ...previous,
    SMTP_HOST: 'smtp.resend.com',
    SMTP_PORT: '587',
    SMTP_USER: 'resend',
    SMTP_PASSWORD: 'test',
    SMTP_FROM: 'onboarding@resend.dev',
    FRONTEND_ORIGIN: 'http://localhost:4200',
  };
  const destinations: string[] = [];
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async ({ to }: { to: { address: string } }) => {
      destinations.push(to.address);
    },
  }));
  const alias = 'prueba+organizador@gmail.com';
  await sendPasswordResetEmail(alias, 'test');
  await sendPasswordResetEmail('prueba+organizador@example.org', 'test');
  process.env['SMTP_FROM'] = 'cuentas@example.org';
  await sendPasswordResetEmail(alias, 'test');
  assert.deepEqual(destinations, ['prueba@gmail.com', 'prueba+organizador@example.org', alias]);
});

function groupData(name: string, createdBy: unknown) {
  return { name, description: `Descripción de ${name}`, createdBy };
}

function eventData(
  title: string,
  group: unknown,
  createdBy: unknown,
  overrides: Record<string, unknown> = {},
) {
  return {
    title,
    description: `Descripción de ${title}`,
    type: 'event',
    location: 'Madrid',
    startsAt: new Date('2027-01-10T18:00:00.000Z'),
    endsAt: new Date('2027-01-10T20:00:00.000Z'),
    capacity: 10,
    group,
    createdBy,
    ...overrides,
  };
}

describe('Cuenta: registro', () => {
  before(setupTestApi);
  after(teardownTestApi);

  test('exige longitud, mayúscula y número antes de verificar el captcha', async () => {
    for (const password of ['Abcdef1', 'abcdefg1', 'Abcdefgh', 'A1' + 'a'.repeat(71)]) {
      const result = await api('/api/auth/register', {
        method: 'POST',
        body: { name: 'Ana', email: 'ana@example.test', location: 'Madrid', adultConfirmed: true, password },
      });
      assert.equal(result.status, 400);
      assert.match(result.body.message, /mayúscula y un número/);
      const reset = await api('/api/auth/password/reset', {
        method: 'POST', body: { token: 'prueba', password },
      });
      assert.equal(reset.status, 400);
      assert.equal(reset.body.message, result.body.message);
    }
  });
});

describe('Cuenta: preferencias de bienvenida', () => {
  before(setupTestApi);
  beforeEach(resetDatabase);
  after(teardownTestApi);

  test('editar perfil guarda varias secciones y permite cambiar y borrar el radio', async () => {
    const token = tokenFor(await createTestUser());
    const path = '/api/auth/me';
    const form = new FormData();
    form.set('name', 'Ana');
    form.set('location', 'Sevilla');
    form.set('aboutMe', 'Me gusta el cine');
    form.set('showGroups', 'true');
    form.set('interests', JSON.stringify(['Cine', 'Viajes']));
    form.set('availability', JSON.stringify(['morning']));
    form.set('instagramUrl', 'https://instagram.com/ejemplo');
    for (const radius of [15, 45, null]) {
      form.set('radiusKm', radius === null ? '' : String(radius));
      const saved = await api(path, { method: 'PATCH', token, form });
      assert.equal(saved.status, 200);
      assert.equal(saved.body.radiusKm, radius);
      const profile = (await api(path, { token })).body;
      assert.equal(profile.radiusKm, radius);
      assert.equal(profile.location, 'Sevilla');
      assert.equal(profile.aboutMe, 'Me gusta el cine');
      assert.equal(profile.showGroups, true);
      assert.deepEqual(profile.interests, ['Cine', 'Viajes']);
      assert.deepEqual(profile.availability, ['morning']);
      assert.equal(profile.instagramUrl, 'https://instagram.com/ejemplo');
    }
  });

  test('solo actualiza pasos confirmados de la cuenta autenticada', async () => {
    const user = await createTestUser({ location: 'Ciudad inicial', interests: ['Cine'], showInterests: false });
    const token = tokenFor(user);
    const path = '/api/auth/me/preferences';
    const patch = (body: object) => api(path, { method: 'PATCH', token, body });
    const me = async () => (await api('/api/auth/me', { token })).body;
    assert.equal((await me()).welcomePending, true);
    assert.deepEqual((await me()).availability, []);
    assert.equal((await api(path, { method: 'PATCH', body: {} })).status, 401);
    assert.equal((await api(path, { method: 'PATCH', token: 'caducado', body: {} })).status, 401);
    for (const body of [
      { location: 'A' }, { location: 42 }, { location: 'x'.repeat(121) },
      { interests: [''] }, { interests: ['a'.repeat(41)] }, { interests: Array(11).fill('X') },
      { interests: 'cine' }, { role: 'admin' }, { userId: user.id },
      { radiusKm: 0 }, { radiusKm: 1.5 }, { radiusKm: '5' },
      { availability: ['weekends', 'sat-morning'] },
      { availability: ['mon-night'] }, { availability: 'mon-morning' }, { availability: [null] },
    ]) assert.equal((await patch(body)).status, 400);
    const city = await patch({ location: '  Ciudad de prueba ', radiusKm: 35 });
    assert.equal(city.body.location, 'Ciudad de prueba');
    assert.deepEqual(city.body.interests, ['Cine']);
    const hobbies = await patch({ interests: ['Teatro', 'teatro', '  Ajedrez '] });
    assert.equal(hobbies.body.location, 'Ciudad de prueba');
    assert.equal(hobbies.body.showInterests, false);
    assert.deepEqual(hobbies.body.interests, ['Teatro', 'Ajedrez']);
    assert.equal(hobbies.body.passwordHash, undefined);
    const slots = ['mon-afternoon', 'sat-morning'];
    const saved = await patch({ availability: [...slots, slots[0]] });
    assert.deepEqual(saved.body.availability, slots);
    assert.equal(saved.body.welcomePending, false);
    const skip = await patch({});
    assert.deepEqual((await me()).availability, slots);
    assert.equal((await me()).welcomePending, false);
    const profile = await api('/api/users/' + user.id);
    assert.equal(profile.status, 200);
    assert.equal(profile.body.radiusKm, undefined);
    assert.equal((await me()).radiusKm, 35);
    const options = ['any-day', 'weekends', 'morning', 'afternoon', 'evening'];
    assert.deepEqual((await patch({ availability: options })).body.availability, options);
    assert.deepEqual((await me()).availability, options);
    assert.equal((await patch({ radiusKm: null })).body.radiusKm, null);
    assert.equal(profile.body.availability, undefined);
    assert.equal(profile.body.welcomePending, undefined);
    assert.equal((await User.findById(user.id).lean())?.availability, undefined);
    assert.deepEqual((await patch({ availability: [] })).body.availability, []);
    const another = await createTestUser({ location: 'Otra ciudad' });
    const dismissed = await api(path, { method: 'PATCH', token: tokenFor(another), body: {} });
    assert.equal(dismissed.body.welcomePending, false);
    assert.equal(dismissed.body.location, 'Otra ciudad');
    assert.equal(skip.body.location, 'Ciudad de prueba');
    assert.deepEqual(skip.body.interests, hobbies.body.interests);
    await User.updateOne({ _id: user._id }, { $set: { deactivatedAt: new Date() } });
    assert.equal((await patch({ interests: [] })).status, 403);
  });
});

describe('Cuenta: cambio de contraseña', () => {
  before(setupTestApi);
  after(teardownTestApi);
  beforeEach(resetDatabase);

  test('recuperación con alias: permite reintentar tras un rechazo SMTP', async (t) => {
    const previous = process.env;
    t.after(() => { process.env = previous; });
    process.env = {
      ...previous,
      TURNSTILE_SECRET_KEY: 'test',
      SMTP_HOST: 'smtp.resend.com',
      SMTP_PORT: '587',
      SMTP_USER: 'resend',
      SMTP_PASSWORD: 'test',
      SMTP_FROM: 'onboarding@resend.dev',
      FRONTEND_ORIGIN: 'http://localhost:4200',
    };
    const originalFetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', (url: string, options: RequestInit) =>
      String(url).startsWith('https://challenges.cloudflare.com/')
        ? Promise.resolve(Response.json({ success: true }))
        : originalFetch(url, options),
    );
    const email = 'prueba+organizador@gmail.com';
    await createTestUser({ email });
    let attempts = 0;
    t.mock.method(nodemailer, 'createTransport', () => ({
      sendMail: async ({ to }: { to: { address: string } }) => {
        assert.equal(to.address, 'prueba@gmail.com');
        if (++attempts === 1) throw Object.assign(new Error(), { responseCode: 550 });
      },
    }));
    const request = () => api('/api/auth/password/forgot', {
      method: 'POST', body: { email, captchaToken: 'test' },
    });
    assert.equal((await request()).status, 503);
    assert.equal(await User.exists({ email, passwordResetTokenHash: { $exists: true } }), null);
    assert.equal((await request()).status, 200);
    assert.ok(await User.exists({ email, passwordResetTokenHash: { $exists: true } }));
    assert.equal(attempts, 2);
  });

  test('rechaza la contraseña actual incorrecta', async () => {
    const user = await createTestUser();
    const response = await api('/api/auth/password/change', {
      method: 'POST',
      token: tokenFor(user),
      body: { currentPassword: 'no-es-la-correcta', newPassword: 'NuevaPassword123!' },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.message, 'La contraseña actual no es correcta.');

    const login = await api('/api/auth/login', {
      method: 'POST',
      body: { email: user.email, password: TEST_PASSWORD },
    });
    assert.equal(login.status, 200);
  });

  test('exige longitud, mayúscula y número al cambiar la contraseña', async () => {
    const user = await createTestUser();
    for (const newPassword of ['Corta1', 'minusculas1', 'SinNumero', 'A1' + 'a'.repeat(71)]) {
      const response = await api('/api/auth/password/change', {
        method: 'POST',
        token: tokenFor(user),
        body: { currentPassword: TEST_PASSWORD, newPassword },
      });
      assert.equal(response.status, 400);
      assert.match(response.body.message, /mayúscula y un número/);
    }
  });

  test('rechaza repetir la contraseña actual', async () => {
    const user = await createTestUser();
    const response = await api('/api/auth/password/change', {
      method: 'POST',
      token: tokenFor(user),
      body: { currentPassword: TEST_PASSWORD, newPassword: TEST_PASSWORD },
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.message, 'La nueva contraseña debe ser distinta de la actual.');
  });

  test('actualiza la contraseña y permite iniciar sesión con la nueva', async () => {
    const user = await createTestUser();
    const response = await api('/api/auth/password/change', {
      method: 'POST',
      token: tokenFor(user),
      body: { currentPassword: TEST_PASSWORD, newPassword: 'NuevaPassword123!' },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.message, 'Tu contraseña se ha actualizado correctamente.');

    const oldLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: user.email, password: TEST_PASSWORD },
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: user.email, password: 'NuevaPassword123!' },
    });
    assert.equal(newLogin.status, 200);

    const stored = await User.findById(user._id).select('+passwordHash');
    assert.ok(stored?.passwordHash);
    assert.equal(await bcrypt.compare('NuevaPassword123!', stored.passwordHash), true);
  });

  test('exige sesión para cambiar la contraseña', async () => {
    const user = await createTestUser();
    const response = await api('/api/auth/password/change', {
      method: 'POST',
      body: { currentPassword: TEST_PASSWORD, newPassword: 'NuevaPassword123!' },
    });

    assert.equal(response.status, 401);
    assert.ok(await User.exists({ _id: user._id }));
  });
});

describe('Cuenta: desactivación', () => {
  before(setupTestApi);
  after(teardownTestApi);
  beforeEach(resetDatabase);

  test('permite iniciar sesión para poder reactivar la cuenta', async () => {
    const user = await createTestUser();
    const token = tokenFor(user);

    const response = await api('/api/auth/me/deactivate', { method: 'POST', token });
    assert.equal(response.status, 200);

    const stored = await User.findById(user._id);
    assert.ok(stored);
    assert.ok(stored.deactivatedAt instanceof Date);

    // La cuenta sigue oculta para el resto de usuarios…
    const publicProfile = await api(`/api/users/${String(user._id)}`);
    assert.equal(publicProfile.status, 404);

    // …pero puede iniciar sesión y consultar sus propios datos.
    const login = await api('/api/auth/login', {
      method: 'POST',
      body: { email: user.email, password: TEST_PASSWORD },
    });
    assert.equal(login.status, 200);
    assert.ok(login.body.user.deactivatedAt);

    const me = await api('/api/auth/me', { token });
    assert.equal(me.status, 200);
    assert.ok(me.body.deactivatedAt);
  });

  test('reactiva la cuenta y vuelve a hacerla visible', async () => {
    const user = await createTestUser();
    const token = tokenFor(user);

    await api('/api/auth/me/deactivate', { method: 'POST', token });

    const response = await api('/api/auth/me/reactivate', { method: 'POST', token });
    assert.equal(response.status, 200);
    assert.equal(response.body.user.deactivatedAt, null);

    const stored = await User.findById(user._id);
    assert.ok(stored);
    assert.equal(stored.deactivatedAt, null);

    const publicProfile = await api(`/api/users/${String(user._id)}`);
    assert.equal(publicProfile.status, 200);
  });

  test('exige sesión para reactivar la cuenta', async () => {
    const user = await createTestUser({ deactivatedAt: new Date() });

    const response = await api('/api/auth/me/reactivate', { method: 'POST' });
    assert.equal(response.status, 401);
    assert.ok(await User.exists({ _id: user._id, deactivatedAt: { $ne: null } }));
  });

  test('es idempotente al desactivar dos veces', async () => {
    const user = await createTestUser();
    const token = tokenFor(user);

    const first = await api('/api/auth/me/deactivate', { method: 'POST', token });
    assert.equal(first.status, 200);
    const second = await api('/api/auth/me/deactivate', { method: 'POST', token });
    assert.equal(second.status, 200);

    assert.ok(await User.exists({ _id: user._id }));
  });
});

describe('Cuenta: eventos y grupos al desactivar', () => {
  before(setupTestApi);
  after(teardownTestApi);
  beforeEach(resetDatabase);

  test('cancela los grupos y eventos futuros propios y avisa a las personas apuntadas', async () => {
    const owner = await createTestUser({ name: 'Organizador' });
    const attendee = await createTestUser({ name: 'Asistente' });
    const other = await createTestUser({ name: 'Otra persona' });

    const ownedGroup = await Group.create(groupData('Grupo del organizador', owner._id));
    const otherGroup = await Group.create(groupData('Grupo ajeno', other._id));
    const ownedEvent = await Event.create(
      eventData('Evento del organizador', ownedGroup._id, owner._id, { status: 'published' }),
    );
    const otherEvent = await Event.create(
      eventData('Evento ajeno', otherGroup._id, other._id, { status: 'published' }),
    );

    await Enrollment.create([
      { event: ownedEvent._id, user: owner._id, status: 'active' },
      { event: ownedEvent._id, user: attendee._id, status: 'active' },
      { event: otherEvent._id, user: attendee._id, status: 'active' },
    ]);

    const token = tokenFor(owner);
    const response = await api('/api/auth/me/deactivate', { method: 'POST', token });
    assert.equal(response.status, 200);

    // Solo se cancelan el grupo y el evento de quien desactiva su cuenta.
    const storedGroup = await Group.findById(ownedGroup._id);
    assert.equal(storedGroup?.status, 'cancelled');
    assert.equal(storedGroup?.cancelledByDeactivation, true);
    assert.equal((await Group.findById(otherGroup._id))?.status, 'active');

    const storedEvent = await Event.findById(ownedEvent._id);
    assert.equal(storedEvent?.status, 'cancelled');
    assert.equal(storedEvent?.cancelledByDeactivation, true);
    assert.equal(storedEvent?.statusBeforeDeactivation, 'published');
    assert.equal((await Event.findById(otherEvent._id))?.status, 'published');

    // La persona apuntada recibe el aviso en su chat.
    const messages = await ChatMessage.find({ sender: owner._id, recipient: attendee._id });
    assert.equal(messages.length, 1);
    assert.match(messages[0]?.content ?? '', /Evento del organizador/);
    assert.ok(
      await ChatConversation.exists({ participants: { $all: [owner._id, attendee._id] } }),
    );

    // El aviso sigue visible aunque el organizador haya desactivado su cuenta.
    const inbox = await api('/api/messages', { token: tokenFor(attendee) });
    assert.equal(inbox.status, 200);
    const conversation = inbox.body.find(
      (item: { otherUser: { id: string } }) => item.otherUser.id === String(owner._id),
    );
    assert.ok(conversation);
    assert.match(conversation.lastMessage.content, /Evento del organizador/);
    assert.equal(conversation.canSend, false);

    // Desactivar de nuevo no duplica la cancelación ni el aviso.
    const second = await api('/api/auth/me/deactivate', { method: 'POST', token });
    assert.equal(second.status, 200);
    assert.equal(
      await ChatMessage.countDocuments({ sender: owner._id, recipient: attendee._id }),
      1,
    );
  });

  test('restaura los grupos y eventos que siguen en plazo y avisa de nuevo', async () => {
    const owner = await createTestUser({ name: 'Organizador' });
    const attendee = await createTestUser({ name: 'Asistente' });

    const group = await Group.create(groupData('Grupo del organizador', owner._id));
    const upcomingEvent = await Event.create(
      eventData('Evento que sigue en plazo', group._id, owner._id, { status: 'published' }),
    );
    const expiredEvent = await Event.create(
      eventData('Evento que deja de estar en plazo', group._id, owner._id, {
        status: 'published',
      }),
    );
    await Enrollment.create([
      { event: upcomingEvent._id, user: owner._id, status: 'active' },
      { event: upcomingEvent._id, user: attendee._id, status: 'active' },
      { event: expiredEvent._id, user: owner._id, status: 'active' },
      { event: expiredEvent._id, user: attendee._id, status: 'active' },
    ]);

    const token = tokenFor(owner);
    await api('/api/auth/me/deactivate', { method: 'POST', token });
    assert.equal((await Event.findById(upcomingEvent._id))?.status, 'cancelled');
    assert.equal((await Event.findById(expiredEvent._id))?.status, 'cancelled');

    // El evento deja de estar en plazo antes de que la cuenta se reactive.
    await Event.updateOne(
      { _id: expiredEvent._id },
      {
        $set: {
          startsAt: new Date('2020-01-10T18:00:00.000Z'),
          endsAt: new Date('2020-01-10T20:00:00.000Z'),
        },
      },
    );

    const response = await api('/api/auth/me/reactivate', { method: 'POST', token });
    assert.equal(response.status, 200);
    assert.equal(response.body.user.deactivatedAt, null);

    // El grupo y el evento que sigue en plazo se restauran.
    assert.equal((await Group.findById(group._id))?.status, 'active');
    assert.equal((await Group.findById(group._id))?.cancelledByDeactivation, false);
    const restored = await Event.findById(upcomingEvent._id);
    assert.equal(restored?.status, 'published');
    assert.equal(restored?.cancelledByDeactivation, false);
    assert.equal(restored?.statusBeforeDeactivation ?? null, null);

    // El evento que ya no está en plazo permanece cancelado.
    const expired = await Event.findById(expiredEvent._id);
    assert.equal(expired?.status, 'cancelled');
    assert.equal(expired?.cancelledByDeactivation, false);

    // Se envía un segundo aviso solo por el evento restaurado.
    const messages = await ChatMessage.find({ sender: owner._id, recipient: attendee._id }).sort({
      createdAt: 1,
    });
    assert.equal(messages.length, 3);
    assert.match(messages[2]?.content ?? '', /Evento que sigue en plazo/);
    assert.match(messages[2]?.content ?? '', /vuelve a estar activo/);

    const inbox = await api('/api/messages', { token: tokenFor(attendee) });
    const conversation = inbox.body.find(
      (item: { otherUser: { id: string } }) => item.otherUser.id === String(owner._id),
    );
    assert.match(conversation.lastMessage.content, /vuelve a estar activo/);
  });
});

describe('Cuenta: eliminación', () => {
  before(setupTestApi);
  after(teardownTestApi);
  beforeEach(resetDatabase);

  test('exige sesión y conserva la cuenta sin token', async () => {
    const user = await createTestUser();
    const response = await api('/api/auth/me', { method: 'DELETE' });

    assert.equal(response.status, 401);
    assert.ok(await User.exists({ _id: user._id }));
  });

  test('borra la cuenta y todo su contenido sin afectar a otras personas', async () => {
    const owner = await createTestUser({ name: 'Owner' });
    const other = await createTestUser({ name: 'Other' });
    const third = await createTestUser({ name: 'Third' });

    const ownedGroup = await Group.create(groupData('Grupo propio', owner._id));
    const otherGroup = await Group.create(groupData('Grupo ajeno', other._id));

    const ownedEvent = await Event.create(
      eventData('Evento propio', ownedGroup._id, owner._id, { status: 'published' }),
    );
    const eventInOtherGroup = await Event.create(
      eventData('Evento propio en grupo ajeno', otherGroup._id, owner._id),
    );
    const otherEvent = await Event.create(
      eventData('Evento ajeno', otherGroup._id, other._id, { status: 'published' }),
    );

    await GroupMembership.create([
      { group: otherGroup._id, user: owner._id },
      { group: ownedGroup._id, user: other._id },
      { group: otherGroup._id, user: other._id },
    ]);
    await Enrollment.create([
      { event: otherEvent._id, user: owner._id },
      { event: ownedEvent._id, user: other._id },
      { event: otherEvent._id, user: other._id },
    ]);

    const ownerConversation = await ChatConversation.create({
      pairKey: 'owner-other',
      participants: [owner._id, other._id],
    });
    const unrelatedConversation = await ChatConversation.create({
      pairKey: 'other-third',
      participants: [other._id, third._id],
    });
    await ChatMessage.create([
      {
        conversation: ownerConversation._id,
        sender: owner._id,
        recipient: other._id,
        content: 'Hola',
      },
      {
        conversation: unrelatedConversation._id,
        sender: other._id,
        recipient: third._id,
        content: 'Hola de nuevo',
      },
    ]);

    const response = await api('/api/auth/me', {
      method: 'DELETE',
      token: tokenFor(owner),
    });
    assert.equal(response.status, 204);

    // La cuenta desaparece y el token deja de ser válido.
    assert.equal(await User.countDocuments({ _id: owner._id }), 0);
    assert.ok(await User.exists({ _id: other._id }));
    assert.equal((await api('/api/auth/me', { token: tokenFor(owner) })).status, 401);

    // Grupos y eventos propios se eliminan.
    assert.equal(await Group.countDocuments({ _id: ownedGroup._id }), 0);
    assert.ok(await Group.exists({ _id: otherGroup._id }));
    assert.equal(
      await Event.countDocuments({ _id: { $in: [ownedEvent._id, eventInOtherGroup._id] } }),
      0,
    );
    assert.ok(await Event.exists({ _id: otherEvent._id }));

    // Membresías y reservas del usuario desaparecen; las ajenas se conservan.
    assert.equal(await GroupMembership.countDocuments({ user: owner._id }), 0);
    assert.equal(await GroupMembership.countDocuments({ group: ownedGroup._id }), 0);
    assert.ok(await GroupMembership.exists({ user: other._id, group: otherGroup._id }));
    assert.equal(await Enrollment.countDocuments({ user: owner._id }), 0);
    assert.equal(await Enrollment.countDocuments({ event: ownedEvent._id }), 0);
    assert.ok(await Enrollment.exists({ user: other._id, event: otherEvent._id }));

    // Los mensajes normales se eliminan; el aviso a las personas apuntadas se conserva.
    assert.equal(await ChatConversation.countDocuments({ _id: ownerConversation._id }), 0);
    assert.ok(await ChatConversation.exists({ _id: unrelatedConversation._id }));
    assert.equal(
      await ChatMessage.countDocuments({
        $or: [{ sender: owner._id }, { recipient: owner._id }],
        kind: 'user',
      }),
      0,
    );
    const cancellationNotice = await ChatMessage.findOne({
      sender: owner._id,
      recipient: other._id,
    });
    assert.ok(cancellationNotice);
    assert.equal(cancellationNotice.kind, 'event-deleted');
    assert.match(cancellationNotice.content, /ha eliminado su cuenta/);
    assert.ok(
      await ChatConversation.exists({ participants: { $all: [owner._id, other._id] } }),
    );
    assert.ok(
      await ChatMessage.exists({
        conversation: unrelatedConversation._id,
        sender: other._id,
        recipient: third._id,
      }),
    );
  });

  test('avisa a las personas apuntadas y el aviso sigue visible tras eliminar la cuenta', async () => {
    const owner = await createTestUser({ name: 'Organizador' });
    const attendee = await createTestUser({ name: 'Asistente' });

    const group = await Group.create(groupData('Grupo a eliminar', owner._id));
    const event = await Event.create(
      eventData('Evento a eliminar', group._id, owner._id, { status: 'published' }),
    );
    await Enrollment.create([
      { event: event._id, user: owner._id, status: 'active' },
      { event: event._id, user: attendee._id, status: 'active' },
    ]);

    const response = await api('/api/auth/me', {
      method: 'DELETE',
      token: tokenFor(owner),
    });
    assert.equal(response.status, 204);

    // Los grupos y eventos del usuario desaparecen de la aplicación.
    assert.equal(await Group.countDocuments({ _id: group._id }), 0);
    assert.equal(await Event.countDocuments({ _id: event._id }), 0);
    const groups = await api('/api/groups');
    assert.equal(
      groups.body.some((item: { _id: string }) => item._id === String(group._id)),
      false,
    );
    const events = await api('/api/events');
    assert.equal(
      events.body.some((item: { _id: string }) => item._id === String(event._id)),
      false,
    );

    // El aviso queda en el chat aunque el organizador ya no exista.
    const notice = await ChatMessage.findOne({ sender: owner._id, recipient: attendee._id });
    assert.ok(notice);
    assert.equal(notice.kind, 'event-deleted');
    assert.match(notice.content, /Evento a eliminar/);

    const inbox = await api('/api/messages', { token: tokenFor(attendee) });
    assert.equal(inbox.status, 200);
    const conversation = inbox.body.find(
      (item: { otherUser: { id: string } }) => item.otherUser.id === String(owner._id),
    );
    assert.ok(conversation);
    assert.equal(conversation.otherUser.name, 'Usuario eliminado');
    assert.equal(conversation.canSend, false);
    assert.match(conversation.lastMessage.content, /ha eliminado su cuenta/);

    const thread = await api(`/api/messages/${conversation.id}`, {
      token: tokenFor(attendee),
    });
    assert.equal(thread.status, 200);
    assert.equal(thread.body.canSend, false);
    assert.equal(thread.body.messages.length, 1);
    assert.match(thread.body.messages[0].content, /Evento a eliminar/);
  });
});
