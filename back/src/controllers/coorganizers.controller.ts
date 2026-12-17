import { Group } from '../models/group.model.js';
import { sendUserNotificationEmailSafe } from '../services/user-notification-email.js';
import { Enrollment } from '../models/enrollment.model.js';
import type { Response } from 'express';
import { isObjectIdOrHexString, Types } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Event } from '../models/event.model.js';
import { User } from '../models/user.model.js';
import { activateEventSeat, notifyEventEnrollment, SeatConflict } from '../services/event-enrollment.js';
import { withPlan, type PlanState } from '../services/plan-availability.js';
import { eventAccess } from '../services/coorganizers.js';
import { getBlockedByViewerIds, getHiddenUserIdsForViewer, isBlockedBetween } from '../services/user-blocks.js';

type Access = NonNullable<Awaited<ReturnType<typeof eventAccess>>>;
type TeamAction = (req: AuthenticatedRequest, res: Response, access: Access, state: PlanState) => Promise<void | (() => Promise<void>)>;

export function teamAction(action: TeamAction) {
  return async (req: AuthenticatedRequest, res: Response) => {
    const id = req.params['id'];
    if (typeof id !== 'string' || !isObjectIdOrHexString(id) ||
        !Object.values(req.params).every(value => isObjectIdOrHexString(value))) {
      res.status(400).json({ message: 'Identificador no válido.' });
      return;
    }
    const after = await withPlan('events', id, async state => {
      const access = await eventAccess(id, req.auth!.userId);
      if (!access) return forbidden(res);
      return action(req, res, access, state);
    });
    if (after) await after();
  };
}

function forbidden(res: Response) {
  res.status(403).json({ message: 'No tienes permiso para esta acción en el evento.' });
}

export const invite = teamAction(async (req, res, { event, owner }) => {
  if (!owner) return forbidden(res);
  const target = String(req.params['userId']).toLowerCase();
  const { attendees, announcements } = req.body ?? {};
  if (typeof attendees !== 'boolean' || typeof announcements !== 'boolean' ||
      !(attendees || announcements) || Object.keys(req.body).length !== 2) {
    res.status(400).json({ message: 'Selecciona al menos un permiso válido.' });
    return;
  }
  const actor = req.auth!.userId;
  if (target === actor || await isBlockedBetween(actor, target) ||
      !await User.exists({ _id: target, deactivatedAt: null })) return forbidden(res);
  const result = await Event.updateOne(
    { _id: event._id, createdBy: actor, status: 'published', 'coorganizers.user': { $ne: target } },
    { $push: { coorganizers: {
      _id: new Types.ObjectId(), user: target, attendees, announcements, accepted: false,
    } } }, { timestamps: false },
  );
  if (!result.modifiedCount) {
    res.status(409).json({ message: 'Ya existe una invitación o el evento ha cambiado.' });
    return;
  }
  res.status(201).json({ message: 'Invitación enviada.' });
});

export const decide = teamAction(async (req, res, { event, invitation }, state) => {
  const accept = req.body?.accept;
  if (typeof accept !== 'boolean') {
    res.status(400).json({ message: 'Respuesta no válida.' });
    return;
  }
  if (!invitation || invitation.accepted || String(invitation._id) !== req.params['invitationId']) {
    return forbidden(res);
  }
  const actor = req.auth!.userId;
  const id = String(event._id);
  const match = { _id: invitation._id, user: actor, accepted: false };
  const filter = { _id: event._id, status: 'published' as const, coorganizers: { $elemMatch: match } };
  const confirm = async () => {
    const result = await Event.updateOne(filter,
      accept ? { $set: { 'coorganizers.$.accepted': true } } : { $pull: { coorganizers: match } },
      { timestamps: false },
    );
    if (!result.modifiedCount) throw new SeatConflict('La invitación ya no está disponible.');
  };

  try {
    if (accept && !await Enrollment.exists({ event: id, user: actor, status: 'active' })) {
      await state.reserve(actor, undefined, async () => {
        await activateEventSeat(id, actor);
        try {
          await confirm();
        } catch (error) {
          const removed = await Enrollment.updateOne(
            { event: id, user: actor, status: 'active' }, { $set: { status: 'cancelled' } },
          );
          if (removed.modifiedCount) await Event.updateOne({ _id: id }, { $inc: { enrolledCount: -1 } });
          throw error;
        }
      });
      return async () => {
        await notifyEventEnrollment(id, event.title, actor).catch(() => {
          console.error('No se pudieron enviar los avisos de inscripción del coorganizador.');
        });
        res.json({ message: 'Invitación aceptada y plaza confirmada.' });
      };
    }
    await confirm();
  } catch (error) {
    if (!(error instanceof SeatConflict)) throw error;
    res.status(409).json({ message: error.message });
    return;
  }
  res.json({ message: accept ? 'Invitación aceptada.' : 'Invitación rechazada.' });
});

