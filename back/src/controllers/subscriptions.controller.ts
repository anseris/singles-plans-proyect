import type { NextFunction, Response } from 'express';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { Group } from '../models/group.model.js';
import { PlanSettings } from '../models/plan-settings.model.js';
import { User } from '../models/user.model.js';
import {
  isSubscriptionPlan,
  lastDayOfMonth,
  processDueSubscriptionCancellations,
  type SubscriptionPlan,
} from '../services/subscriptions.js';

interface LeanGroup {
  _id: mongoose.Types.ObjectId;
  name: string;
  plan: SubscriptionPlan;
  proBillingPeriod?: 'monthly' | 'semiannual' | 'annual';
  createdAt: Date;
  subscriptionCancelAt: Date | null;
}

interface LeanEvent {
  _id: mongoose.Types.ObjectId;
  title: string;
  group: mongoose.Types.ObjectId;
  price: number;
  createdAt: Date;
}

interface EnrollmentCount {
  _id: mongoose.Types.ObjectId;
  count: number;
}

interface PaymentRecord {
  id: string;
  date: string;
  concept: string;
  amount: number;
  status: 'paid' | 'received';
  groupName: string;
}

const PLAN_LABELS: Record<SubscriptionPlan, string> = {
  standard: 'Estándar',
  pro: 'Pro',
};

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function addMonthsClamped(date: Date, months: number): Date {
  const year = date.getFullYear();
  const month = date.getMonth() + months;
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(date.getDate(), lastDay), date.getHours(), date.getMinutes());
}

function chargeDates(start: Date, end: Date, months: number): Date[] {
  const dates: Date[] = [];
  let index = 0;
  let next = addMonthsClamped(start, index);
  while (next.getTime() <= end.getTime() && index < 600) {
    dates.push(next);
    index += months;
    next = addMonthsClamped(start, index);
  }
  return dates;
}

function formattedDate(date: Date): string {
  return date.toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

async function loadPlanSettings() {
  const settings = await PlanSettings.findOneAndUpdate(
    { key: 'group-plans' },
    { $setOnInsert: { standardPrice: 2, standardFreeEvents: 3, proMonthlyPrice: 15, proSemiannualMonthlyPrice: 12, proAnnualMonthlyPrice: 10 } },
    { upsert: true, returnDocument: 'after' },
  ).lean();

  return {
    standardPrice: settings?.standardPrice ?? 2,
    standardFreeEvents: settings?.standardFreeEvents ?? 3,
    proMonthlyPrice: settings?.proMonthlyPrice ?? 15,
    proSemiannualMonthlyPrice: settings?.proSemiannualMonthlyPrice ?? 12,
    proAnnualMonthlyPrice: settings?.proAnnualMonthlyPrice ?? 10,
  };
}

export async function getOverview(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ message: 'La cuenta ya no existe.' });
      return;
    }

    await processDueSubscriptionCancellations();

    const [groups, planSettings, user] = await Promise.all([
      Group.find({ createdBy: userId }).sort({ createdAt: 1 }).lean<LeanGroup[]>(),
      loadPlanSettings(),
      User.findById(userId).select('name').lean(),
    ]);

    const groupIds = groups.map((group) => group._id);
    const events: LeanEvent[] = groupIds.length
      ? await Event.find({ group: { $in: groupIds } })
          .select('_id title group price createdAt')
          .sort({ createdAt: 1 })
          .lean<LeanEvent[]>()
      : [];

    const now = new Date();
    const eventsByGroup = new Map<string, LeanEvent[]>();
    for (const event of events) {
      const key = String(event.group);
      const current = eventsByGroup.get(key) ?? [];
      current.push(event);
      eventsByGroup.set(key, current);
    }

    const proOptions = {
      monthly: { price: planSettings.proMonthlyPrice, months: 1 },
      semiannual: { price: planSettings.proSemiannualMonthlyPrice, months: 6 },
      annual: { price: planSettings.proAnnualMonthlyPrice, months: 12 },
    };
    const subscriptions = groups.map((group) => {
      const isPro = group.plan === 'pro';
      const cancelAt = group.subscriptionCancelAt ? new Date(group.subscriptionCancelAt) : null;
      return {
        groupId: String(group._id),
        groupName: group.name,
        plan: group.plan,
        planLabel: PLAN_LABELS[group.plan],
        status: cancelAt ? ('cancelling' as const) : ('active' as const),
        billingCycle: isPro ? ('month' as const) : ('event' as const),
        proBillingPeriod: group.proBillingPeriod ?? 'monthly',
        price: isPro ? proOptions[group.proBillingPeriod ?? 'monthly'].price : planSettings.standardPrice,
        freeEvents: isPro ? 0 : planSettings.standardFreeEvents,
        eventsCount: eventsByGroup.get(String(group._id))?.length ?? 0,
        startedAt: new Date(group.createdAt).toISOString(),
        cancelAt: cancelAt ? cancelAt.toISOString() : null,
      };
    });

    const paymentsMade: PaymentRecord[] = [];
    for (const group of groups) {
      const groupEvents = eventsByGroup.get(String(group._id)) ?? [];
      if (group.plan === 'pro') {
        const cancelAt = group.subscriptionCancelAt
          ? new Date(group.subscriptionCancelAt)
          : null;
        const end = cancelAt && cancelAt.getTime() < now.getTime() ? cancelAt : now;
        const option = proOptions[group.proBillingPeriod ?? 'monthly'];
        for (const chargeDate of chargeDates(new Date(group.createdAt), end, option.months)) {
          paymentsMade.push({
            id: `plan:${group._id}:month:${chargeDate.toISOString().slice(0, 7)}`,
            date: chargeDate.toISOString(),
            concept: `Suscripción Pro · ${group.name}`,
            amount: roundCurrency(option.price * option.months),
            status: 'paid',
            groupName: group.name,
          });
        }
      } else {
        const chargeableEvents = groupEvents.slice(planSettings.standardFreeEvents);
        for (const event of chargeableEvents) {
          paymentsMade.push({
            id: `plan:${group._id}:event:${event._id}`,
            date: new Date(event.createdAt).toISOString(),
            concept: `Evento «${event.title}» · ${group.name}`,
            amount: roundCurrency(planSettings.standardPrice),
            status: 'paid',
            groupName: group.name,
          });
        }
      }
    }
    paymentsMade.sort((first, second) => second.date.localeCompare(first.date));

    const paidEvents = events.filter((event) => event.price > 0);
    const enrollmentCounts = paidEvents.length
      ? await Enrollment.aggregate<EnrollmentCount>([
          {
            $match: {
              event: { $in: paidEvents.map((event) => event._id) },
              status: { $ne: 'cancelled' },
            },
          },
          { $group: { _id: '$event', count: { $sum: 1 } } },
        ])
      : [];
    const countByEvent = new Map(
      enrollmentCounts.map((entry) => [String(entry._id), entry.count]),
    );
    const groupNamesById = new Map(groups.map((group) => [String(group._id), group.name]));
    const paymentsReceived: PaymentRecord[] = paidEvents.flatMap((event) => {
      const count = countByEvent.get(String(event._id)) ?? 0;
      if (count < 1) return [];
      return [
        {
          id: `received:${event._id}`,
          date: new Date(event.createdAt).toISOString(),
          concept: `Reservas de «${event.title}»`,
          amount: roundCurrency(event.price * count),
          status: 'received' as const,
          groupName: groupNamesById.get(String(event.group)) ?? '',
        },
      ];
    });
    paymentsReceived.sort((first, second) => second.date.localeCompare(first.date));

    const expiry = `${String(now.getMonth() + 1).padStart(2, '0')}/${String(
      now.getFullYear() + 3,
    ).slice(-2)}`;

    res.json({
      subscriptions,
      planSettings,
      paymentMethods: [
        {
          id: 'simulated-visa-4242',
          brand: 'Visa',
          last4: '4242',
          holder: user?.name ?? '',
          expiry,
          isDefault: true,
          simulated: true,
        },
      ],
      paymentsMade,
      paymentsReceived,
    });
  } catch (error) {
    next(error);
  }
}

