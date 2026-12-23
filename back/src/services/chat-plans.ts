import type { Response } from 'express';
import type { Types } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Event } from '../models/event.model.js';
import { Trip } from '../models/trip.model.js';
import { SpontaneousPlan } from '../models/spontaneous-plan.model.js';
import { User } from '../models/user.model.js';
import { published } from './trip-departures.js';
import { getBlockedUserIdsForViewer } from './user-blocks.js';

type Reference = { sender: Types.ObjectId; planRef?: string | null };
type Preview = { kind: 'event' | 'trip' | 'spontaneous'; id: string; title: string; startsAt: Date };
const reference = /^(event|trip|spontaneous):[a-f0-9]{24}$/;
const unavailable = 'El plan ya no está disponible.';

// Solo proyectamos los campos públicos. La misma consulta sirve al selector y al historial.
async function catalog(user: string, keys?: Set<string>, query = '') {
  const [account, blocked] = await Promise.all([
    User.findOne({ _id: user, deactivatedAt: null })
      .select(keys ? '_id' : 'favoriteEvents +favoriteTrips').lean(),
    getBlockedUserIdsForViewer(user),
  ]);
  const items = new Map<string, Preview>();
  const favorites = new Set<string>();
  if (!account) return { items, favorites, blocked };
  if (!keys) {
    for (const id of account.favoriteEvents ?? []) favorites.add('event:' + id);
    for (const id of account.favoriteTrips ?? []) favorites.add('trip:' + id);
  }
  const now = new Date();
  const ids = (kind: string, set: Set<string>) => [...set]
    .filter(k => k.startsWith(kind + ':')).map(k => k.split(':')[1]);
  const filter = (kind: string) => ({
    createdBy: { $nin: [...blocked] },
    ...(keys ? { _id: { $in: ids(kind, keys) } } : {}),
  });
  const title = query ? { $regex: query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } : undefined;
  const events = { ...filter('event'), status: 'published' as const, startsAt: { $gt: now }, ...(title && { title }) };
  const trips = { ...filter('trip'), ...published, operation: { $ne: 'cancelled' as const }, startsAt: { $gt: now }, ...(title && { title }) };
  const fields = 'title startsAt createdBy';
  const limit = keys ? 0 : 25;
  const [eventRows, tripRows, quick, favoriteEvents, favoriteTrips] = await Promise.all([
    Event.find(events).select(fields).sort({ startsAt: 1 }).limit(limit).lean(),
    Trip.find(trips).select(fields).sort({ startsAt: 1 }).limit(limit).lean(),
    SpontaneousPlan.find({ ...filter('spontaneous'), status: 'active', expiresAt: { $gt: now },
      ...(title && { activity: title }) }).select('activity startsAt createdBy').sort({ startsAt: 1 }).limit(limit).lean(),
    favorites.size ? Event.find({ ...events, _id: { $in: ids('event', favorites) } }).select(fields).lean() : [],
    favorites.size ? Trip.find({ ...trips, _id: { $in: ids('trip', favorites) } }).select(fields).lean() : [],
  ]);
  const rows = [
    ...[...eventRows, ...favoriteEvents].map(p => ({ ...p, kind: 'event' as const })),
    ...[...tripRows, ...favoriteTrips].map(p => ({ ...p, kind: 'trip' as const })),
    ...quick.map(p => ({ ...p, title: p.activity, kind: 'spontaneous' as const })),
  ];
  const authors = await User.distinct('_id', { _id: { $in: rows.map(p => p.createdBy) }, deactivatedAt: null });
  const active = new Set(authors.map(String));
  for (const row of rows) {
    if (!active.has(String(row.createdBy))) continue;
    const id = String(row._id);
    items.set(row.kind + ':' + id, { kind: row.kind, id, title: row.title, startsAt: row.startsAt });
  }
  return { items, favorites, blocked };
}

export async function planOptions(req: AuthenticatedRequest, res: Response) {
  const q = req.query['q'] ?? '';
  if (typeof q !== 'string' || q.length > 100) return res.status(400).json({ message: 'Búsqueda no válida.' });
  const { items, favorites } = await catalog(req.auth!.userId, undefined, q.trim());
  return res.json([...items].map(([key, p]) => ({ ...p, favorite: favorites.has(key) }))
    .sort((a,b) => Number(b.favorite) - Number(a.favorite) || +a.startsAt - +b.startsAt));
}

export async function messageInput(req: AuthenticatedRequest, res: Response) {
  const body = req.body ?? {};
  if (body.kind === 'plan' || body.planRef !== undefined) {
    const key = body.planRef;
    if (body.kind !== 'plan' || typeof key !== 'string' || !reference.test(key) ||
        Object.keys(body).some(k => !['kind','planRef','replyTo'].includes(k))) {
      res.status(400).json({ message: 'Referencia de plan no válida.' });
      return null;
    }
    const plan = (await catalog(req.auth!.userId, new Set([key]))).items.get(key);
    if (!plan) {
      res.status(422).json({ message: unavailable });
      return null;
    }
    return { fields: { content: 'Plan compartido', kind: 'plan' as const, planRef: key },
      preview: { kind: 'plan' as const, plan } };
  }
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  if (!content || content.length > 2000 || (body.kind !== undefined && body.kind !== 'user')) {
    res.status(400).json({ message: 'El mensaje debe tener entre 1 y 2000 caracteres.' });
    return null;
  }
  return { fields: { content }, preview: {} };
}

export async function planPreviews(user: string, messages: Reference[]) {
  const refs = messages.filter(m => m.planRef && reference.test(m.planRef));
  if (!refs.length) return (_message: Reference) => ({});
  const [{ items, blocked }, senders] = await Promise.all([
    catalog(user, new Set(refs.map(m => m.planRef!))),
    User.distinct('_id', { _id: { $in: refs.map(m => m.sender) }, deactivatedAt: null }),
  ]);
  const active = new Set(senders.map(String));
  return (m: Reference) => m.planRef ? {
    kind: 'plan',
    plan: active.has(String(m.sender)) && !blocked.has(String(m.sender)) ? items.get(m.planRef) ?? null : null,
  } : {};
}