export const revoke = teamAction(async (req, res, { event, owner }) => {
  if (!owner) return forbidden(res);
  const result = await Event.updateOne(
    { _id: event._id, status: 'published', createdBy: req.auth!.userId },
    { $pull: { coorganizers: { _id: req.params['invitationId'] } } }, { timestamps: false },
  );
  if (!result.modifiedCount) {
    res.status(409).json({ message: 'La invitación ya no existe.' });
    return;
  }
  res.json({ message: 'Invitación y permisos retirados.' });
});

export async function getTeam(req: AuthenticatedRequest, res: Response) {
  const id = req.params['id'];
  if (typeof id !== 'string' || !isObjectIdOrHexString(id)) {
    res.status(400).json({ message: 'Evento no válido.' });
    return;
  }
  const actor = req.auth!.userId;
  const access = await eventAccess(id, actor);
  if (!access || !(access.attendees || access.announcements)) {
    res.json(null);
    return;
  }
  const { event, owner, attendees, announcements } = access;
  const [hidden, blocked] = await Promise.all([
    getHiddenUserIdsForViewer(actor), getBlockedByViewerIds(actor),
  ]);
  const records = attendees ? await Enrollment.find({
    event: event._id, status: 'active', user: { $nin: [...hidden, ...blocked] },
    $or: [{ checkedIn: true }, { absent: true }],
  }).select('user checkedIn absent').populate({ path: 'user', select: '_id', match: { deactivatedAt: null } }).lean() : [];
  const checkedIn = attendees ? records.filter(r => r.user && r.checkedIn).map(r => r.user._id) : undefined;
  const absent = attendees ? records.filter(r => r.user && r.absent).map(r => r.user._id) : undefined;
  if (!owner) {
    res.json({ owner, attendees, announcements, absent, checkedIn });

    return;
  }
  const entries = event.coorganizers ?? [];
  const users = await User.find({
    _id: { $in: entries.map(entry => entry.user), $nin: [...hidden, ...blocked] },
    deactivatedAt: null,
  }).select('name').lean();
  const names = new Map(users.map(user => [String(user._id), user.name]));
  const invitations = entries.map(entry => ({
    id: entry._id, name: names.get(String(entry.user)) ?? 'Cuenta no disponible',
    accepted: entry.accepted, attendees: entry.attendees, announcements: entry.announcements,
  }));
  await searchCandidates(req, res, [actor, ...hidden, ...blocked, ...entries.map(entry => entry.user)],
    { owner, attendees, announcements, invitations, absent, checkedIn });
}

export async function creationCandidates(req: AuthenticatedRequest, res: Response) {
  const actor = req.auth!.userId;
  if (!await User.exists({ _id: actor, deactivatedAt: null }) ||
      (req.auth!.role !== 'admin' && !await Group.exists({ createdBy: actor, status: 'active' }))) {
    return forbidden(res);
  }
  const [hidden, blocked] = await Promise.all([getHiddenUserIdsForViewer(actor), getBlockedByViewerIds(actor)]);
  await searchCandidates(req, res, [actor, ...hidden, ...blocked], {});
}