export async function cancelSubscription(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const groupId = req.params['groupId'];
    if (!mongoose.isValidObjectId(groupId)) {
      res.status(404).json({ message: 'No se encontró la suscripción.' });
      return;
    }

    const group = await Group.findOne({ _id: groupId, createdBy: req.auth?.userId });
    if (!group) {
      res.status(404).json({ message: 'No se encontró la suscripción.' });
      return;
    }

    const alreadyScheduled = !!group.subscriptionCancelAt;
    if (!alreadyScheduled) {
      group.subscriptionCancelAt = lastDayOfMonth();
      await group.save();
    }

    const cancelAt = new Date(group.subscriptionCancelAt as Date);
    res.json({
      message: alreadyScheduled
        ? `La baja de «${group.name}» ya estaba programada. El grupo y sus eventos se eliminarán el ${formattedDate(cancelAt)}.`
        : `La suscripción de «${group.name}» se ha cancelado. El grupo y sus eventos se eliminarán el ${formattedDate(cancelAt)}.`,
      cancelAt: cancelAt.toISOString(),
    });
  } catch (error) {
    next(error);
  }
}

export async function changeSubscriptionPlan(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const groupId = req.params['groupId'];
    const plan = req.body['plan'];
    if (!mongoose.isValidObjectId(groupId)) {
      res.status(404).json({ message: 'No se encontró la suscripción.' });
      return;
    }
    if (!isSubscriptionPlan(plan)) {
      res.status(400).json({ message: 'Selecciona un plan válido.' });
      return;
    }

    const group = await Group.findOne({ _id: groupId, createdBy: req.auth?.userId });
    if (!group) {
      res.status(404).json({ message: 'No se encontró la suscripción.' });
      return;
    }

    if (group.plan === plan) {
      res.json({
        message: `El grupo «${group.name}» ya usa el plan ${PLAN_LABELS[plan]}.`,
        plan: group.plan,
      });
      return;
    }

    const hadScheduledCancellation = !!group.subscriptionCancelAt;
    group.plan = plan;
    if (hadScheduledCancellation) group.subscriptionCancelAt = null;
    await group.save();

    res.json({
      message: hadScheduledCancellation
        ? `El plan de «${group.name}» ahora es ${PLAN_LABELS[plan]} y se ha cancelado la baja programada.`
        : `El plan de «${group.name}» ahora es ${PLAN_LABELS[plan]}.`,
      plan: group.plan,
    });
  } catch (error) {
    next(error);
  }
}
