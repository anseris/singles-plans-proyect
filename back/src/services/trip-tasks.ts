import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { TripBooking } from '../models/trip-booking.model.js';
import { localDate } from './notification-time.js';

export interface TripTask {
  _id: Types.ObjectId;
  title: string;
  dueDate: string;
  documentKind: '' | 'document' | 'voucher';
  revision: Types.ObjectId;
}

export const taskStatus = { $in: ['active', 'pre_reserved'] as Array<'active' | 'pre_reserved'> };

export function taskView(task: TripTask) {
  return { id: String(task._id), title: task.title, dueDate: task.dueDate, documentKind: task.documentKind };
}

export function parseTasks(input: unknown, previous: TripTask[]) {
  if (!Array.isArray(input) || input.length > 50) return null;
  const tasks: TripTask[] = [];
  for (const row of input) {
    if (!row || typeof row !== 'object' ||
        Object.keys(row).some(key => !['id', 'title', 'dueDate', 'documentKind'].includes(key))) return null;
    const { id, dueDate, documentKind = '' } = row;
    const title = typeof row.title === 'string' ? row.title.trim() : '';
    if (!title || title.length > 120 || typeof dueDate !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return null;
    const date = new Date(dueDate + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== dueDate || !['', 'voucher', 'document'].includes(documentKind)) return null;
    const old = previous.find(task => String(task._id) === id);
    if (id !== undefined && (!old || tasks.some(task => String(task._id) === id))) return null;
    const unchanged = old && old.title === title && old.dueDate === dueDate && old.documentKind === documentKind;
    tasks.push({ _id: old?._id ?? new Types.ObjectId(), title, dueDate, documentKind,
      revision: unchanged ? old.revision : new Types.ObjectId() });
  }
  return tasks;
}

// Un recordatorio de vencimiento sustituye al aviso inicial pendiente.
export async function taskNotices(user: string, zone: string, now: Date) {
  const today = localDate(now, zone);
  const bookings = await TripBooking.find({ user, status: taskStatus })
    .select('trip completedTasks taskReads')
    .populate<{ trip: { title: string; checklist?: TripTask[] } | null }>({
      path: 'trip', select: 'title checklist', match: { 'checklist.0': { $exists: true } },
    }).lean();
  return bookings.flatMap(booking => (booking.trip?.checklist ?? []).flatMap(task => {
    if (booking.completedTasks?.some(done => done.equals(task._id))) return [];
    const due = today >= task.dueDate;
    const id = createHash('sha256').update([booking._id, task.revision, due].join(':')).digest('hex').slice(0, 24);
    if (booking.taskReads?.includes(id)) return [];
    return [{ id, reservationId: booking._id, read: false, title: 'Tareas · ' + booking.trip!.title,
      message: due ? 'Tienes una tarea pendiente cuya fecha límite ha llegado.' : 'Hay una tarea nueva o actualizada en tu reserva.' }];
  }));
}
