import type { Response } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { readAvailability, withPlan, type PlanKind } from '../services/plan-availability.js';

export function waitlist(kind: PlanKind) {
  return async (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params['id']);
    if (!isObjectIdOrHexString(id)) {
      res.status(404).json({ message: 'Plan no disponible.' });
      return;
    }
    if (req.method !== 'POST' && req.method !== 'DELETE') {
      res.json(await readAvailability(kind, id, req.auth?.userId));
      return;
    }
    const action = req.method === 'POST' ? 'join' : 'leave';
    const result = await withPlan(kind, id, state => state.refresh(req.auth?.userId, action));
    if (action === 'join' && !result.position) {
      res.status(409).json({ message: !result.available ? 'Este plan ya no está disponible.' :
        result.enrolled ? 'Ya tienes plaza.' :
        (result as any).registrationOpen === false ? 'La inscripción no está abierta en este momento.' :
        'No se pudo añadir la solicitud. Comprueba el aforo.' });
      return;
    }
    res.json(result);
  };
}
