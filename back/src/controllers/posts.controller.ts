import type { Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { createHash } from 'node:crypto';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Post } from '../models/post.model.js';
import { User } from '../models/user.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { Follow } from '../models/follow.model.js';
import { getBlockedUserIdsForViewer } from '../services/user-blocks.js';
import { validPhotos } from '../services/post-photos.js';
import { postRecipients } from '../services/post-notices.js';

const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
const notFound = (res: Response) => res.status(404).json({ message: 'Publicación no disponible.' });

export async function activeAccount(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const id = req.auth?.userId;
  if (!validId(id) || !await User.exists({ _id: id, deactivatedAt: null })) {
    return res.status(401).json({ message: 'Inicia sesión con una cuenta activa.' });
  }
  next();
}

async function visibleTo(user: string) {
  const [blocked, following, inactive] = await Promise.all([
    getBlockedUserIdsForViewer(user),
    Follow.distinct('followed', { follower: user, status: 'accepted' }),
    User.distinct('_id', { deactivatedAt: { $ne: null } }),
  ]);
  return {
    author: { $nin: [...blocked, ...inactive.map(String)] },
    'reports.reporter': { $ne: user },
    $or: [
      { author: user },
      { audience: 'attendees' as const },
      { audience: 'followers' as const, author: { $in: following } },
    ],
  };
}

export async function listPosts(req: AuthenticatedRequest, res: Response) {
  const before = req.query['before'];
  if (before !== undefined && !validId(before)) {
    return res.status(400).json({ message: 'Página no válida.' });
  }
  const limit = 8;
  const link = await linkedPlan(req.query['experience'], req.auth!.userId);
  if (!link) return res.status(404).json({ message: 'Muro no disponible.' });
  const rows = await Post.find({
    ...link.filter,
    ...await visibleTo(req.auth!.userId),
    ...(before ? { _id: { $lt: before } } : {}),
  }).sort({ _id: -1 }).limit(limit + 1).select('-reports -comments -reactions -commentRequests')
    .populate<{ author: { _id: Types.ObjectId; name: string; avatarUrl?: string } | null }>({
      path: 'author', select: 'name avatarUrl', match: { deactivatedAt: null },
    })
    .lean();
  const items = rows.slice(0, limit).filter(row => row.author).map(row => ({
    _id: row._id, author: row.author, text: row.text, photos: row.photos, audience: row.audience,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
    experience: req.query['experience'], experienceTitle: link.plan.title,
  }));
  res.json({ plan: link.plan, items, next: rows.length > limit ? rows[limit - 1]._id : null });
}

async function accessiblePost(id: unknown, user: string) {
  if (!validId(id)) return null;
  const post = await Post.findById(id).select('event trip').lean();
  if (!post) return null;
  const link = await linkedPlan(post.event ? 'event:' + post.event : 'trip:' + post.trip, user);
  if (!link) return null;
  return { _id: id, ...link.filter, ...await visibleTo(user) };
}

export async function postInteractions(req: AuthenticatedRequest, res: Response) {
  const user = req.auth!.userId;
  const filter = await accessiblePost(req.params['id'], user);
  if (!filter) return notFound(res);
  const [blocked, inactive, post] = await Promise.all([
    getBlockedUserIdsForViewer(user),
    User.distinct('_id', { deactivatedAt: { $ne: null } }),
    Post.findOne(filter).select('comments reactions')
      .populate<{ comments: { _id: Types.ObjectId; author: { _id: Types.ObjectId; name: string; avatarUrl?: string } | null; text: string; createdAt: Date; reports: { reporter: Types.ObjectId }[] }[] }>({
        path: 'comments.author', select: 'name avatarUrl', match: { deactivatedAt: null },
      }).lean(),
  ]);
  if (!post) return notFound(res);
  for (const id of inactive) blocked.add(String(id));
  const comments = post.comments.filter(comment => comment.author &&
    !blocked.has(String(comment.author._id)) &&
    !comment.reports.some(report => String(report.reporter) === user))
    .map(comment => ({ _id: comment._id, author: comment.author, text: comment.text, createdAt: comment.createdAt }));
  const reactions = post.reactions.filter(reaction => !blocked.has(String(reaction.user)));
  res.json({
    comments,
    counts: {
      like: reactions.filter(reaction => reaction.kind === 'like').length,
      love: reactions.filter(reaction => reaction.kind === 'love').length,
      funny: reactions.filter(reaction => reaction.kind === 'funny').length,
    },
    mine: reactions.find(reaction => String(reaction.user) === user)?.kind ?? null,
  });
}

