import type { NextFunction, Response } from 'express';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { SeatConflict } from '../services/event-enrollment.js';
import {
  notifySpontaneousPlanCancellation,
  notifySpontaneousPlanJoin,
  notifySpontaneousPlanLeave,
} from '../services/spontaneous-plan-notices.js';
import { SpontaneousPlan } from '../models/spontaneous-plan.model.js';
import { SpontaneousPlanEnrollment } from '../models/spontaneous-plan-enrollment.model.js';
import { User } from '../models/user.model.js';
import { UserReport } from '../models/user-report.model.js';
import { getHiddenUserIdsForViewer, isBlockedBetween } from '../services/user-blocks.js';
import { removeFollows } from '../services/follows.js';

const MAX_WINDOW_MS = 24 * 60 * 60 * 1000;
const PAST_GRACE_MS = 15 * 60 * 1000;
const DURATION_MS = 3 * 60 * 60 * 1000;
const MAX_ACTIVE_CREATED = 3;
const MAX_CREATES_PER_DAY = 5;
const MAX_JOINS_PER_HOUR = 10;

interface CreatorProfile {
  _id?: mongoose.Types.ObjectId | string;
  name?: string;
  avatarUrl?: string;
}

interface PlanRow {
  _id: mongoose.Types.ObjectId;
  activity: string;
  zone: string;
  meetingPoint?: string;
  startsAt: Date;
  expiresAt: Date;
  capacity: number;
  enrolledCount: number;
  createdBy: CreatorProfile | mongoose.Types.ObjectId;
  status: string;
  createdAt?: Date;
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function parseStartsAt(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function isVisible(plan: { status: string; expiresAt: Date }, now: Date): boolean {
  return plan.status === 'active' && plan.expiresAt.getTime() > now.getTime();
}

function creatorIdOf(createdBy: PlanRow['createdBy']): string {
  if (createdBy && typeof createdBy === 'object' && '_id' in createdBy && createdBy._id) {
    return String(createdBy._id);
  }
  return String(createdBy ?? '');
}

function serializePlan(
  plan: PlanRow,
  viewerId: string | undefined,
  enrolled: boolean,
  meetingPoint?: string,
) {
  const creator = plan.createdBy && typeof plan.createdBy === 'object' && 'name' in plan.createdBy
    ? plan.createdBy
    : null;
  const ownerId = creatorIdOf(plan.createdBy);
  const isMine = !!viewerId && ownerId === viewerId;
  const isEnrolled = !!viewerId && (isMine || enrolled);
  const enrolledCount = plan.enrolledCount ?? 0;
  return {
    _id: String(plan._id),
    activity: plan.activity,
    zone: plan.zone,
    startsAt: plan.startsAt,
    expiresAt: plan.expiresAt,
    capacity: plan.capacity,
    enrolledCount,
    availableSeats: Math.max(0, plan.capacity - enrolledCount),
    status: plan.status,
    createdBy: {
      _id: ownerId,
      name: creator?.name ?? 'Usuario',
      avatarUrl: creator?.avatarUrl ?? '',
    },
    isMine,
    isEnrolled,
    ...(isEnrolled && meetingPoint ? { meetingPoint } : {}),
    createdAt: plan.createdAt,
  };
}

/** Solo se carga el punto de encuentro para el creador y las personas con plaza activa. */
async function privateMeetingPoints(
  viewerId: string | undefined,
  planIds: string[],
  enrolledIds: Set<string>,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (!viewerId || !planIds.length) return result;
  const plans = await SpontaneousPlan.find({ _id: { $in: planIds }, createdBy: viewerId })
    .select('+meetingPoint')
    .lean();
  for (const plan of plans) result.set(String(plan._id), plan.meetingPoint);
  const memberIds = planIds.filter(id => enrolledIds.has(id) && !result.has(id));
  if (memberIds.length) {
    const memberPlans = await SpontaneousPlan.find({ _id: { $in: memberIds } })
      .select('+meetingPoint')
      .lean();
    for (const plan of memberPlans) result.set(String(plan._id), plan.meetingPoint);
  }
  return result;
}

/** Reserva atómica de plaza, con compensación si falla la membresía (patrón activateEventSeat). */
async function activateSpontaneousSeat(planId: string, userId: string): Promise<void> {
  const now = new Date();
  const reserved = await SpontaneousPlan.findOneAndUpdate(
    {
      _id: planId,
      status: 'active',
      expiresAt: { $gt: now },
      startsAt: { $gt: now },
      $expr: { $lt: ['$enrolledCount', '$capacity'] },
    },
    { $inc: { enrolledCount: 1 } },
    { returnDocument: 'after' },
  );
  if (!reserved) {
    throw new SeatConflict('No quedan plazas o el plan ya ha caducado.');
  }
  let activated = false;
  try {
    await SpontaneousPlanEnrollment.findOneAndUpdate(
      { plan: planId, user: userId },
      {
        $set: { status: 'active' },
        $setOnInsert: { plan: planId, user: userId },
        $unset: { noticeId: 1, ownerNoticeId: 1, ownerNoticeMessage: 1 },
      },
      { upsert: true, new: true, runValidators: true },
    );
    activated = true;
  } catch (error) {
    if (activated) {
      await SpontaneousPlanEnrollment.updateOne(
        { plan: planId, user: userId },
        { $set: { status: 'cancelled' } },
      );
    }
    await SpontaneousPlan.updateOne({ _id: planId }, { $inc: { enrolledCount: -1 } });
    throw error;
  }
}

export async function listSpontaneousPlans(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const now = new Date();
    const viewerId = req.auth?.userId;
    const [plans, myEnrollments, hidden] = await Promise.all([
      SpontaneousPlan.find({ status: 'active', expiresAt: { $gt: now } })
        .sort({ startsAt: 1, createdAt: 1 })
        .limit(50)
        .populate('createdBy', 'name avatarUrl')
        .lean<PlanRow[]>(),
      viewerId
        ? SpontaneousPlanEnrollment.find({ user: viewerId, status: 'active' }).select('plan').lean()
        : Promise.resolve([]),
      viewerId ? getHiddenUserIdsForViewer(viewerId) : Promise.resolve(new Set<string>()),
    ]);

    const enrolledIds = new Set(myEnrollments.map(row => String(row.plan)));
    const visible = plans.filter(plan => !hidden.has(creatorIdOf(plan.createdBy)));
    const meetingPoints = await privateMeetingPoints(
      viewerId,
      visible.map(plan => String(plan._id)),
      enrolledIds,
    );
    const items = visible.map(plan => serializePlan(
      plan,
      viewerId,
      enrolledIds.has(String(plan._id)),
      meetingPoints.get(String(plan._id)),
    ));
    res.json({ items, now });
  } catch (error) {
    next(error);
  }
}

export async function getSpontaneousPlan(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    const viewerId = req.auth?.userId;
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    const plan = await SpontaneousPlan.findById(id)
      .populate('createdBy', 'name avatarUrl')
      .lean<PlanRow | null>();
    if (!plan || !isVisible(plan, new Date())) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    const ownerId = creatorIdOf(plan.createdBy);
    const hidden = viewerId ? await getHiddenUserIdsForViewer(viewerId) : new Set<string>();
    if (hidden.has(ownerId)) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    const enrollment = viewerId
      ? await SpontaneousPlanEnrollment.findOne({ plan: id, user: viewerId, status: 'active' }).lean()
      : null;
    const meetingPoints = await privateMeetingPoints(
      viewerId,
      [id],
      enrollment ? new Set([id]) : new Set(),
    );
    res.json(serializePlan(plan, viewerId, !!enrollment, meetingPoints.get(id)));
  } catch (error) {
    next(error);
  }
}

