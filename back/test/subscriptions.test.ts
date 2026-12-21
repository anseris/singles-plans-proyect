import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { ChatMessage } from '../src/models/chat-message.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Event } from '../src/models/event.model.js';
import { Group } from '../src/models/group.model.js';
import { GroupMembership } from '../src/models/group-membership.model.js';
import { lastDayOfMonth } from '../src/services/subscriptions.js';
import {
  api,
  createTestUser,
  resetDatabase,
  setupTestApi,
  teardownTestApi,
  tokenFor,
} from './helpers.js';

function groupData(name: string, createdBy: unknown, plan: 'standard' | 'pro' = 'standard') {
  return { name, description: `Descripción de ${name}`, plan, createdBy };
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

describe('Suscripciones de organizador', () => {
  before(setupTestApi);
  after(teardownTestApi);
  beforeEach(resetDatabase);

  test('el resumen y la simulación Pro respetan la cuota y el periodo del grupo', async () => {
    const owner = await createTestUser();
    for (const period of ['semiannual', 'annual'] as const) {
      await Group.create({ ...groupData(period, owner._id, 'pro'), proBillingPeriod: period });
    }
    const { body } = await api('/api/subscriptions', { token: tokenFor(owner) });
    for (const subscription of body.subscriptions) {
      const annual = subscription.groupName === 'annual';
      assert.equal(subscription.proBillingPeriod, subscription.groupName);
      assert.equal(subscription.price, annual ? 10 : 12);
      const charges = body.paymentsMade.filter((row: { groupName: string }) =>
        row.groupName === subscription.groupName);
      assert.equal(charges.length, 1);
      assert.equal(charges[0].amount, annual ? 120 : 72);
    }
  });

  test('muestra el plan elegido y el grupo asociado', async () => {
    const owner = await createTestUser({ name: 'Organizador' });
    const group = await Group.create(groupData('Grupo Pro', owner._id, 'pro'));

    const response = await api('/api/subscriptions', { token: tokenFor(owner) });
    assert.equal(response.status, 200);

    const subscription = response.body.subscriptions.find(
      (item: { groupId: string }) => item.groupId === String(group._id),
    );
    assert.ok(subscription);
    assert.equal(subscription.groupName, 'Grupo Pro');
    assert.equal(subscription.plan, 'pro');
    assert.equal(subscription.planLabel, 'Pro');
    assert.equal(subscription.billingCycle, 'month');
    assert.equal(subscription.status, 'active');
  });

  test('programa la baja para el último día del mes sin borrar el grupo todavía', async () => {
    const owner = await createTestUser();
    const group = await Group.create(groupData('Grupo a cancelar', owner._id));

    const response = await api(`/api/subscriptions/${String(group._id)}/cancel`, {
      method: 'POST',
      token: tokenFor(owner),
    });
    assert.equal(response.status, 200);
    assert.ok(response.body.cancelAt);
    assert.match(response.body.message, /Grupo a cancelar/);

    const cancelAt = new Date(response.body.cancelAt);
    assert.equal(cancelAt.getTime(), lastDayOfMonth().getTime());

    const stored = await Group.findById(group._id);
    assert.ok(stored);
    assert.equal(stored.status, 'active');
    assert.equal(stored.subscriptionCancelAt?.getTime(), cancelAt.getTime());

    const overview = await api('/api/subscriptions', { token: tokenFor(owner) });
    const subscription = overview.body.subscriptions.find(
      (item: { groupId: string }) => item.groupId === String(group._id),
    );
    assert.equal(subscription.status, 'cancelling');
    assert.equal(subscription.cancelAt, response.body.cancelAt);
  });

  test('elimina el grupo, sus eventos, reservas y membresías al vencer la baja', async () => {
    const owner = await createTestUser();
    const attendee = await createTestUser();
    const group = await Group.create(groupData('Grupo que vence', owner._id));
    const event = await Event.create(
      eventData('Evento del grupo que vence', group._id, owner._id, { status: 'published' }),
    );
    await Enrollment.create({ event: event._id, user: attendee._id, status: 'active' });
    await GroupMembership.create({ group: group._id, user: attendee._id });
    await Group.updateOne(
      { _id: group._id },
      { $set: { subscriptionCancelAt: new Date(Date.now() - 60_000) } },
    );

    const response = await api('/api/groups');
    assert.equal(response.status, 200);
    assert.equal(
      response.body.some((item: { _id: string }) => item._id === String(group._id)),
      false,
    );

    assert.equal(await Group.countDocuments({ _id: group._id }), 0);
    assert.equal(await Event.countDocuments({ _id: event._id }), 0);
    assert.equal(await Enrollment.countDocuments({ event: event._id }), 0);
    assert.equal(await GroupMembership.countDocuments({ group: group._id }), 0);
  });

  test('cambia de plan y anula una baja ya programada', async () => {
    const owner = await createTestUser();
    const group = await Group.create(groupData('Grupo que cambia', owner._id, 'standard'));
    await Group.updateOne(
      { _id: group._id },
      { $set: { subscriptionCancelAt: new Date(Date.now() + 86_400_000) } },
    );

    const response = await api(`/api/subscriptions/${String(group._id)}`, {
      method: 'PATCH',
      token: tokenFor(owner),
      body: { plan: 'pro' },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.plan, 'pro');
    assert.match(response.body.message, /se ha cancelado la baja programada/);

    const stored = await Group.findById(group._id);
    assert.equal(stored?.plan, 'pro');
    assert.equal(stored?.subscriptionCancelAt, null);
  });

  test('rechaza planes no válidos y suscripciones ajenas', async () => {
    const owner = await createTestUser();
    const other = await createTestUser();
    const group = await Group.create(groupData('Grupo privado', owner._id));

    const invalidPlan = await api(`/api/subscriptions/${String(group._id)}`, {
      method: 'PATCH',
      token: tokenFor(owner),
      body: { plan: 'premium' },
    });
    assert.equal(invalidPlan.status, 400);

    const otherUser = await api(`/api/subscriptions/${String(group._id)}/cancel`, {
      method: 'POST',
      token: tokenFor(other),
    });
    assert.equal(otherUser.status, 404);

    const anonymous = await api('/api/subscriptions');
    assert.equal(anonymous.status, 401);
  });

  test('simula los pagos realizados por el plan y los ingresos por reservas', async () => {
    const owner = await createTestUser();
    const attendee = await createTestUser();
    const group = await Group.create(groupData('Grupo con pagos', owner._id, 'standard'));

    for (let index = 1; index <= 4; index += 1) {
      await Event.create(
        eventData(`Evento ${index}`, group._id, owner._id, { status: 'published' }),
      );
    }
    const paidEvent = await Event.create(
      eventData('Evento de pago', group._id, owner._id, {
        status: 'published',
        price: 20,
      }),
    );
    await Enrollment.create({ event: paidEvent._id, user: attendee._id, status: 'active' });

    const response = await api('/api/subscriptions', { token: tokenFor(owner) });
    assert.equal(response.status, 200);
    assert.ok(Array.isArray(response.body.paymentMethods));
    assert.ok(response.body.paymentMethods.length > 0);

    assert.equal(response.body.paymentsMade.length, 2);
    assert.ok(
      response.body.paymentsMade.every(
        (payment: { concept: string; status: string }) =>
          payment.status === 'paid' && payment.concept.includes('Grupo con pagos'),
      ),
    );

    const received = response.body.paymentsReceived.find(
      (payment: { concept: string }) => payment.concept.includes('Evento de pago'),
    );
    assert.ok(received);
    assert.equal(received.amount, 20);

    const path = '/api/admin/payments/events';
    assert.equal((await api(path)).status, 401);
    assert.equal((await api(path, { token: tokenFor(owner) })).status, 403);
    const token = tokenFor(await createTestUser({ role: 'admin' }));
    const history = await api(path, { token });
    assert.equal(history.status, 200);
    assert.equal(history.body.total, 2);
    assert.equal(history.body.items[0].method, 'estimated');
    assert.equal(history.body.items[0].amount, 2);
    await Event.updateOne({ _id: paidEvent._id }, { simulatedCreationFee: 4 });
    const updated = await api(path, { token });
    assert.equal(updated.body.items[0].amount, 4);
    assert.equal(updated.body.items[0].method, 'simulated_card');
    const action = (action: string) => api(path + '/' + paidEvent._id, {
      method: 'POST', token, body: { action, date: updated.body.items[0].date },
    });
    assert.equal((await action('check')).status, 200);
    const chat = await action('chat');
    assert.equal(chat.status, 200);
    assert.equal(await ChatMessage.countDocuments({ conversation: chat.body.id }), 0);
    const receipts = await api('/api/receipts', { token: tokenFor(owner) });
    assert.equal(receipts.body[0].eventId, String(paidEvent._id));
    assert.equal((await action('cancel')).status, 200);
    assert.equal((await api('/api/receipts', { token: tokenFor(owner) })).body[0].cancelled, true);
    assert.equal((await Event.findById(paidEvent._id))?.status, 'published');
    owner.contactPermission = 'nadie';
    await owner.save();
    assert.equal((await action('chat')).status, 200);
    assert.equal((await api('/api/messages/' + chat.body.id, { token })).body.canSend, true);
    assert.equal((await api(path + '?page=0', { token })).status, 400);
    assert.equal(received.status, 'received');

    const period = await api('/api/subscriptions', { token: tokenFor(owner) });
    assert.deepEqual(period.body.paymentsMade, response.body.paymentsMade);
  });
});
