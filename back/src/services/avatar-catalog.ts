import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { AvatarOption } from '../models/avatar-option.model.js';
import { DEFAULT_AVATARS } from './avatar-defaults.js';

export const AVATAR_OPTIONS_PREFIX = '/uploads/avatar-options/';

export function avatarOptionsDirectory(): string {
  return resolve(process.cwd(), 'uploads', 'avatar-options');
}

export function isDefaultAvatarOption(key: string): boolean {
  return key.startsWith('default-');
}

export async function ensureAvatarCatalog(): Promise<void> {
  const directory = avatarOptionsDirectory();
  await mkdir(directory, { recursive: true });

  for (const [index, avatar] of DEFAULT_AVATARS.entries()) {
    await writeFile(join(directory, avatar.filename), avatar.svg, 'utf8');
    await AvatarOption.updateOne(
      { key: avatar.key },
      {
        $setOnInsert: {
          name: avatar.name,
          imageUrl: `${AVATAR_OPTIONS_PREFIX}${avatar.filename}`,
          active: true,
          order: index,
        },
      },
      { upsert: true },
    );
  }
}

export async function deleteAvatarOptionFile(imageUrl: string): Promise<void> {
  if (!imageUrl.startsWith(AVATAR_OPTIONS_PREFIX)) return;
  const filename = imageUrl.slice(AVATAR_OPTIONS_PREFIX.length);
  if (!/^[A-Za-z0-9-]+\.[A-Za-z0-9]+$/.test(filename)) return;
  try {
    await unlink(join(avatarOptionsDirectory(), filename));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('No se pudo eliminar el avatar:', error);
    }
  }
}
