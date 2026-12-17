import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Enrollment } from '../models/enrollment.model.js';
import { TripBooking } from '../models/trip-booking.model.js';

interface Plan {
  _id: unknown;
  title: string;
  startsAt: Date;
  endsAt: Date;
  updatedAt?: Date;
  status?: string;
}

export async function myAgenda(req: AuthenticatedRequest, res: Response) {
  const user = req.auth!.userId;
  const fields = 'title startsAt endsAt updatedAt';
  const [events, trips] = await Promise.all([
    Enrollment.find({ user }).select('event status updatedAt checkedIn absent')
      .populate<{ event: Plan | null }>({
        path: 'event', select: fields + ' status', match: { status: { $in: ['published', 'cancelled'] } },
      }).lean(),
    TripBooking.find({ user }).select('trip status updatedAt')
      .populate<{ trip: Plan | null }>('trip', fields).lean(),
  ]);

  function entry(kind: string, plan: Plan, item: { _id: unknown; status?: string; updatedAt?: Date }) {
    return {
      kind, id: plan._id, uid: kind + '-' + item._id + '@plandeando',
      title: plan.title, startsAt: plan.startsAt, endsAt: plan.endsAt,
      status: plan.status === 'cancelled' ? 'cancelled' : item.status ?? 'active',
      updatedAt: new Date(Math.max(+(plan.updatedAt ?? 0), +(item.updatedAt ?? 0))),
    };
  }

  res.json([
    ...events.flatMap(row => row.event ? [{
      ...entry('event', row.event, row),
      checkedIn: row.checkedIn === true,
      absent: row.absent === true,
    }] : []),
    ...trips.flatMap(row => row.trip ? [entry('trip', row.trip, row)] : []),
  ].sort((a, b) => +a.startsAt - +b.startsAt));
}
