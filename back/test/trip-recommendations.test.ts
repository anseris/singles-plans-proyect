import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import nodemailer from 'nodemailer';
import { api, createTestUser, resetDatabase, setupTestApi, teardownTestApi, tokenFor } from './helpers.js';
import { Event } from '../src/models/event.model.js';
import { Enrollment } from '../src/models/enrollment.model.js';
import { Group } from '../src/models/group.model.js';
import { GroupMembership } from '../src/models/group-membership.model.js';
import { Trip } from '../src/models/trip.model.js';
import { TripBooking } from '../src/models/trip-booking.model.js';

describe('PL-045 recomendaciones de viajes e interés', () => {
  before(setupTestApi);
  beforeEach(resetDatabase);
  after(teardownTestApi);

  test('recomienda escapadas a miembros de grupo activo por interés coincidente y mide conversiones', async (t) => {
    const previous = process.env;
    process.env = { ...previous, SMTP_HOST: 'test.invalid', SMTP_PORT: '587', SMTP_USER: 'test', SMTP_PASSWORD: 'simulada', SMTP_FROM: 'test@example.test' };
    t.after(() => { process.env = previous; });
    const sent: unknown[] = [];
    t.mock.method(nodemailer, 'createTransport', () => ({
      async sendMail(mail: unknown) { sent.push(mail); },
    }));

    const admin = await createTestUser({ role: 'admin', name: 'Admin Prueba' });
    const member = await createTestUser({ name: 'Miembro Prueba' });
    const outsider = await createTestUser({ name: 'Sin Grupo' });
    const adminToken = tokenFor(admin);
    const memberToken = tokenFor(member);
    const outsiderToken = tokenFor(outsider);

    const group = await Group.create({
      name: 'Grupo Senderismo Prueba',
      description: 'Grupo de prueba',
      location: 'Madrid',
      imageUrl: '',
      interests: ['Senderismo', 'Naturaleza'],
      createdBy: admin._id,
      status: 'active',
      plan: 'standard',
    });
    await GroupMembership.create({ group: group._id, user: member._id, status: 'active' });

    const now = Date.now();
    const matchingTrip = await Trip.create({
      title: 'Escapada Sierra Prueba',
      description: 'Viaje de prueba',
      category: 'aventura',
      destination: 'Sierra de prueba',
      interests: ['senderismo', 'playa'],
      startsAt: new Date(now + 5 * 86400000),
      endsAt: new Date(now + 7 * 86400000),
      days: 2,
      price: 120,
      capacity: 10,
      createdBy: admin._id,
    });
    await Trip.create({
      title: 'Escapada Sin Match',
      description: 'Otro viaje',
      category: 'cultura',
      destination: 'Ciudad de prueba',
      interests: ['museos'],
      startsAt: new Date(now + 6 * 86400000),
      endsAt: new Date(now + 8 * 86400000),
      days: 2,
      price: 90,
      capacity: 10,
      createdBy: admin._id,
    });

    const recommended = await api('/api/trips/recommended', { token: memberToken });
    assert.equal(recommended.status, 200);
    assert.equal(recommended.body.length, 1);
    assert.equal(String(recommended.body[0]._id), String(matchingTrip._id));
    assert.deepEqual(recommended.body[0].matchedInterests, ['senderismo']);
    assert.equal(recommended.body[0].interested, false);

    const noGroup = await api('/api/trips/recommended', { token: outsiderToken });
    assert.equal(noGroup.status, 200);
    assert.deepEqual(noGroup.body, []);

    const express = await api(`/api/trips/${matchingTrip._id}/interest`, { method: 'POST', token: memberToken });
    assert.equal(express.status, 204);
    const expressAgain = await api(`/api/trips/${matchingTrip._id}/interest`, { method: 'POST', token: memberToken });
    assert.equal(expressAgain.status, 204);

    const myInterests = await api('/api/trips/interests', { token: memberToken });
    assert.equal(myInterests.status, 200);
    assert.deepEqual(myInterests.body, [String(matchingTrip._id)]);

    const recommendedAfter = await api('/api/trips/recommended', { token: memberToken });
    assert.equal(recommendedAfter.body[0].interested, true);

    // La señal de interés no envía correos ni notificaciones.
    assert.deepEqual(sent, []);

    // Conversión: interesado + reserva activa/pre_reserved.
    await TripBooking.create({
      trip: matchingTrip._id,
      user: member._id,
      status: 'pre_reserved',
      paymentMethod: 'form',
      personalData: {
        fullName: 'Miembro Prueba',
        email: 'miembro@test.local',
        phone: '600000000',
        documentId: 'X0000000A',
        birthDate: new Date('1990-01-01'),
      },
      basePrice: 120,
      insuranceTotal: 0,
      busTotal: 0,
      roomTotal: 0,
      totalPrice: 120,
      acceptedTerms: true,
    });

    const conversions = await api('/api/admin/trips/conversions', { token: adminToken });
    assert.equal(conversions.status, 200);
    const row = conversions.body.find((item: { _id: string }) => item._id === String(matchingTrip._id));
    assert.ok(row);
    assert.equal(row.interestedCount, 1);
    assert.equal(row.bookedCount, 1);
    assert.equal(row.convertedCount, 1);

    const remove = await api(`/api/trips/${matchingTrip._id}/interest`, { method: 'DELETE', token: memberToken });
    assert.equal(remove.status, 204);
    const removeAgain = await api(`/api/trips/${matchingTrip._id}/interest`, { method: 'DELETE', token: memberToken });
    assert.equal(removeAgain.status, 204);
    const myInterestsAfter = await api('/api/trips/interests', { token: memberToken });
    assert.deepEqual(myInterestsAfter.body, []);
    assert.deepEqual(sent, []);
  });

  test('el interés exige sesión y no aplica a viajes inexistentes o pasados', async () => {
    const admin = await createTestUser({ role: 'admin', name: 'Admin Prueba' });
    const user = await createTestUser({ name: 'Usuario Prueba' });
    const token = tokenFor(user);

    const pastTrip = await Trip.create({
      title: 'Viaje pasado',
      description: 'Pasado',
      category: 'aventura',
      destination: 'Destino',
      interests: ['senderismo'],
      startsAt: new Date(Date.now() - 5 * 86400000),
      endsAt: new Date(Date.now() - 3 * 86400000),
      days: 2,
      price: 50,
      capacity: 10,
      createdBy: admin._id,
    });

    assert.equal((await api(`/api/trips/${pastTrip._id}/interest`, { method: 'POST' })).status, 401);
    assert.equal((await api(`/api/trips/${pastTrip._id}/interest`, { method: 'POST', token })).status, 409);
    assert.equal((await api('/api/trips/000000000000000000000000/interest', { method: 'POST', token })).status, 404);
    assert.equal((await api('/api/trips/no-id/interest', { method: 'POST', token })).status, 404);
  });
});