export async function addComment(req: AuthenticatedRequest, res: Response) {
  const user = req.auth!.userId;
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const requestId = req.body?.requestId;
  if (!text || text.length > 2000 || typeof requestId !== 'string' ||
      !/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(requestId)) {
    return res.status(400).json({ message: 'Revisa el comentario y el identificador de envío.' });
  }
  const filter = await accessiblePost(req.params['id'], user);
  if (!filter) return notFound(res);
  const hash = createHash('sha256').update(text).digest('hex');
  const result = await Post.updateOne({
    ...filter, commentRequests: { $not: { $elemMatch: { author: user, requestId } } },
  }, { $push: { comments: { author: user, requestId, text }, commentRequests: { author: user, requestId, hash } } }, { timestamps: false, runValidators: true });
  if (result.modifiedCount) return res.status(201).json({ message: 'Comentario publicado.' });
  const existing = await Post.findOne({ ...filter, commentRequests: { $elemMatch: { author: user, requestId } } })
    .select('commentRequests').lean();
  if (!existing) return notFound(res);
  const request = existing.commentRequests.find(item => String(item.author) === user && item.requestId === requestId);
  if (request?.hash !== hash) return res.status(409).json({ message: 'El identificador ya corresponde a otro comentario.' });
  return res.status(200).json({ message: 'Comentario ya publicado.' });
}

export async function deleteComment(req: AuthenticatedRequest, res: Response) {
  const user = req.auth!.userId;
  const id = req.params['commentId'];
  const filter = await accessiblePost(req.params['id'], user);
  if (!filter || !validId(id)) return notFound(res);
  const result = await Post.updateOne({ ...filter, comments: { $elemMatch: { _id: id, author: user } } },
    { $pull: { comments: { _id: id, author: user } } }, { timestamps: false });
  if (!result.modifiedCount) return notFound(res);
  return res.status(204).end();
}

export async function reportComment(req: AuthenticatedRequest, res: Response) {
  const user = req.auth!.userId;
  const id = req.params['commentId'];
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!reason || reason.length > 2000) return res.status(400).json({ message: 'Indica el motivo de la denuncia en un máximo de 2000 caracteres.' });
  const filter = await accessiblePost(req.params['id'], user);
  if (!filter || !validId(id)) return notFound(res);
  const blocked = await getBlockedUserIdsForViewer(user);
  const inactive = await User.distinct('_id', { deactivatedAt: { $ne: null } });
  const result = await Post.updateOne({
    ...filter,
    comments: { $elemMatch: { _id: id, author: { $nin: [user, ...blocked, ...inactive] }, 'reports.reporter': { $ne: user } } },
  }, { $push: { 'comments.$.reports': { reporter: user, reason } }, $inc: { 'comments.$.revision': 1 } }, { timestamps: false });
  if (!result.modifiedCount) return notFound(res);
  return res.status(201).json({ message: 'Denuncia enviada.' });
}

export async function setReaction(req: AuthenticatedRequest, res: Response) {
  const user = req.auth!.userId;
  const kind = req.body?.kind;
  if (kind !== null && !['like', 'love', 'funny'].includes(kind)) {
    return res.status(400).json({ message: 'Reacción no válida.' });
  }
  const filter = await accessiblePost(req.params['id'], user);
  if (!filter) return notFound(res);
  const userId = new Types.ObjectId(user);
  const result = await Post.updateOne(filter, [{
    $set: { reactions: { $concatArrays: [
      { $filter: { input: { $ifNull: ['$reactions', []] }, as: 'reaction', cond: { $ne: ['$$reaction.user', userId] } } },
      kind === null ? [] : [{ user: userId, kind }],
    ] } },
  }], { timestamps: false, updatePipeline: true });
  if (!result.matchedCount) return notFound(res);
  return res.status(204).end();
}

