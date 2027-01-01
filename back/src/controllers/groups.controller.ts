import { cancelUpcomingGroupEvents, restoreUpcomingGroupEvents } from '../services/group-cancellation.js';
import { deleteGroupChats, removeChatMember } from '../services/group-chat-lifecycle.js';
import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Event } from '../models/event.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Group } from '../models/group.model.js';
import { GroupMembership } from '../models/group-membership.model.js';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { User } from '../models/user.model.js';
import { PlanSettings } from '../models/plan-settings.model.js';
import { GROUP_DESCRIPTION_MAX, isValidDescription, sanitizeDescription } from '../services/description.js';
import { getBlockedByViewerIds, getHiddenUserIdsForViewer } from '../services/user-blocks.js';
import { getGroupRatingSummaries } from './reviews.controller.js';
import { normalizeText, tokenizeQuery } from '../services/text-search.js';

export async function getPlanSettings(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const settings = await PlanSettings.findOneAndUpdate(
      { key: 'group-plans' },
      { $setOnInsert: { standardPrice: 2, standardFreeEvents: 3, proMonthlyPrice: 15, proSemiannualMonthlyPrice: 12, proAnnualMonthlyPrice: 10 } },
      { upsert: true, new: true }
    ).lean();
    res.json({
      standardPrice: settings?.standardPrice ?? 2,
      standardFreeEvents: settings?.standardFreeEvents ?? 3,
      proMonthlyPrice: settings?.proMonthlyPrice ?? 15,
      proSemiannualMonthlyPrice: settings?.proSemiannualMonthlyPrice ?? 12,
      proAnnualMonthlyPrice: settings?.proAnnualMonthlyPrice ?? 10,
    });
  } catch (error) {
    next(error);
  }
}

export async function listAll(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const groups = await Group.find().select('name description city ageRange imageUrl interests status createdAt').sort({ createdAt: -1 }).lean();
    const summaries = await getGroupRatingSummaries(groups.map((group) => group._id as mongoose.Types.ObjectId));
    const q = typeof req.query['q'] === 'string' ? req.query['q'] : '';
    const tokens = tokenizeQuery(q);
    const items = groups.map((group) => {
      const summary = summaries.get(String(group._id));
      return {
        ...group,
        ratingAverage: summary?.averageRating ?? 0,
        ratingCount: summary?.reviewCount ?? 0,
      };
    });
    const filtered = tokens.length
      ? items.filter((group) => {
          const haystack = normalizeText([group.name, group.description, group.city, ...(group.interests ?? [])].join(' '));
          return tokens.every((token) => haystack.includes(token));
        })
      : items;
    res.json(filtered);
  } catch (error) {
    next(error);
  }
}

