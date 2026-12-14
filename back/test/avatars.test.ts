import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { AvatarOption } from '../src/models/avatar-option.model.js';
import { User } from '../src/models/user.model.js';
import {
  api,
  createTestUser,
  resetDatabase,
  setupTestApi,
  teardownTestApi,
  tokenFor,
} from './helpers.js';

async function createAvatarOption(overrides: Record<string, unknown> = {}) {
  return AvatarOption.create({
    key: `avatar-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    name: 'Avatar de prueba',
    imageUrl: '/uploads/avatar-options/avatar-de-prueba.svg',
    active: true,
    order: 0,
    ...overrides,
  });
}

describe('Catálogo de avatares', () => {
  before(setupTestApi);
  after(teardownTestApi);
  beforeEach(resetDatabase);

  test('expone solo los avatares activos en el catálogo público', async () => {
    await createAvatarOption({ name: 'Sol', order: 1 });
    await createAvatarOption({ name: 'Oculto', active: false, order: 0 });

    const response = await api('/api/avatars');

    assert.equal(response.status, 200);
    assert.deepEqual(
      response.body.map((item: { name: string }) => item.name),
      ['Sol'],
    );
  });

  test('permite elegir un avatar del catálogo al actualizar el perfil', async () => {
    const option = await createAvatarOption();
    const user = await createTestUser({
      name: 'Ana García',
      location: 'Madrid',
    });

    const response = await api('/api/auth/me', {
      method: 'PATCH',
      token: tokenFor(user),
      body: { name: 'Ana García', location: 'Madrid', avatarOptionId: String(option._id) },
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.avatarUrl, option.imageUrl);
    const stored = await User.findById(user._id);
    assert.equal(stored?.avatarUrl, option.imageUrl);
  });

  test('rechaza avatares inexistentes o inactivos', async () => {
    const hidden = await createAvatarOption({ active: false });
    const user = await createTestUser();

    const missing = await api('/api/auth/me', {
      method: 'PATCH',
      token: tokenFor(user),
      body: { name: user.name, location: '', avatarOptionId: '507f1f77bcf86cd799439011' },
    });
    const inactive = await api('/api/auth/me', {
      method: 'PATCH',
      token: tokenFor(user),
      body: { name: user.name, location: '', avatarOptionId: String(hidden._id) },
    });

    assert.equal(missing.status, 400);
    assert.equal(inactive.status, 400);
  });

  test('los administradores pueden añadir y eliminar avatares', async () => {
    const admin = await createTestUser({ role: 'admin', superusuario: true });
    const token = tokenFor(admin);
    const form = new FormData();
    form.append('name', 'Exploradora');
    form.append(
      'avatar',
      new File([Buffer.from('fake-image')], 'avatar.png', { type: 'image/png' }),
    );

    const created = await api('/api/admin/avatars', { method: 'POST', token, form });
    assert.equal(created.status, 201);
    assert.equal(created.body.name, 'Exploradora');
    assert.match(created.body.imageUrl, /^\/uploads\/avatar-options\/[A-Za-z0-9-]+\.png$/);

    const filename = String(created.body.imageUrl).split('/').pop() ?? '';
    const filePath = resolve(process.cwd(), 'uploads', 'avatar-options', filename);
    assert.equal(existsSync(filePath), true);

    const user = await createTestUser({ avatarUrl: created.body.imageUrl });
    const deleted = await api(`/api/admin/avatars/${created.body._id}`, {
      method: 'DELETE',
      token,
    });

    assert.equal(deleted.status, 204);
    assert.equal(existsSync(filePath), false);
    assert.equal((await User.findById(user._id))?.avatarUrl, '');
  });

  test('solo los administradores gestionan el catálogo y los predeterminados no se eliminan', async () => {
    const user = await createTestUser();

    assert.equal((await api('/api/admin/avatars', { token: tokenFor(user) })).status, 403);

    const defaultOption = await createAvatarOption({
      key: 'default-sol',
      name: 'Sol',
      imageUrl: '/uploads/avatar-options/default-sol.svg',
    });
    const admin = await createTestUser({ role: 'admin', superusuario: true });
    const response = await api(`/api/admin/avatars/${String(defaultOption._id)}`, {
      method: 'DELETE',
      token: tokenFor(admin),
    });

    assert.equal(response.status, 400);
    assert.ok(await AvatarOption.exists({ _id: defaultOption._id }));
  });
});
