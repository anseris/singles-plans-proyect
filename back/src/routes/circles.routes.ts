import { Router } from 'express';
import { Error as MongoError, isObjectIdOrHexString } from 'mongoose';
import {
  activeAccount,
  requireAuth,
  type AuthenticatedRequest,
} from '../middleware/auth.middleware.js';
import { Circle } from '../models/circle.model.js';
import { Event } from '../models/event.model.js';
import { Trip } from '../models/trip.model.js';
import { User } from '../models/user.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { Follow } from '../models/follow.model.js';
import {
  getBlockedUserIdsForViewer,
  isBlockedBetween,
} from '../services/user-blocks.js';

const router = Router();
router.use(requireAuth, activeAccount);
const unavailable = {
  message: 'El círculo o la invitación ya no está disponible.',
};

async function contacts(me: string) {
  const rows = await Follow.find({
    status: 'accepted',
    $or: [{ follower: me }, { followed: me }],
  })
    .select('follower followed')
    .lean();
  return rows.map((r) =>
    String(r.follower) === me ? String(r.followed) : String(r.follower),
  );
}

// Solo la cuenta autenticada aporta referencias privadas.
async function sources(me: string) {
  const [user, events, trips] = await Promise.all([
    User.findById(me).select('favoriteEvents +favoriteTrips').lean(),
    Enrollment.distinct('event', { user: me, status: 'active' }),
    TripBooking.distinct('trip', {
      user: me,
      status: { $in: ['active', 'pre_reserved'] },
    }),
  ]);
  return new Set(
    [...events, ...(user?.favoriteEvents ?? [])]
      .map((id) => 'event:' + id)
      .concat(
        [...trips, ...(user?.favoriteTrips ?? [])].map((id) => 'trip:' + id),
      ),
  );
}

async function plans(keys: Set<string>, blocked: Set<string>) {
  const ids = (kind: string) =>
    Array.from(keys)
      .filter((k) => k.startsWith(kind + ':'))
      .map((k) => k.split(':')[1]);
  const filter = {
    startsAt: { $gt: new Date() },
    createdBy: { $nin: [...blocked] },
  };
  const [events, trips] = await Promise.all([
    Event.find({ ...filter, _id: { $in: ids('event') }, status: 'published' })
      .select('title startsAt')
      .lean(),
    Trip.find({
      ...filter,
      _id: { $in: ids('trip') },
      publication: 'published',
      operation: { $ne: 'cancelled' },
    })
      .select('title startsAt')
      .lean(),
  ]);
  const items = [
    ...events.map((e) => ({
      key: 'event:' + e._id,
      title: e.title,
      startsAt: e.startsAt,
    })),
    ...trips.map((t) => ({
      key: 'trip:' + t._id,
      title: t.title,
      startsAt: t.startsAt,
    })),
  ];
  return new Map(items.map((p) => [p.key, p]));
}

router.get('/', async (req: AuthenticatedRequest, res) => {
  const me = req.auth!.userId;
  const [rows, following, own, blocked] = await Promise.all([
    Circle.find({ $or: [{ owner: me }, { 'members.user': me }] }).lean(),
    contacts(me),
    sources(me),
    getBlockedUserIdsForViewer(me),
  ]);
  const ids = new Set([
    ...following,
    ...rows.flatMap((c) => [c.owner, ...c.members.map((m) => m.user)]),
  ]);
  const users = await User.find({
    _id: { $in: [...ids].filter((id) => !blocked.has(id)) },
    deactivatedAt: null,
  })
    .select('name')
    .lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  const catalog = await plans(
    new Set([...own, ...rows.flatMap((c) => c.proposals.map((p) => p.plan))]),
    blocked,
  );
  const invitations = [],
    circles = [];
  const now = new Date();
  for (const c of rows) {
    if (!names.has(c.owner)) continue;
    const mine = c.owner === me;
    const self = c.members.find((m) => m.user === me);
    const base = { id: String(c._id), name: c.name, owner: names.get(c.owner) };
    if (!mine && !self?.accepted) {
      if (self && self.expiresAt > now && following.includes(c.owner))
        invitations.push({
          ...base,
          invite: self._id,
          expiresAt: self.expiresAt,
        });
      continue;
    }
    const excluded = mine ? blocked : await getBlockedUserIdsForViewer(c.owner);
    const visible = c.members.filter(
      (m) =>
        names.has(m.user) &&
        !excluded.has(m.user) &&
        (m.accepted ||
          (mine && m.expiresAt > now && following.includes(m.user))),
    );
    const active = new Set([
      c.owner,
      ...visible.filter((m) => m.accepted).map((m) => m.user),
    ]);
    const members = visible.map((m) => ({
      id: m._id,
      name: names.get(m.user),
      accepted: m.accepted,
      expiresAt: m.accepted ? null : m.expiresAt,
    }));
    const proposals = c.proposals.flatMap((p) => {
      const plan = catalog.get(p.plan);
      if (!plan || !active.has(p.author) || p.expiresAt <= now) return [];
      const votes = p.votes.filter((v) => active.has(v.user));
      return [
        {
          ...plan,
          id: p._id,
          author: names.get(p.author),
          vote: votes.find((v) => v.user === me)?.yes ?? null,
          yes: votes.filter((v) => v.yes).length,
          no: votes.filter((v) => !v.yes).length,
        },
      ];
    });
    circles.push({
      ...base,
      mine,
      members,
      proposals,
      contacts: mine
        ? [...new Set(following)]
            .filter(
              (id) => names.has(id) && !visible.some((m) => m.user === id),
            )
            .map((id) => ({ id, name: names.get(id) }))
        : [],
    });
  }
  res.json({
    invitations,
    circles,
    options: [...catalog.values()].filter((p) => own.has(p.key)),
  });
});

