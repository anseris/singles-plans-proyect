import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { avatarFileName } from '../middleware/upload.middleware.js';
import { AvatarOption } from '../models/avatar-option.model.js';
import { User } from '../models/user.model.js';
import {
  AVATAR_OPTIONS_PREFIX,
  avatarOptionsDirectory,
  deleteAvatarOptionFile,
  isDefaultAvatarOption,
} from '../services/avatar-catalog.js';

interface AvatarOptionShape {
  _id: unknown;
  name: string;
  imageUrl: string;
  key: string;
}

function avatarOptionPayload(option: AvatarOptionShape) {
  return {
    _id: String(option._id),
    name: option.name,
    imageUrl: option.imageUrl,
    key: option.key,
  };
}

export async function listAvatarOptions(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const options = await AvatarOption.find({ active: true })
      .sort({ order: 1, createdAt: 1 })
      .select('name imageUrl key')
      .lean();
    res.json(options.map(avatarOptionPayload));
  } catch (error) {
    next(error);
  }
}

export async function listAdminAvatarOptions(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const options = await AvatarOption.find()
      .sort({ order: 1, createdAt: 1 })
      .select('name imageUrl key')
      .lean();
    res.json(options.map(avatarOptionPayload));
  } catch (error) {
    next(error);
  }
}

export async function createAvatarOption(
  req: Request & { file?: Express.Multer.File },
  res: Response,
  next: NextFunction,
): Promise<void> {
  let imageUrl = '';
  try {
    const name = typeof req.body['name'] === 'string' ? req.body['name'].trim() : '';
    if (!name || name.length > 60) {
      res.status(400).json({ message: 'El nombre del avatar debe tener entre 1 y 60 caracteres.' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ message: 'Selecciona la imagen del avatar.' });
      return;
    }

    const directory = avatarOptionsDirectory();
    await mkdir(directory, { recursive: true });
    const filename = avatarFileName(req.file.mimetype);
    await writeFile(join(directory, filename), req.file.buffer);
    imageUrl = `${AVATAR_OPTIONS_PREFIX}${filename}`;

    const last = await AvatarOption.findOne().sort({ order: -1 }).select('order').lean();
    const option = await AvatarOption.create({
      name,
      key: filename,
      imageUrl,
      active: true,
      order: (last?.order ?? -1) + 1,
    });
    res.status(201).json(avatarOptionPayload(option));
  } catch (error) {
    if (imageUrl) await deleteAvatarOptionFile(imageUrl);
    next(error);
  }
}

export async function deleteAvatarOption(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = req.params['id'];
    if (!id || !mongoose.isValidObjectId(id)) {
      res.status(400).json({ message: 'El avatar indicado no es válido.' });
      return;
    }

    const option = await AvatarOption.findById(id);
    if (!option) {
      res.status(404).json({ message: 'El avatar ya no existe.' });
      return;
    }
    if (isDefaultAvatarOption(option.key)) {
      res.status(400).json({ message: 'Los avatares predeterminados no se pueden eliminar.' });
      return;
    }

    const imageUrl = option.imageUrl;
    await User.updateMany({ avatarUrl: imageUrl }, { $set: { avatarUrl: '' } });
    await option.deleteOne();
    await deleteAvatarOptionFile(imageUrl);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}
