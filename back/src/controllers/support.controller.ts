import type { NextFunction, Response } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { SupportTicket, helpTopics, ticketPriorities, ticketStates } from '../models/support-ticket.model.js';
import { User } from '../models/user.model.js';

const userFields = 'topic subject description status response createdAt updatedAt resolvedAt';
const adminFields = userFields + ' assignee revision priority dueAt managementNotes audit';
const staff = { role: 'admin', deactivatedAt: null } as const;
const pageSize = 10;

function text(value: unknown, limit: number) {
  if (typeof value !== 'string') return '';
  const clean = value.trim();
  return clean.length <= limit ? clean : '';
}

function parsePage(value: unknown) {
  return typeof value === 'string' && /^[1-9]\d{0,6}$/.test(value) ? Number(value) : NaN;
}

function parseDueAt(value: unknown): Date | null | undefined {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(value + 'T23:59:59.999Z');
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export async function activeSupportAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!await User.exists({ _id: req.auth!.userId, ...staff })) {
    return res.status(403).json({ message: 'Se requiere una cuenta de administraci��n activa.' });
  }
  next();
}

export async function createTicket(req: AuthenticatedRequest, res: Response) {
  const { topic, subject, description } = req.body ?? {};
  const title = text(subject, 120);
  const detail = text(description, 2000);
  if (!helpTopics.includes(topic) || !title || !detail) {
    return res.status(400).json({ message: 'Revisa el m��dulo, el asunto y la descripci��n.' });
  }
  const ticket = await SupportTicket.create({
    owner: req.auth!.userId, topic, subject: title, description: detail,
  });
  res.status(201).json({ id: ticket._id });
}

export function listTickets(admin: boolean) {
  return async (req: AuthenticatedRequest, res: Response) => {
    const { status, id, page = '1', priority, assignee, due } = req.query;
    const state = ticketStates.find(value => value === status);
    const level = ticketPriorities.find(value => value === priority);
    const dueFilter = ['overdue', 'scheduled', 'none'].includes(String(due)) ? String(due) : '';
    const assigneeFilter = typeof assignee === 'string' ? assignee : '';
    const pageNumber = parsePage(page);

    if ((status !== undefined && !state) ||
        (priority !== undefined && !level) ||
        (due !== undefined && !dueFilter) ||
        (assignee !== undefined && assigneeFilter !== 'none' && !isObjectIdOrHexString(assigneeFilter)) ||
        (id !== undefined && !isObjectIdOrHexString(id)) ||
        !Number.isInteger(pageNumber)) {
      return res.status(400).json({ message: 'Filtros de incidencias no vǭlidos.' });
    }

    const now = new Date();
    const and: Record<string, unknown>[] = [];
    if (!admin) and.push({ owner: req.auth!.userId });
    if (id) and.push({ _id: String(id) });
    if (state) and.push({ status: state });
    if (admin && level) and.push({ priority: level });
    if (admin && assigneeFilter === 'none') and.push({ $or: [{ assignee: { $exists: false } }, { assignee: null }] });
    if (admin && assigneeFilter && assigneeFilter !== 'none') and.push({ assignee: assigneeFilter });
    if (admin && dueFilter === 'overdue') and.push({ status: { $ne: 'resolved' }, dueAt: { $lt: now } });
    if (admin && dueFilter === 'scheduled') and.push({ dueAt: { $type: 'date' } });
    if (admin && dueFilter === 'none') and.push({ $or: [{ dueAt: { $exists: false } }, { dueAt: null }] });
    const filter: Record<string, unknown> = and.length ? { $and: and } : {};

    const [items, total, agents, metrics] = await Promise.all([
      SupportTicket.find(filter).select(admin ? adminFields : userFields)
        .sort({ updatedAt: -1, _id: -1 }).skip((pageNumber - 1) * pageSize).limit(pageSize).lean(),
      SupportTicket.countDocuments(filter),
      admin ? User.find(staff).select('name').sort({ name: 1 }).lean() : Promise.resolve(undefined),
      admin ? buildMetrics() : Promise.resolve(undefined),
    ]);

    res.json({ items, pages: Math.max(1, Math.ceil(total / pageSize)), agents, metrics });
  };
}

