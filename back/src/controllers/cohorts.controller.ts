import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { User } from '../models/user.model.js';
import { day, monday, productEvents, week, type ProductEvent } from '../services/product-events.js';

const minimum = 5;
const weeks = 12;
const ratio = (count: number, base: number) => ({
  count,
  base,
  percent: base ? Math.round((count * 1000) / base) / 10 : null,
});

// La clave semántica impide sumar dos veces un reintento o una observación repetida.
export function summarize(events: ProductEvent[], days: 7 | 30) {
  const members = new Set(events.filter((e) => e.action === 'signup').map((e) => e.actor));
  const plans = new Map<string, Set<string>>();
  const present = new Set<string>(),
    absent = new Set<string>(),
    unknown = new Set<string>();
  const interests = new Set<string>(),
    converted = new Set<string>(),
    cancelled = new Set<string>();
  for (const e of events) {
    if (!members.has(e.actor) || e.ageDays === null || e.ageDays < 0 || e.ageDays >= days) continue;
    const pair = e.actor + ':' + e.subject;
    switch (e.action) {
      case 'enrolled':
      case 'booked': {
        const ids = plans.get(e.actor) ?? new Set<string>();
        ids.add(e.subject);
        plans.set(e.actor, ids);
        break;
      }
      case 'interest':
        interests.add(pair);
        break;
      case 'converted':
        converted.add(pair);
        break;
      case 'present':
        present.add(pair);
        break;
      case 'absent':
        absent.add(pair);
        break;
      case 'unrecorded':
        unknown.add(pair);
        break;
      case 'cancelled':
        cancelled.add(pair);
        break;
    }
  }
  const returning = [...plans.values()].filter((ids) => ids.size >= 2).length;
  return {
    activation: ratio(plans.size, members.size),
    repeat: ratio(returning, plans.size),
    attendance: ratio(present.size, present.size + absent.size),
    unrecorded: unknown.size,
    conversion: ratio([...converted].filter((key) => interests.has(key)).length, interests.size),
    cancelled: cancelled.size,
  };
}

export async function cohortReport(now: Date) {
  const start = monday(now) - (weeks - 1) * week;
  const accounts = await User.find({
    role: 'user',
    deactivatedAt: null,
    createdAt: { $gte: new Date(start), $lte: now },
  })
    .select('createdAt')
    .sort({ createdAt: -1 })
    .lean();
  const groups = new Map<number, typeof accounts>();
  for (const account of accounts) {
    const from = monday(account.createdAt);
    const group = groups.get(from) ?? [];
    group.push(account);
    groups.set(from, group);
  }
  const rows = [];
  for (const [from, members] of groups) {
    const until = from + week;
    const small = members.length < minimum;
    const events: ProductEvent[] = [];
    if (!small && until + 7 * day <= +now) {
      for (let offset = 0; offset < members.length; offset += 500) {
        const batch = await productEvents(members.slice(offset, offset + 500), now);
        for (const event of batch) events.push(event);
      }
    }
    const result = (days: 7 | 30) => (small || until + days * day > +now ? null : summarize(events, days));
    rows.push({
      week: new Date(from),
      accounts: small ? null : members.length,
      missing: events.length ? events.filter((e) => e.action === 'missing').length : null,
      d7: result(7),
      d30: result(30),
    });
  }
  return { asOf: now, weeks, minimum, rows };
}

export async function cohorts(req: AuthenticatedRequest, res: Response) {
  if (!(await User.exists({ _id: req.auth!.userId, role: 'admin', deactivatedAt: null }))) {
    return res.status(403).json({ message: 'Se requiere una cuenta de administración activa.' });
  }
  return res.json(await cohortReport(new Date()));
}