export async function deletePost(req: AuthenticatedRequest, res: Response) {
  const id = req.params['id'];
  if (!validId(id)) return notFound(res);
  const deleted = await Post.deleteOne({ _id: id, author: req.auth!.userId });
  if (!deleted.deletedCount) return notFound(res);
  res.status(204).end();
}

async function linkedPlan(value: unknown, user: string) {
  if (typeof value !== 'string') return null;
  const [kind, id, extra] = value.split(':');
  if (extra !== undefined || !validId(id)) return null;
  const finished = { _id: id, endsAt: { $lte: new Date() } };
  if (kind === 'event') {
    const registration = await Enrollment.findOne({ user, event: id, status: 'active', checkedIn: true })
      .select('reunionOptIn').lean();
    if (!registration) return null;
    const event = await Event.findOne({ ...finished, status: 'published' }).select('title startsAt createdBy').lean();
    if (event) {
      const { createdBy, ...plan } = event;
      return {
        plan: { ...plan, isCreator: String(createdBy) === user, reunionOptIn: registration.reunionOptIn === true },
        filter: { event: id, trip: null },
      };
    }
  }
  if (kind === 'trip' && await TripBooking.exists({ user, trip: id, status: 'active' })) {
    const plan = await Trip.findOne(finished).select('title startsAt').lean();
    if (plan) return { plan, filter: { event: null, trip: id } };
  }
  return null;
}

export async function setReunionPreference(req: AuthenticatedRequest, res: Response) {
  const user = req.auth!.userId;
  const event = req.params['id'];
  const enabled = req.body?.enabled;
  if (typeof enabled !== 'boolean') return res.status(400).json({ message: 'Preferencia no válida.' });
  if (!validId(event) || !await Event.exists({ _id: event, status: 'published', endsAt: { $lte: new Date() } })) {
    return res.status(404).json({ message: 'Muro no disponible.' });
  }
  const result = await Enrollment.updateOne(
    { event, user, status: 'active', checkedIn: true },
    { $set: { reunionOptIn: enabled } }, { timestamps: false },
  );
  if (!result.matchedCount) return res.status(404).json({ message: 'Muro no disponible.' });
  if (!enabled) {
    await Event.updateMany({ reunionOf: event, reunionUnreadBy: user },
      { $pull: { reunionUnreadBy: user } }, { timestamps: false });
  }
  res.json({ enabled });
}

export async function savePost(req: AuthenticatedRequest, res: Response) {
  const author = req.auth!.userId;
  const id = req.params['id'];
  if (id !== undefined && !validId(id)) return notFound(res);
  const { text = '', photos = [], audience, experience } = req.body ?? {};
  if (typeof text !== 'string' || text.length > 20000 || !validPhotos(photos) ||
      (!text.trim() && !photos.length) || !['private', 'attendees', 'followers'].includes(audience) ||
      (!id && audience === 'followers')) {
    return res.status(400).json({ message: 'Revisa el texto, las fotos y la audiencia de la publicación.' });
  }
  const link = await linkedPlan(experience, author);
  if (!link) return res.status(400).json({ message: 'No puedes vincular esta experiencia.' });
  const fields = { text: text.trim(), photos, audience, ...link.filter };
  if (!id) {
    const unreadBy = audience === 'attendees' ? await postRecipients(author, link.filter) : undefined;
    const post = await Post.create({ author, ...fields, unreadBy });
    return res.status(201).json({ id: post.id });
  }
  const updated = await Post.updateOne({
    _id: id, author, ...link.filter, ...(audience === 'followers' ? { audience: 'followers' as const } : {}),
  }, { $set: fields, ...(audience === 'private' ? { $unset: { unreadBy: 1 } } : {}) }, { runValidators: true });
  if (!updated.matchedCount) return notFound(res);
  res.status(204).end();
}