async function buildMetrics() {
  const now = new Date();
  const [summary] = await SupportTicket.aggregate<{
    counts: Array<{ total: number; open: number; assigned: number; resolved: number; overdue: number }>;
    response: Array<{ avgResponseHours: number | null; resolvedCount: number }>;
  }>([
    {
      $facet: {
        counts: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              open: { $sum: { $cond: [{ $eq: ['$status', 'open'] }, 1, 0] } },
              assigned: { $sum: { $cond: [{ $eq: ['$status', 'assigned'] }, 1, 0] } },
              resolved: { $sum: { $cond: [{ $eq: ['$status', 'resolved'] }, 1, 0] } },
              overdue: {
                $sum: {
                  $cond: [
                    { $and: [{ $ne: ['$status', 'resolved'] }, { $lt: ['$dueAt', now] }] },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ],
        response: [
          { $match: { status: 'resolved', resolvedAt: { $type: 'date' }, createdAt: { $type: 'date' } } },
          { $project: { hours: { $divide: [{ $subtract: ['$resolvedAt', '$createdAt'] }, 3600000] } } },
          { $group: { _id: null, avgResponseHours: { $avg: '$hours' }, resolvedCount: { $sum: 1 } } },
        ],
      },
    },
  ]);

  const counts = summary?.counts[0];
  const response = summary?.response[0];
  const avg = typeof response?.avgResponseHours === 'number' ? Math.round(response.avgResponseHours * 10) / 10 : null;
  return {
    total: counts?.total ?? 0,
    open: counts?.open ?? 0,
    assigned: counts?.assigned ?? 0,
    resolved: counts?.resolved ?? 0,
    overdue: counts?.overdue ?? 0,
    avgResponseHours: avg,
    resolvedCount: response?.resolvedCount ?? 0,
  };
}

export async function updateTicket(req: AuthenticatedRequest, res: Response) {
  const id = req.params['id'];
  const { action, revision, assignee, response, priority, dueAt, note, reason } = req.body ?? {};
  if (!isObjectIdOrHexString(id) || !Number.isSafeInteger(revision) || revision < 0) {
    return res.status(400).json({ message: 'Incidencia o versi��n no vǭlida.' });
  }
  const filter = { _id: id, revision };
  const by = req.auth!.userId;
  const at = new Date();
  let updated;

  if (action === 'assign') {
    if (!isObjectIdOrHexString(assignee) || !await User.exists({ _id: assignee, ...staff })) {
      return res.status(400).json({ message: 'Elige un responsable activo de administraci��n.' });
    }
    updated = await SupportTicket.updateOne({ ...filter, status: { $in: ['open', 'assigned'] } },
      { $set: { assignee, status: 'assigned' }, $push: { audit: { action: 'assigned', by, at, meta: String(assignee) } }, $inc: { revision: 1 } });
  } else if (action === 'resolve') {
    const reply = text(response, 2000);
    if (!reply) return res.status(400).json({ message: 'Escribe una respuesta para resolver la incidencia.' });
    updated = await SupportTicket.updateOne({ ...filter, status: 'assigned', assignee: by },
      {
        $set: { status: 'resolved', response: reply, resolvedAt: at, unread: true },
        $push: { audit: { action: 'resolved', by, at } },
        $inc: { revision: 1 },
      });
  } else if (action === 'reopen') {
    const why = text(reason, 500);
    if (!why) return res.status(400).json({ message: 'Indica el motivo de reapertura.' });
    updated = await SupportTicket.updateOne({ ...filter, status: 'resolved' },
      {
        $set: { status: 'assigned', unread: false },
        $unset: { resolvedAt: 1, response: 1 },
        $push: { audit: { action: 'reopened', by, at, meta: why } },
        $inc: { revision: 1 },
      });
  } else if (action === 'priority') {
    const level = ticketPriorities.find((value) => value === priority);
    if (!level) return res.status(400).json({ message: 'Elige una prioridad vǭlida.' });
    updated = await SupportTicket.updateOne(filter,
      { $set: { priority: level }, $push: { audit: { action: 'priority', by, at, meta: level } }, $inc: { revision: 1 } });
  } else if (action === 'due') {
    const parsed = parseDueAt(dueAt);
    if (parsed === undefined) return res.status(400).json({ message: 'Indica una fecha de vencimiento vǭlida.' });
    const update = parsed === null
      ? { $unset: { dueAt: 1 }, $push: { audit: { action: 'due', by, at, meta: 'none' } }, $inc: { revision: 1 } }
      : { $set: { dueAt: parsed }, $push: { audit: { action: 'due', by, at, meta: parsed.toISOString().slice(0, 10) } }, $inc: { revision: 1 } };
    updated = await SupportTicket.updateOne(filter, update);
  } else if (action === 'note') {
    const body = text(note, 2000);
    if (!body) return res.status(400).json({ message: 'Escribe una nota de gestión.' });
    updated = await SupportTicket.updateOne(filter,
      {
        $push: {
          managementNotes: { author: by, text: body, createdAt: at },
          audit: { action: 'note', by, at },
        },
        $inc: { revision: 1 },
      });
  } else {
    return res.status(400).json({ message: 'Revisa la acci��n solicitada.' });
  }

  if (!updated.modifiedCount) {
    return res.status(409).json({ message: 'Actualiza la bandeja y comprueba el estado y el responsable.' });
  }
  res.json({ ok: true });
}
