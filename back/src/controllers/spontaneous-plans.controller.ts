import type { NextFunction, Response } from 'express';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { SpontaneousPlan } from '../models/spontaneous-plan.model.js';
import { User } from '../models/user.model.js';
import { UserReport } from '../models/user-report.model.js';
import { getHiddenUserIdsForViewer } from '../services/user-blocks.js';
import { removeFollows } from '../services/follows.js';

const MAX_WINDOW_MS = 24 * 60 * 60 * 1000;
const PAST_GRACE_MS = 15 * 60 * 1000;
const DURATION_MS = 3 * 60 * 60 * 1000;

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

export async function listSpontaneousPlans(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const now = new Date();
    const plans = await SpontaneousPlan.find({ status: 'active', expiresAt: { $gt: now } })
      .sort({ startsAt: 1, createdAt: 1 })
      .limit(50)
      .populate('createdBy', 'name avatarUrl')
      .lean();

    const hidden = req.auth?.userId ? await getHiddenUserIdsForViewer(req.auth.userId) : new Set<string>();
    const items = plans
      .filter((plan) => {
        const creator = plan.createdBy as unknown as { _id?: mongoose.Types.ObjectId } | null;
        const creatorId = creator?._id ? String(creator._id) : '';
        return !creatorId || !hidden.has(creatorId);
      })
      .map((plan) => {
        const creator = plan.createdBy as unknown as { _id?: mongoose.Types.ObjectId; name?: string; avatarUrl?: string } | null;
        const creatorId = creator?._id ? String(creator._id) : '';
        return {
          _id: String(plan._id),
          activity: plan.activity,
          zone: plan.zone,
          startsAt: plan.startsAt,
          expiresAt: plan.expiresAt,
          capacity: plan.capacity,
          status: plan.status,
          createdBy: {
            _id: creatorId,
            name: creator?.name ?? 'Usuario',
            avatarUrl: creator?.avatarUrl ?? '',
          },
          isMine: !!req.auth?.userId && creatorId === req.auth.userId,
          createdAt: plan.createdAt,
        };
      });

    res.json({ items, now });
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

    const plan = await SpontaneousPlan.create({
      activity,
      zone,
      startsAt,
      expiresAt: new Date(startsAt.getTime() + DURATION_MS),
      capacity,
      createdBy: userId,
      status: 'active',
    });

    const creator = await User.findById(userId).select('name avatarUrl').lean();
    res.status(201).json({
      _id: String(plan._id),
      activity: plan.activity,
      zone: plan.zone,
      startsAt: plan.startsAt,
      expiresAt: plan.expiresAt,
      capacity: plan.capacity,
      status: plan.status,
      createdBy: {
        _id: userId,
        name: creator?.name ?? 'Usuario',
        avatarUrl: creator?.avatarUrl ?? '',
      },
      isMine: true,
      createdAt: plan.createdAt,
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
    res.json({ message: 'Plan cancelado.' });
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
