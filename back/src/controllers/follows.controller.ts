import type { Response } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Follow } from '../models/follow.model.js';
import { User } from '../models/user.model.js';
import { getBlockedUserIdsForViewer, isBlockedBetween } from '../services/user-blocks.js';
import { sendUserNotificationEmailSafe } from '../services/user-notification-email.js';

export async function listFollows(req: AuthenticatedRequest, res: Response) {
  const me = req.auth!.userId;
  if (!await User.exists({ _id: me, deactivatedAt: null })) {
    res.status(403).json({ message: 'Cuenta no disponible.' });
    return;
  }
  const [blocked, rows] = await Promise.all([
    getBlockedUserIdsForViewer(me),
    Follow.find({ $or: [{ follower: me }, { followed: me }] })
      .select('follower followed status createdAt').sort({ createdAt: -1, _id: -1 }).lean(),
  ]);
  const relations = rows.map(row => {
    const sent = String(row.follower) === me;
    return {
      id: row._id, sent, status: row.status, createdAt: row.createdAt,
      userId: String(sent ? row.followed : row.follower),
    };
  });
  const ids = relations.map(row => row.userId).filter(id => !blocked.has(id));
  const people = await User.find({ _id: { $in: ids }, deactivatedAt: null })
    .select('name avatarUrl').lean();
  const byId = new Map(people.map(person => [String(person._id), person]));
  res.json(relations.flatMap(row => {
    const person = byId.get(row.userId);
    return person ? [{ ...row, name: person.name, avatarUrl: person.avatarUrl ?? '' }] : [];
  }));
}

export async function removeFollow(req: AuthenticatedRequest, res: Response) {
  const me = req.auth!.userId;
  const id = req.params['id'];
  const status = req.query['status'];
  if (typeof id !== 'string' || !isObjectIdOrHexString(id) ||
      (status !== 'pending' && status !== 'accepted')) {
    res.status(400).json({ message: 'Seguimiento no válido.' });
    return;
  }
  const result = await Follow.deleteOne({
    _id: id, status,
    ...(status === 'pending' ? { follower: me } : { $or: [{ follower: me }, { followed: me }] }),
  });
  if (!result.deletedCount) {
    res.status(404).json({ message: 'El seguimiento ha cambiado o ya no está disponible.' });
    return;
  }
  res.status(204).end();
}

export async function requestFollow(req: AuthenticatedRequest, res: Response) {
  const follower = req.auth!.userId;
  const followed = req.params['id'];
  if (typeof followed !== 'string' || !isObjectIdOrHexString(followed) ||
      followed.toLowerCase() === follower) {
    res.status(400).json({ message: 'Solicitud de seguimiento no válida.' });
    return;
  }
  const [sender, recipient, blocked] = await Promise.all([
    User.findOne({ _id: follower, deactivatedAt: null }).select('name'),
    User.findOne({ _id: followed, deactivatedAt: null }).select('email'),
    isBlockedBetween(follower, followed),
  ]);
  if (!sender || !recipient || blocked) {
    res.status(403).json({ message: 'No puedes seguir a esta persona.' });
    return;
  }
  try {
    await Follow.create({ follower, followed });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    res.status(409).json({ message: 'Ya sigues a esta persona o tienes una solicitud pendiente.' });
    return;
  }
  void sendUserNotificationEmailSafe({
    to: recipient.email, subject: 'Solicitud de seguimiento en Plandeando',
    title: 'Solicitud de seguimiento',
    message: `${sender.name} solicita seguirte. Abre la campana de Plandeando para aceptar o denegar la solicitud. Si aceptas, recibirá avisos cuando te apuntes a eventos o viajes.`,
    actionPath: '/seguidos/recibidas',
    actionLabel: 'Ver solicitudes recibidas',
  });
  res.status(201).json({ status: 'pending' });
}

export async function decideFollow(req: AuthenticatedRequest, res: Response) {
  const followed = req.auth!.userId;
  const id = req.params['id'];
  const action = req.body?.action;
  if (typeof id !== 'string' || !isObjectIdOrHexString(id) ||
      (action !== 'accept' && action !== 'deny')) {
    res.status(400).json({ message: 'Decisión no válida.' });
    return;
  }
  const filter = { _id: id, followed, status: 'pending' as const };
  const row = await Follow.findOne(filter).select('follower');
  if (!row || await isBlockedBetween(followed, String(row.follower)) ||
      await User.countDocuments({ _id: { $in: [followed, row.follower] }, deactivatedAt: null }) !== 2) {
    res.status(404).json({ message: 'La solicitud ya no está disponible.' });
    return;
  }
  const changed = action === 'accept'
    ? await Follow.findOneAndUpdate(filter, { $set: { status: 'accepted' } })
    : await Follow.findOneAndDelete(filter);
  if (!changed) {
    res.status(409).json({ message: 'La solicitud ya se ha resuelto.' });
    return;
  }
  res.json({ ok: true });
}