export async function reportPost(req: AuthenticatedRequest, res: Response) {
  const reporter = req.auth!.userId;
  const id = req.params['id'];
  if (!validId(id)) return notFound(res);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!reason || reason.length > 2000) {
    return res.status(400).json({ message: 'Indica el motivo de la denuncia en un máximo de 2000 caracteres.' });
  }
  const post = await Post.findById(id).select('event trip').lean();
  if (!post) return notFound(res);
  const link = await linkedPlan(post.event ? 'event:' + post.event : 'trip:' + post.trip, reporter);
  if (!link) return notFound(res);
  const result = await Post.updateOne({
    _id: id, ...link.filter, $and: [await visibleTo(reporter), { author: { $ne: reporter } }],
  }, { $push: { reports: { reporter, reason } }, $pull: { unreadBy: reporter } }, { timestamps: false });
  if (!result.matchedCount) return notFound(res);
  res.status(201).json({ message: 'Denuncia enviada.' });
}

export async function reportedPosts(_req: AuthenticatedRequest, res: Response) {
  const posts = await Post.find({ 'reports.0': { $exists: true } })
    .select('author text photos reports updatedAt audience')
    .populate('author', 'name').populate('reports.reporter', 'name')
    .sort({ _id: 1 }).limit(5).lean();
  // El autor puede haber sustituido el contenido tras la denuncia y marcado la edición como privada.
  res.json(posts.map(post => post.audience === 'private'
    ? { ...post, text: 'La publicación ahora es privada.', photos: [] }
    : post));
}

export async function reviewPost(req: AuthenticatedRequest, res: Response) {
  const id = req.params['id'];
  const { action, updatedAt, reports } = req.body ?? {};
  if (!validId(id) || !['keep', 'remove'].includes(action) || typeof updatedAt !== 'string' ||
      !Number.isFinite(Date.parse(updatedAt)) || !Number.isInteger(reports) || reports < 1) {
    return res.status(400).json({ message: 'Revisión no válida.' });
  }
  const filter = { _id: id, updatedAt: new Date(updatedAt), reports: { $size: reports } };
  const changed = action === 'remove'
    ? (await Post.deleteOne(filter)).deletedCount
    : (await Post.updateOne(filter, { $set: { reports: [] } }, { timestamps: false })).matchedCount;
  if (!changed) return res.status(409).json({ message: 'La publicación ha cambiado. Actualiza la lista.' });
  res.status(204).end();
}

export async function reportedComments(_req: AuthenticatedRequest, res: Response) {
  const posts = await Post.find({ 'comments.reports.0': { $exists: true } })
    .select('comments audience').populate('comments.author', 'name')
    .populate('comments.reports.reporter', 'name').sort({ _id: 1 }).lean();
  const comments = posts.flatMap(post => post.comments.filter(comment => comment.reports.length)
    .map(comment => ({
      postId: post._id, _id: comment._id, author: comment.author,
      text: post.audience === 'private' ? 'La publicación ahora es privada.' : comment.text,
      reports: comment.reports, revision: comment.revision,
    })));
  res.json(comments.slice(0, 5));
}

export async function reviewComment(req: AuthenticatedRequest, res: Response) {
  const id = req.params['id'];
  const commentId = req.params['commentId'];
  const { action, reports, revision } = req.body ?? {};
  if (!validId(id) || !validId(commentId) || !['keep', 'remove'].includes(action) ||
      !Number.isInteger(reports) || reports < 1 || !Number.isInteger(revision) || revision < 1) {
    return res.status(400).json({ message: 'Revisión no válida.' });
  }
  const filter = { _id: id, comments: { $elemMatch: { _id: commentId, revision, reports: { $size: reports } } } };
  const update = action === 'remove'
    ? { $pull: { comments: { _id: new Types.ObjectId(commentId) } } }
    : { $set: { 'comments.$.reports': [] }, $inc: { 'comments.$.revision': 1 } };
  const result = await Post.updateOne(filter, update, { timestamps: false });
  if (!result.modifiedCount) return res.status(409).json({ message: 'El comentario ha cambiado. Actualiza la lista.' });
  return res.status(204).end();
}