export async function getGroupDetails(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }

    const group = await Group.findById(id).lean();
    if (!group) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }

    const now = new Date();
    const [hiddenIds, blockedByMeIds] = req.auth?.userId
      ? await Promise.all([getHiddenUserIdsForViewer(req.auth.userId), getBlockedByViewerIds(req.auth.userId)])
      : [new Set<string>(), new Set<string>()];
    const [organizer, upcomingEvents, pastEvents, members, ratingSummaries] = await Promise.all([
      User.findById(group.createdBy).select('name avatarUrl').lean(),
      Event.find({ group: group._id, status: { $in: ['published', 'cancelled'] }, endsAt: { $gte: now } })
        .populate('group', 'name city status')
        .sort({ startsAt: 1 })
        .lean(),
      Event.find({ group: group._id, status: { $in: ['published', 'cancelled'] }, endsAt: { $lt: now } })
        .populate('group', 'name city status')
        .sort({ startsAt: -1 })
        .lean(),
      GroupMembership.find({ group: group._id })
        .populate({ path: 'user', select: 'name avatarUrl', match: { deactivatedAt: null } })
        .sort({ createdAt: 1 })
        .lean(),
      getGroupRatingSummaries([group._id as mongoose.Types.ObjectId]),
    ]);

    const visibleMembers = members.flatMap((membership) => {
      const user = membership.user as { _id?: unknown; name?: string; avatarUrl?: string } | null;
      if (!user) return [];
      const memberId = String(user._id);
      if (hiddenIds.has(memberId)) return [];
      return [{ id: memberId, name: user.name ?? '', avatarUrl: user.avatarUrl ?? '', isBlockedByMe: blockedByMeIds.has(memberId) }];
    });

    const hiddenArray = [...hiddenIds];
    const allGroupEvents = [...upcomingEvents, ...pastEvents];
    const hiddenEventCounts = hiddenArray.length && allGroupEvents.length
      ? await Enrollment.aggregate([
          {
            $match: {
              event: { $in: allGroupEvents.map((event) => event._id) },
              status: { $ne: 'cancelled' },
              user: { $in: hiddenArray.map((id) => new mongoose.Types.ObjectId(id)) },
            },
          },
          { $group: { _id: '$event', count: { $sum: 1 } } },
        ])
      : [];
    const hiddenByEvent = new Map(hiddenEventCounts.map((entry: { _id: unknown; count: number }) => [String(entry._id), entry.count]));
    const adjustEvent = <T extends { _id: unknown; enrolledCount?: number }>(event: T) => ({
      ...event,
      enrolledCount: Math.max(0, (event.enrolledCount ?? 0) - (hiddenByEvent.get(String(event._id)) ?? 0)),
    });

    const ratingSummary = ratingSummaries.get(String(group._id));
    const chat = req.auth && group.status === 'active' ? await ChatConversation.findOne({
      group: group._id, members: { $elemMatch: { user: req.auth.userId, role: 'member' } },
    }).select('_id').lean() : null;
    res.json({
      chatId: chat ? 'group-' + chat._id : undefined,
      group: {
        ...group,
        ratingAverage: ratingSummary?.averageRating ?? 0,
        ratingCount: ratingSummary?.reviewCount ?? 0,
      },
      createdById: String(group.createdBy),
      createdByName: organizer?.name ?? '',
      createdByAvatarUrl: organizer?.avatarUrl ?? '',
      upcomingEvents: upcomingEvents.map(adjustEvent),
      pastEvents: pastEvents.map(adjustEvent),
      isMember: !!req.auth?.userId && members.some((membership) => {
        const user = membership.user as { _id?: unknown } | null;
        return user && String(user._id) === req.auth?.userId;
      }),
      members: visibleMembers,
      memberCount: visibleMembers.length
    });
  } catch (error) {
    next(error);
  }
}

export async function listMine(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const groups = await Group.find({ createdBy: req.auth?.userId }).sort({ createdAt: -1 }).lean();
    const summaries = await getGroupRatingSummaries(groups.map((group) => group._id as mongoose.Types.ObjectId));
    res.json(groups.map((group) => {
      const summary = summaries.get(String(group._id));
      return { ...group, ratingAverage: summary?.averageRating ?? 0, ratingCount: summary?.reviewCount ?? 0 };
    }));
  } catch (error) {
    next(error);
  }
}

export async function listInterests(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    const groupIds = await GroupMembership.find({ user: userId }).distinct('group');
    const groups = await Group.find({ _id: { $in: groupIds } }).sort({ createdAt: -1 }).lean();
    const summaries = await getGroupRatingSummaries(groups.map((group) => group._id as mongoose.Types.ObjectId));
    res.json(groups.map((group) => {
      const summary = summaries.get(String(group._id));
      return { ...group, ratingAverage: summary?.averageRating ?? 0, ratingCount: summary?.reviewCount ?? 0 };
    }));
  } catch (error) {
    next(error);
  }
}

export async function joinGroup(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }
    const group = await Group.findById(req.params['id']);
    if (!group) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }
    if (group.status === 'cancelled') {
      res.status(409).json({ message: 'Este grupo está cancelado y ya no admite nuevos miembros.' });
      return;
    }
    try {
      await GroupMembership.updateOne(
        { group: group._id, user: req.auth?.userId },
        { $setOnInsert: { group: group._id, user: req.auth?.userId } },
        { upsert: true }
      );
    } catch (error) {
      if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== 11000) {
        throw error;
      }
    }
    res.status(200).json({ message: `Ya formas parte de «${group.name}».` });
  } catch (error) {
    next(error);
  }
}