router.post('/', async (req: AuthenticatedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 60)
    return res
      .status(400)
      .json({ message: 'Escribe un nombre de hasta 60 caracteres.' });
  const circle = await Circle.create({ owner: req.auth!.userId, name });
  return res.status(201).json({ id: circle.id });
});

router.post('/:id', async (req: AuthenticatedRequest, res) => {
  const me = req.auth!.userId;
  const { action, target, yes } = req.body ?? {};
  const id = req.params['id'];
  if (!isObjectIdOrHexString(id)) return res.status(404).json(unavailable);
  const c = await Circle.findOne({
    _id: id,
    $or: [{ owner: me }, { 'members.user': me }],
  });
  if (
    !c ||
    !(await User.exists({ _id: c.owner, deactivatedAt: null })) ||
    (await isBlockedBetween(me, c.owner))
  )
    return res.status(404).json(unavailable);
  const mine = c.owner === me;
  const self = c.members.find((m) => m.user === me);
  const now = new Date();
  const conflict = (message: string) => res.status(409).json({ message });
  const denied = () =>
    res.status(403).json({ message: 'No tienes permiso para esta acción.' });
  if (action === 'accept' || action === 'decline') {
    if (
      !self ||
      self.accepted ||
      String(self._id) !== target ||
      self.expiresAt <= now ||
      !(await contacts(me)).includes(c.owner)
    )
      return res.status(404).json(unavailable);
    if (action === 'accept') self.accepted = true;
    else self.deleteOne();
  } else if (!mine && !self?.accepted) return denied();
  else if (action === 'invite') {
    if (!mine) return denied();
    if (
      typeof target !== 'string' ||
      target === me ||
      !(await contacts(me)).includes(target) ||
      (await isBlockedBetween(me, target)) ||
      !(await User.exists({ _id: target, deactivatedAt: null }))
    )
      return denied();
    const previous = c.members.find((m) => m.user === target);
    if (previous?.accepted || (previous && previous.expiresAt > now))
      return conflict(
        'Ya pertenece al círculo o tiene una invitación pendiente.',
      );
    previous?.deleteOne();
    c.members.push({
      user: target,
      expiresAt: new Date(Date.now() + 7 * 86400000),
    });
  } else if (action === 'remove' || action === 'leave') {
    if (action === 'remove' && !mine) return denied();
    const member =
      action === 'leave'
        ? self
        : c.members.find((m) => String(m._id) === target);
    if (!member) return res.status(404).json(unavailable);
    member.deleteOne();
    for (const p of [...c.proposals]) {
      if (p.author === member.user) p.deleteOne();
      else p.votes.pull({ user: member.user });
    }
  } else if (action === 'propose' || action === 'vote') {
    const proposing = action === 'propose';
    const proposal = c.proposals.find((p) => String(p._id) === target);
    if (proposing) {
      if (typeof target !== 'string' || !(await sources(me)).has(target))
        return denied();
    } else {
      if (
        !proposal ||
        proposal.expiresAt <= now ||
        typeof yes !== 'boolean' ||
        (await isBlockedBetween(me, proposal.author)) ||
        (await isBlockedBetween(c.owner, proposal.author)) ||
        !(await User.exists({ _id: proposal.author, deactivatedAt: null }))
      )
        return res.status(404).json(unavailable);
    }
    const key = proposing ? target : proposal!.plan;
    const plan = (
      await plans(new Set([key]), await getBlockedUserIdsForViewer(me))
    ).get(key);
    if (!plan) return conflict('El plan ya no está disponible.');
    if (proposing) {
      if (c.proposals.some((p) => p.plan === key && p.expiresAt > now))
        return conflict('Este plan ya está propuesto.');
      c.proposals.push({ author: me, plan: key, expiresAt: plan.startsAt });
    } else {
      const vote = proposal!.votes.find((v) => v.user === me);
      if (vote) vote.yes = yes;
      else proposal!.votes.push({ user: me, yes });
    }
  } else return res.status(400).json({ message: 'Acción desconocida.' });
  try {
    await c.save();
  } catch (error) {
    if (error instanceof MongoError.VersionError)
      return conflict('El círculo ha cambiado. Vuelve a intentarlo.');
    throw error;
  }
  return res.sendStatus(204);
});
export default router;