export async function createSpontaneousPlan(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }

    const activity = cleanText(req.body?.['activity'], 120);
    const zone = cleanText(req.body?.['zone'], 120);
    const meetingPoint = cleanText(req.body?.['meetingPoint'], 200);
    const startsAt = parseStartsAt(req.body?.['startsAt']);
    const capacity = Number(req.body?.['capacity']);

    if (!activity) {
      res.status(400).json({ message: 'Indica la actividad.' });
      return;
    }
    if (!zone) {
      res.status(400).json({ message: 'Indica la zona aproximada.' });
      return;
    }
    if (!meetingPoint) {
      res.status(400).json({ message: 'Indica el punto de encuentro.' });
      return;
    }
    if (typeof req.body?.['meetingPoint'] === 'string' && req.body['meetingPoint'].trim().length > 200) {
      res.status(400).json({ message: 'El punto de encuentro es demasiado largo.' });
      return;
    }
    if (!startsAt) {
      res.status(400).json({ message: 'Indica una hora válida.' });
      return;
    }
    const now = Date.now();
    if (startsAt.getTime() < now - PAST_GRACE_MS) {
      res.status(400).json({ message: 'La hora debe ser actual o posterior.' });
      return;
    }
    if (startsAt.getTime() > now + MAX_WINDOW_MS) {
      res.status(400).json({ message: 'Los planes espontáneos son para hoy o las próximas 24 horas.' });
      return;
    }
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 500) {
      res.status(400).json({ message: 'Indica un aforo válido (entre 1 y 500).' });
      return;
    }

    // Límites de abuso: evitan publicaciones masivas y reaparición continua.
    const [activeCreated, createdToday] = await Promise.all([
      SpontaneousPlan.countDocuments({ createdBy: userId, status: 'active', expiresAt: { $gt: new Date() } }),
      SpontaneousPlan.countDocuments({ createdBy: userId, createdAt: { $gt: new Date(now - MAX_WINDOW_MS) } }),
    ]);
    if (activeCreated >= MAX_ACTIVE_CREATED || createdToday >= MAX_CREATES_PER_DAY) {
      res.status(429).json({ message: 'Has publicado demasiados planes espontáneos. Espera antes de crear otro.' });
      return;
    }

    const plan = await SpontaneousPlan.create({
      activity,
      zone,
      meetingPoint,
      startsAt,
      expiresAt: new Date(startsAt.getTime() + DURATION_MS),
      capacity,
      enrolledCount: 1,
      createdBy: userId,
      status: 'active',
    });
    try {
      await SpontaneousPlanEnrollment.create({ plan: plan._id, user: userId, status: 'active' });
    } catch (error) {
      await SpontaneousPlan.deleteOne({ _id: plan._id });
      throw error;
    }

    const creator = await User.findById(userId).select('name avatarUrl').lean();
    res.status(201).json(serializePlan(
      {
        ...plan.toObject(),
        createdBy: {
          _id: userId,
          name: creator?.name ?? 'Usuario',
          avatarUrl: creator?.avatarUrl ?? '',
        },
      } as PlanRow,
      userId,
      true,
      meetingPoint,
    ));
  } catch (error) {
    next(error);
  }
}

