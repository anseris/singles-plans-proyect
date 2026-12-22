import type { Request, Response } from 'express';
import { isObjectIdOrHexString, Types } from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Trip } from '../models/trip.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { parseTasks, taskStatus, taskView } from '../services/trip-tasks.js';

export async function departureTasks(req: Request, res: Response) {
  const id = req.params['id'];
  const trip = isObjectIdOrHexString(id)
    ? await Trip.findById(id).select('checklist checklistRevision').lean() : null;
  if (!trip) return res.sendStatus(404);
  const current = trip.checklist ?? [];
  const revision = trip.checklistRevision?.toString() ?? null;
  if (req.method === 'GET') return res.json({ revision, tasks: current.map(taskView) });
  if (req.body?.revision !== revision) return res.sendStatus(409);
  const tasks = parseTasks(req.body.tasks, current);
  if (!tasks) return res.status(400).json({ message: 'Revisa los títulos y las fechas de las tareas.' });
  const next = new Types.ObjectId();
  const result = await Trip.updateOne({ _id: trip._id, checklistRevision: revision },
    { $set: { checklist: tasks, checklistRevision: next } }, { timestamps: false });
  if (!result.matchedCount) return res.sendStatus(409);
  return res.json({ revision: next, tasks: tasks.map(taskView) });
}

export async function toggleTask(req: AuthenticatedRequest, res: Response) {
  const { id, taskId } = req.params;
  if (!isObjectIdOrHexString(id) || !isObjectIdOrHexString(taskId)) return res.sendStatus(404);
  if (typeof req.body?.done !== 'boolean') return res.sendStatus(400);
  const filter = { _id: id, user: req.auth!.userId, status: taskStatus };
  const booking = await TripBooking.findOne(filter).select('trip').lean();
  if (!booking || !await Trip.exists({ _id: booking.trip, 'checklist._id': taskId })) return res.sendStatus(404);
  const change = { completedTasks: new Types.ObjectId(String(taskId)) };
  const result = await TripBooking.updateOne(filter,
    req.body.done ? { $addToSet: change } : { $pull: change }, { timestamps: false });
  if (!result.matchedCount) return res.sendStatus(404);
  return res.json({ ok: true });
}
