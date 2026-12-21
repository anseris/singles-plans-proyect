import type { NextFunction, Response } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { SupportTicket, helpTopics, ticketStates } from '../models/support-ticket.model.js';
import { User } from '../models/user.model.js';

const fields = 'topic subject description status response createdAt updatedAt resolvedAt';
const adminFields = fields + ' assignee revision';
const staff = { role: 'admin', deactivatedAt: null } as const;
const pageSize = 10;

function text(value: unknown, limit: number) {
  if (typeof value !== 'string') return '';
  const clean = value.trim();
  return clean.length <= limit ? clean : '';
}

export async function activeSupportAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!await User.exists({ _id: req.auth!.userId, ...staff })) {
    return res.status(403).json({ message: 'Se requiere una cuenta de administración activa.' });
  }
  next();
}

export async function createTicket(req: AuthenticatedRequest, res: Response) {
  const { topic, subject, description } = req.body ?? {};
  const title = text(subject, 120);
  const detail = text(description, 2000);
  if (!helpTopics.includes(topic) || !title || !detail) {
    return res.status(400).json({ message: 'Revisa el módulo, el asunto y la descripción.' });
  }
  const ticket = await SupportTicket.create({
    owner: req.auth!.userId, topic, subject: title, description: detail,
  });
  res.status(201).json({ id: ticket._id });
}

export function listTickets(admin: boolean) {
  return async (req: AuthenticatedRequest, res: Response) => {
    const { status, id, page = '1' } = req.query;
    const state = ticketStates.find(value => value === status);
    if ((status !== undefined && !state) ||
        (id !== undefined && !isObjectIdOrHexString(id)) ||
        typeof page !== 'string' || !/^[1-9]\d{0,6}$/.test(page)) {
      return res.status(400).json({ message: 'Filtros de incidencias no válidos.' });
    }
    const filter = {
      ...(!admin && { owner: req.auth!.userId }),
      ...(id && { _id: String(id) }),
      ...(state && { status: state }),
    };
    const [items, total, agents] = await Promise.all([
      SupportTicket.find(filter).select(admin ? adminFields : fields)
        .sort({ updatedAt: -1, _id: -1 }).skip((Number(page) - 1) * pageSize).limit(pageSize).lean(),
      SupportTicket.countDocuments(filter),
      admin ? User.find(staff).select('name').sort({ name: 1 }).lean() : undefined,
    ]);
    res.json({ items, pages: Math.ceil(total / pageSize), agents });
  };
}

export async function updateTicket(req: AuthenticatedRequest, res: Response) {
  const id = req.params['id'];
  const { action, revision, assignee, response } = req.body ?? {};
  if (!isObjectIdOrHexString(id) || !Number.isSafeInteger(revision) || revision < 0) {
    return res.status(400).json({ message: 'Incidencia o versión no válida.' });
  }
  const filter = { _id: id, revision };
  let updated;
  if (action === 'assign') {
    if (!isObjectIdOrHexString(assignee) || !await User.exists({ _id: assignee, ...staff })) {
      return res.status(400).json({ message: 'Elige un responsable activo de administración.' });
    }
    updated = await SupportTicket.updateOne({ ...filter, status: { $in: ['open', 'assigned'] } },
      { $set: { assignee, status: 'assigned' }, $inc: { revision: 1 } });
  } else if (action === 'resolve' && text(response, 2000)) {
    updated = await SupportTicket.updateOne({ ...filter, status: 'assigned', assignee: req.auth!.userId },
      { $set: { status: 'resolved', response: response.trim(), resolvedAt: new Date(), unread: true },
        $inc: { revision: 1 } });
  } else {
    return res.status(400).json({ message: 'Revisa la acción y la respuesta.' });
  }
  if (!updated.modifiedCount) {
    return res.status(409).json({ message: 'Actualiza la bandeja y comprueba el estado y el responsable.' });
  }
  res.json({ ok: true });
}
