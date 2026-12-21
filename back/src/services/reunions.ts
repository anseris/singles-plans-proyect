import { Types } from 'mongoose';
import { Event } from '../models/event.model.js';
import { User } from '../models/user.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { getBlockedUserIdsForViewer } from './user-blocks.js';

export async function reunionOptions(source: unknown, actor: string, admin: boolean) {
  if (source === undefined) return {};
  if (typeof source !== 'string' || !Types.ObjectId.isValid(source)) return null;
  const original = await Event.exists({
    _id: source, status: 'published', endsAt: { $lte: new Date() },
    ...(!admin && { createdBy: actor }),
  });
  if (!original || !await User.exists({ _id: actor, deactivatedAt: null })) return null;
  return { reunionOf: original._id };
}

const optedIn = { status: 'active', checkedIn: true, reunionOptIn: true } as const;

export async function reunionRecipients(source: Types.ObjectId, actor: string) {
  const [original, creator, blocked, users] = await Promise.all([
    Event.exists({ _id: source, status: 'published', endsAt: { $lte: new Date() } }),
    User.exists({ _id: actor, deactivatedAt: null }),
    getBlockedUserIdsForViewer(actor),
    Enrollment.distinct('user', { event: source, ...optedIn }),
  ]);
  if (!original || !creator) return [];
  blocked.add(actor);
  const active = await User.find({
    _id: { $in: users.filter(id => !blocked.has(String(id))) }, deactivatedAt: null,
  }).select('_id').lean();
  return active.map(user => user._id);
}

export async function reunionNotices(user: string) {
  const rows = await Event.find({
    reunionUnreadBy: user, status: 'published', startsAt: { $gt: new Date() },
  }).select('title createdBy +reunionOf').lean();
  if (!rows.length) return [];
  const sources = rows.flatMap(row => row.reunionOf ? [row.reunionOf] : []);
  const [active, blocked, originals, allowed, creators] = await Promise.all([
    User.exists({ _id: user, deactivatedAt: null }),
    getBlockedUserIdsForViewer(user),
    Event.find({ _id: { $in: sources }, status: 'published', endsAt: { $lte: new Date() } }).select('title').lean(),
    Enrollment.distinct('event', { event: { $in: sources }, user, ...optedIn }),
    User.distinct('_id', { _id: { $in: rows.map(row => row.createdBy) }, deactivatedAt: null }),
  ]);
  if (!active) return [];
  const titles = new Map(originals.map(event => [String(event._id), event.title]));
  const consent = new Set(allowed.map(String));
  const senders = new Set(creators.map(String));
  return rows.flatMap(row => {
    const source = String(row.reunionOf);
    const actor = String(row.createdBy);
    if (!titles.has(source) || !consent.has(source) || !senders.has(actor) || blocked.has(actor)) return [];
    return [{
      id: row._id, eventId: row._id, read: false, title: 'Nueva quedada · ' + row.title,
      message: 'Te invitan a una nueva quedada tras «' + titles.get(source) + '». Abre la ficha para apuntarte.',
    }];
  });
}