export async function enrollSpontaneousPlan(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!userId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }

    const plan = await SpontaneousPlan.findById(id).populate('createdBy', 'name avatarUrl').lean<PlanRow | null>();
    const now = new Date();
    if (!plan || !isVisible(plan, now) || plan.startsAt.getTime() <= now.getTime()) {
      res.status(404).json({ message: 'No se encontró el plan o ya ha caducado.' });
      return;
    }
    const ownerId = creatorIdOf(plan.createdBy);
    if (ownerId === userId) {
      res.status(409).json({ message: 'Ya eres el creador de este plan.' });
      return;
    }
    if (await isBlockedBetween(userId, ownerId)) {
      res.status(403).json({ message: 'No puedes apuntarte a este plan.' });
      return;
    }

    const [recentJoins, existing] = await Promise.all([
      SpontaneousPlanEnrollment.countDocuments({ user: userId, createdAt: { $gt: new Date(now.getTime() - 60 * 60 * 1000) } }),
      SpontaneousPlanEnrollment.findOne({ plan: id, user: userId }).select('status').lean(),
    ]);
    if (existing?.status === 'active') {
      res.status(409).json({ message: 'Ya tienes una plaza en este plan.' });
      return;
    }
    if (recentJoins >= MAX_JOINS_PER_HOUR) {
      res.status(429).json({ message: 'Has alcanzado el límite de planes espontáneos por hora.' });
      return;
    }

    try {
      await activateSpontaneousSeat(id, userId);
    } catch (error) {
      if (error instanceof SeatConflict) {
        res.status(409).json({ message: error.message });
        return;
      }
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        res.status(409).json({ message: 'Ya tienes una plaza en este plan.' });
        return;
      }
      throw error;
    }

    const privatePlan = await SpontaneousPlan.findById(id).select('+meetingPoint').lean();
    const user = await User.findById(userId).select('name').lean();
    try {
      await notifySpontaneousPlanJoin(plan, userId, user?.name ?? 'Alguien', privatePlan?.meetingPoint ?? '');
    } catch {
      // Un fallo de avisos no invalida la plaza confirmada.
    }
    const updated = await SpontaneousPlan.findById(id).populate('createdBy', 'name avatarUrl').lean<PlanRow>();
    if (!updated) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    res.status(201).json(serializePlan(updated, userId, true, privatePlan?.meetingPoint));
  } catch (error) {
    next(error);
  }
}

