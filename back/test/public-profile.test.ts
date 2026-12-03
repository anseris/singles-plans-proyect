import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Group } from '../src/models/group.model.js';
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
  after(teardownTestApi);
  beforeEach(resetDatabase);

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