async function searchCandidates(req: AuthenticatedRequest, res: Response,
  excluded: (string | Types.ObjectId)[], data: Record<string, unknown>) {
  const query = typeof req.query['q'] === 'string' ? req.query['q'].trim().slice(0,100) : '';
  const page = Number(req.query['page'] ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) {
    res.status(400).json({ message: 'Página no válida.' });
    return;
  }
  const candidates = query ? await User.find({
    _id: { $nin: excluded },
    deactivatedAt: null,
    name: { $regex: query.replace(/[.*+?^${}()|[\]\\]/g, char => '\\' + char), $options: 'i' },
  }).select('name avatarUrl').sort({ name: 1, _id: 1 }).skip((page - 1) * 20).limit(21).lean() : [];
  res.json({ ...data,
    hasMore: candidates.length > 20,
    candidates: candidates.slice(0,20).map(person => ({
      id: person._id, name: person.name, avatarUrl: person.avatarUrl,
    })),
  });
}

export const announce = teamAction(async (req, res, access) => {
  if (!access.announcements) return forbidden(res);
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 1000) {
    res.status(400).json({ message: 'El anuncio debe tener entre 1 y 1000 caracteres.' });
    return;
  }
  const actor = req.auth!.userId;
  const [hidden, blocked] = await Promise.all([
    getHiddenUserIdsForViewer(actor), getBlockedByViewerIds(actor),
  ]);
  const filter = { event: access.event._id, status: 'active' as const };
  const ids = await Enrollment.find(filter).distinct('user');
  const recipients = await User.find({
    _id: { $in: ids, $nin: [actor, ...hidden, ...blocked] }, deactivatedAt: null,
  }).select('email').lean();
  const result = await Enrollment.updateMany(
    { ...filter, user: { $in: recipients.map(person => person._id) } },
    { $push: { announcements: { _id: new Types.ObjectId(), message } } },
    { timestamps: false },
  );
  if (!result.modifiedCount) {
    res.json({ message: 'No hay destinatarios disponibles.' });
    return;
  }
  // Liberar el bloqueo del aforo antes de esperar a SMTP.
  return async () => {
    let failed = false;
    for (let i = 0; i < recipients.length; i += 5) {
      const sent = await Promise.all(recipients.slice(i, i + 5).map(person =>
        sendUserNotificationEmailSafe({
          to: person.email, title: access.event.title, subject: 'Anuncio · ' + access.event.title,
          message, actionPath: '/eventos/detalles/' + access.event._id, actionLabel: 'Ver evento',
        })));
      if (sent.includes(false)) failed = true;
    }
    res.json({ message: failed ? 'Aviso guardado en la campana. Algún correo no se pudo enviar.'
      : 'Anuncio enviado por campana y correo.' });
  };
});

export const checkIn = teamAction(async (req, res, access) => {
  const target = String(req.params['userId']).toLowerCase();
  if (!access.attendees || await isBlockedBetween(req.auth!.userId, target) ||
      !await User.exists({ _id: target, deactivatedAt: null })) return forbidden(res);
  const checkedIn = req.body?.checkedIn;
  const absent = req.body?.absent ?? false;
  if (typeof checkedIn !== 'boolean' || typeof absent !== 'boolean' ||
      (absent && (checkedIn || access.event.endsAt > new Date()))) {
    res.status(400).json({ message: 'Indica si la persona ha asistido.' });
    return;
  }
  const result = await Enrollment.updateOne(
    { event: access.event._id, user: target, status: 'active' },
    { $set: { checkedIn, absent } }, { timestamps: false },
  );
  if (!result.matchedCount) {
    res.status(409).json({ message: 'La inscripción ya no está activa.' });
    return;
  }
  res.json({ message: absent ? 'Ausencia registrada.' : checkedIn ? 'Asistencia registrada.' : 'Registro retirado.' });
});