export async function leaveSpontaneousPlan(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!userId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }

    const plan = await SpontaneousPlan.findById(id).populate('createdBy', 'name avatarUrl').lean<PlanRow | null>();
    if (!plan) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    if (creatorIdOf(plan.createdBy) === userId) {
      res.status(409).json({ message: 'Eres el creador del plan; cancélalo si ya no va a celebrarse.' });
      return;
    }
    const enrollment = await SpontaneousPlanEnrollment.findOneAndUpdate(
      { plan: id, user: userId, status: 'active' },
      { $set: { status: 'cancelled' }, $unset: { noticeId: 1 } },
      { new: true },
    );
    if (!enrollment) {
      res.status(404).json({ message: 'No tienes una plaza activa en este plan.' });
      return;
    }
    await SpontaneousPlan.updateOne(
      { _id: id, enrolledCount: { $gt: 0 } },
      { $inc: { enrolledCount: -1 } },
    );

    const user = await User.findById(userId).select('name').lean();
    try {
      await notifySpontaneousPlanLeave(plan, userId, user?.name ?? 'Alguien');
    } catch {
      // Un fallo de avisos no invalida la baja.
    }
    const updated = await SpontaneousPlan.findById(id).populate('createdBy', 'name avatarUrl').lean<PlanRow>();
    res.json({
      message: 'Has dejado el plan. El punto de encuentro ya no estará disponible.',
      ...(updated ? { plan: serializePlan(updated, userId, false) } : {}),
    });
  } catch (error) {
    next(error);
  }
}

export async function cancelSpontaneousPlan(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!userId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }

    const plan = await SpontaneousPlan.findById(id);
    if (!plan) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }

    const isOwner = String(plan.createdBy) === userId;
    const isAdmin = req.auth?.role === 'admin';
    if (!isOwner && !isAdmin) {
      res.status(403).json({ message: 'No tienes permiso para cancelar este plan.' });
      return;
    }
    if (plan.status === 'cancelled') {
      res.status(200).json({ message: 'El plan ya estaba cancelado.' });
      return;
    }
    if (!isVisible(plan, new Date())) {
      res.status(409).json({ message: 'El plan ya ha caducado.' });
      return;
    }

    plan.status = 'cancelled';
    await plan.save();
    await notifySpontaneousPlanCancellation(plan, userId);
    res.json({ message: 'Plan cancelado. Se ha avisado a las personas apuntadas.' });
  } catch (error) {
    next(error);
  }
}

export async function reportSpontaneousPlan(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.auth?.userId;
    const id = typeof req.params['id'] === 'string' ? req.params['id'] : '';
    if (!userId) {
      res.status(401).json({ message: 'No autenticado.' });
      return;
    }
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    const reason = typeof req.body?.['reason'] === 'string' ? req.body['reason'].trim() : '';
    if (!reason) {
      res.status(400).json({ message: 'Indica el motivo de la denuncia.' });
      return;
    }
    if (reason.length > 2000) {
      res.status(400).json({ message: 'El motivo de la denuncia es demasiado largo.' });
      return;
    }

    const plan = await SpontaneousPlan.findById(id).select('createdBy status expiresAt activity').lean();
    if (!plan || !isVisible(plan, new Date())) {
      res.status(404).json({ message: 'No se encontró el plan.' });
      return;
    }
    const targetId = String(plan.createdBy);
    if (targetId === userId) {
      res.status(400).json({ message: 'No puedes denunciar tu propio plan.' });
      return;
    }
    const target = await User.findOne({ _id: targetId }).select('_id').lean();
    if (!target) {
      res.status(404).json({ message: 'Usuario no encontrado.' });
      return;
    }

    await UserReport.create({
      reporter: userId,
      reported: targetId,
      reason: `[Plan espontáneo: ${plan.activity}] ${reason}`.slice(0, 2000),
    });
    await removeFollows(userId, targetId);
    res.status(201).json({ message: 'Denuncia enviada. El equipo de administración la revisará.' });
  } catch (error) {
    next(error);
  }
}