export async function leaveGroup(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!mongoose.isValidObjectId(req.params['id'])) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }
    const group = await Group.findById(req.params['id']).select('name createdBy').lean();
    if (!group) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }
    if (group.createdBy.equals(req.auth!.userId)) {
      res.status(403).json({ message: 'No puedes darte de baja de un grupo que has creado.' });
      return;
    }
    await removeChatMember(req.auth!.userId, group._id);
    await GroupMembership.deleteOne({ group: group._id, user: req.auth?.userId });
    res.json({ message: `Ya no formas parte de «${group.name}».` });
  } catch (error) {
    next(error);
  }
}

export async function createGroup(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const name = typeof req.body['name'] === 'string' ? req.body['name'].trim() : '';
    const description = isValidDescription(req.body['description'], GROUP_DESCRIPTION_MAX)
      ? sanitizeDescription(req.body['description'])
      : '';
    const city = typeof req.body['city'] === 'string' ? req.body['city'].trim() : '';
    const minAge = req.body['minAge'];
    const maxAge = req.body['maxAge'];
    const imageUrl = typeof req.body['imageUrl'] === 'string' ? req.body['imageUrl'] : '';
    const hasAgeRange = minAge !== undefined || maxAge !== undefined;
    const validAgeRange = !hasAgeRange || (
      Number.isInteger(minAge) &&
      Number.isInteger(maxAge) &&
      Number(minAge) >= 18 &&
      Number(maxAge) <= 100 &&
      Number(minAge) <= Number(maxAge)
    );
    const interests = req.body['interests'] ?? [];
    const validInterestValues = Array.isArray(interests) &&
      interests.every((interest: unknown) => typeof interest === 'string' && interest.length <= 40);
    const uniqueInterests = validInterestValues ? [...new Set(interests as string[])] : [];
    const validInterests = validInterestValues && uniqueInterests.every((interest) => interest.trim().length > 0);
    const validImage =
      imageUrl === '' ||
      (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(imageUrl) &&
        Math.floor((imageUrl.length - imageUrl.indexOf(',') - 1) * 3 / 4) <= 2 * 1024 * 1024);
    if (!name || !description || name.length > 100 || description.length > 10000 || city.length > 120 || !validAgeRange || !validInterests || !validImage) {
      res.status(400).json({ message: 'Revisa el nombre, la descripción, los intereses seleccionados y que la imagen sea válida (máximo 2 MB).' });
      return;
    }

    const plan = req.body['plan'] === 'pro' ? 'pro' : 'standard';
    const proBillingPeriod = ['monthly', 'semiannual', 'annual'].includes(req.body['proBillingPeriod'] as string)
      ? req.body['proBillingPeriod']
      : 'monthly';
    const group = await Group.create({
      name,
      description,
      city,
      ...(hasAgeRange ? { ageRange: { min: Number(minAge), max: Number(maxAge) } } : {}),
      imageUrl,
      interests: uniqueInterests,
      createdBy: req.auth?.userId,
      plan,
      proBillingPeriod,
    });
    await GroupMembership.updateOne(
      { group: group._id, user: req.auth?.userId },
      { $setOnInsert: { group: group._id, user: req.auth?.userId } },
      { upsert: true }
    );
    await User.updateOne(
      { _id: req.auth?.userId, superusuario: { $ne: true } },
      { $set: { superusuario: true } }
    );
    res.status(201).json(group);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      res.status(409).json({ message: 'Ya existe un grupo con ese nombre.' });
      return;
    }
    next(error);
  }
}

