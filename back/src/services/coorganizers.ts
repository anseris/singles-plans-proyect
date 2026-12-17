import { Types } from 'mongoose';
import { Enrollment } from '../models/enrollment.model.js';
import { withPlan, SeatConflict } from './plan-availability.js';
import { activateEventSeat } from './event-enrollment.js';
import { Event } from '../models/event.model.js';
import { User } from '../models/user.model.js';
import { getBlockedUserIdsForViewer, getBlockedByViewerIds, getHiddenUserIdsForViewer, isBlockedBetween } from './user-blocks.js';

export async function eventAccess(id: string, actor: string) {
  const event = await Event.findOne({ _id: id, status: 'published' })
    .select('createdBy title endsAt +coorganizers').lean();
  if (!event) return null;
  const ownerId = String(event.createdBy);
  const owner = ownerId === actor;
  const active = await User.countDocuments({ _id: { $in: [ownerId, actor] }, deactivatedAt: null });
  if (active !== (owner ? 1 : 2) || await isBlockedBetween(ownerId, actor)) return null;
  const invitation = event.coorganizers?.find(entry => String(entry.user) === actor);
  return {
    event, owner, invitation,
    attendees: owner || !!(invitation?.accepted && invitation.attendees),
    announcements: owner || !!(invitation?.accepted && invitation.announcements),
  };
}

export async function invitationNotices(user: string) {
  const events = await Event.find({
    status: 'published', coorganizers: { $elemMatch: { user, accepted: false } },
  }).select('title createdBy +coorganizers').lean();
  if (!events.length) return [];
  const [hidden, blocked] = await Promise.all([
    getHiddenUserIdsForViewer(user), getBlockedByViewerIds(user),
  ]);
  return events.flatMap(event => {
    const owner = String(event.createdBy);
    const invite = event.coorganizers?.find(entry => String(entry.user) === user && !entry.accepted);
    if (!invite || hidden.has(owner) || blocked.has(owner)) return [];
    const scope = [invite.attendees && 'gestionar asistentes', invite.announcements && 'enviar anuncios']
      .filter(Boolean).join(' y ');
    return [{
      id: invite._id, eventId: event._id, title: event.title, read: false, coorganizerInvite: true,
      message: 'Te han invitado a coorganizar este evento. Podrás ' + scope + '. Al aceptar, también te inscribes si aún no tienes plaza.',
    }];
  });
}

// Las primeras invitaciones aceptadas solo guardaban el permiso, sin reservar plaza.
export async function restoreCoorganizerSeats() {
  const events = Event.find({
    status: 'published', startsAt: { $gt: new Date() }, 'coorganizers.accepted': true,
  }).select('_id +coorganizers').lean().cursor();
  for await (const event of events) {
    const id = String(event._id);
    const accepted = event.coorganizers?.filter(entry => entry.accepted) ?? [];
    const existing = new Set((await Enrollment.distinct('user', {
      event: id, user: { $in: accepted.map(entry => entry.user) },
    })).map(String));
    for (const entry of accepted) {
      const user = String(entry.user);
      if (existing.has(user)) continue;
      try {
        await withPlan('events', id, async state => {
          const access = await eventAccess(id, user);
          if (!access?.invitation?.accepted || await Enrollment.exists({ event: id, user })) return;
          await state.reserve(user, undefined, () => activateEventSeat(id, user));
        });
      } catch (error) {
        if (!(error instanceof SeatConflict)) throw error;
      }
    }
  }
}

export async function creationOptions(input: Record<string, unknown>, actor: string) {
  const chatEnabled = input['chatEnabled'];
  if (chatEnabled !== undefined && typeof chatEnabled !== 'boolean') return null;
  const options = chatEnabled === undefined ? {} : { chatEnabled };
  const entries = input['invitations'];
  if (entries === undefined) return options;
  if (!Array.isArray(entries)) return null;
  const ids = new Set<string>();
  const coorganizers = [];
  for (const entry of entries) {
    if (!entry || typeof entry.id !== 'string' || !Types.ObjectId.isValid(entry.id) ||
        typeof entry.attendees !== 'boolean' || typeof entry.announcements !== 'boolean' ||
        !(entry.attendees || entry.announcements) || Object.keys(entry).length !== 3) return null;
    const user = entry.id.toLowerCase();
    if (user === actor || ids.has(user)) return null;
    ids.add(user);
    coorganizers.push({ user, attendees: entry.attendees, announcements: entry.announcements, accepted: false });
  }
  if (ids.size) {
    const excluded = await getBlockedUserIdsForViewer(actor);
    const count = await User.countDocuments({
      _id: { $in: [...ids], $nin: [...excluded] }, deactivatedAt: null,
    });
    if (count !== ids.size) return null;
  }
  return { ...options, coorganizers };
}