export async function updateGroup(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }

    const group = await Group.findById(id);
    if (!group) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }
    if (String(group.createdBy) !== req.auth?.userId && req.auth?.role !== 'admin') {
      res.status(403).json({ message: 'Solo quien creó el grupo puede editarlo.' });
      return;
    }

    const name = typeof req.body['name'] === 'string' ? req.body['name'].trim() : '';
    const description = isValidDescription(req.body['description'], GROUP_DESCRIPTION_MAX)
      ? sanitizeDescription(req.body['description'])
      : '';
    const city = typeof req.body['city'] === 'string' ? req.body['city'].trim() : '';
    const imageUrl = typeof req.body['imageUrl'] === 'string' ? req.body['imageUrl'] : '';
    const interests = req.body['interests'] ?? [];
    const validInterests = Array.isArray(interests) &&
      interests.every((interest: unknown) => typeof interest === 'string' && interest.trim().length > 0 && interest.length <= 40);
    const uniqueInterests = validInterests ? [...new Set(interests as string[])] : [];
    const validImage =
      imageUrl === '' ||
      (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(imageUrl) &&
        Math.floor((imageUrl.length - imageUrl.indexOf(',') - 1) * 3 / 4) <= 2 * 1024 * 1024);
    const hasAgeRange = 'ageRange' in req.body;
    const ageRange = req.body['ageRange'];
    const validAgeRange = !hasAgeRange || ageRange === null || (
      typeof ageRange === 'object' &&
      ageRange !== null &&
      'min' in ageRange &&
      'max' in ageRange &&
      Number.isInteger(ageRange.min) &&
      Number.isInteger(ageRange.max) &&
      Number(ageRange.min) >= 18 &&
      Number(ageRange.max) <= 100 &&
      Number(ageRange.min) <= Number(ageRange.max)
    );
    if (!name || !description || name.length > 100 || description.length > 10000 || city.length > 120 || !validInterests || !validImage || !validAgeRange) {
      res.status(400).json({ message: 'Revisa el nombre, la descripción, los intereses seleccionados y que la imagen sea válida (máximo 2 MB).' });
      return;
    }

    group.name = name;
    group.description = description;
    group.city = city;
    group.imageUrl = imageUrl;
    group.interests = uniqueInterests;
    group.plan = req.body['plan'] === 'pro' ? 'pro' : 'standard';
    if (['monthly', 'semiannual', 'annual'].includes(req.body['proBillingPeriod'] as string)) {
      group.proBillingPeriod = req.body['proBillingPeriod'] as 'monthly' | 'semiannual' | 'annual';
    }
    if (hasAgeRange) group.set('ageRange', ageRange ?? undefined);
    await group.save();
    res.json(group);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      res.status(409).json({ message: 'Ya existe un grupo con ese nombre.' });
      return;
    }
    next(error);
  }
}

export async function activateGroup(req: AuthenticatedRequest, res: Response): Promise<void> {
  const id = req.params['id'];
  const group = mongoose.isValidObjectId(id) ? await Group.findById(id).select('createdBy') : null;
  if (!group) {
    res.status(404).json({ message: 'No se encontró el grupo.' });
    return;
  }
  if (String(group.createdBy) !== req.auth?.userId) {
    res.status(403).json({ message: 'Solo quien creó el grupo puede activarlo.' });
    return;
  }

  const updated = await Group.findOneAndUpdate(
    { _id: id, createdBy: group.createdBy, status: 'cancelled', cancelledByDeactivation: { $ne: true } },
    { $set: { status: 'active' } },
    { new: true, runValidators: true },
  );
  if (!updated) {
    res.status(409).json({ message: 'Solo se pueden activar grupos cancelados manualmente.' });
    return;
  }
  await restoreUpcomingGroupEvents(String(updated._id));
  res.json(updated);
}

export async function cancelGroup(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }

    const group = await Group.findById(id).select('createdBy status');
    if (!group) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }
    if (String(group.createdBy) !== req.auth?.userId && req.auth?.role !== 'admin') {
      res.status(403).json({ message: 'Solo quien creó el grupo puede cancelarlo.' });
      return;
    }
    const cancelled = await Group.findOneAndUpdate(
      { _id: id, status: { $ne: 'cancelled' } },
      { $set: { status: 'cancelled' } },
      { returnDocument: 'after', runValidators: true },
    );
    if (cancelled) {
      await cancelUpcomingGroupEvents(String(cancelled._id), cancelled.name, String(cancelled.createdBy));
    }
    res.json(cancelled ?? await Group.findById(id));
  } catch (error) {
    next(error);
  }
}

export async function deleteGroup(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }

    const group = await Group.findById(id).select('createdBy');
    if (!group) {
      res.status(404).json({ message: 'No se encontró el grupo.' });
      return;
    }
    if (String(group.createdBy) !== req.auth?.userId && req.auth?.role !== 'admin') {
      res.status(403).json({ message: 'Solo quien creó el grupo puede eliminarlo.' });
      return;
    }
    if (await Event.exists({ group: group._id })) {
      res.status(409).json({ message: 'No se puede eliminar el grupo mientras tenga eventos. Elimina primero sus eventos asociados.' });
      return;
    }

    await Promise.all([
      deleteGroupChats([group._id]),
      Group.deleteOne({ _id: group._id }),
      GroupMembership.deleteMany({ group: group._id })
    ]);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}
