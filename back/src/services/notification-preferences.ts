import { User } from '../models/user.model.js';
import { profileZone, silent, weeklySlot } from './notification-time.js';
import { sendUserNotificationEmailSafe, type UserNotificationEmailInput } from './user-notification-email.js';

export const defaults = {
  eventReminderBell: true, eventReminderEmail: true, eventChangeBell: true, eventChangeEmail: true,
  requestsBell: true, requestsEmail: true, activityBell: true, activityEmail: true,
  wallBell: true, reunionsBell: true, remindersBell: true, remindersEmail: true, reviewsEmail: true,
  quiet: false, start: '22:00', end: '08:00', weekly: false, weekday: 1, time: '09:00',
};
export type Preferences = typeof defaults;
export type MailKind = 'requests' | 'activity' | 'reviews';
export const mailLabels = {
  requests: 'Solicitudes de seguimiento', activity: 'Inscripciones de personas que sigues',
  reviews: 'Valoraciones y respuestas',
};

export function validPreferences(input: unknown): input is Preferences {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const data = input as Preferences;
  return Object.keys(data).length === Object.keys(defaults).length &&
    (Object.keys(defaults) as (keyof Preferences)[]).every(key => typeof data[key] === typeof defaults[key]) &&
    [data.start, data.end, data.time].every(time => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) &&
    data.start !== data.end && Number.isInteger(data.weekday) && data.weekday >= 0 && data.weekday <= 6;
}

export function preferences(user: { notifications?: unknown; timezone?: string | null } | null) {
  const settings = { ...defaults, ...(user?.notifications as Partial<Preferences>) };
  return { settings, zone: profileZone(user?.timezone) };
}

export async function savePreferences(id: string, settings: Preferences, now = new Date()) {
  const user = await User.findOne({ _id: id, deactivatedAt: null }).select('timezone notifications').lean();
  if (!user) return null;
  const { zone, settings: previous } = preferences(user);
  const reset = settings.weekly && (!previous.weekly || previous.time !== settings.time ||
    previous.weekday !== settings.weekday);
  const unset: Record<string, 1> = {};
  for (const kind of Object.keys(mailLabels) as MailKind[]) {
    if (!settings[`${kind}Email`]) unset['notificationQueue.' + kind] = 1;
  }
  const result = await User.updateOne({ _id: id, deactivatedAt: null }, {
    $set: { notifications: settings, ...(reset && { notificationSlot: weeklySlot(settings, zone, now) }) },
    $unset: unset,
  });
  return result.matchedCount ? { settings, zone } : null;
}

// Los avisos operativos siguen usando directamente el envío SMTP existente.
export async function optionalMail(id: string, kind: MailKind, mail: UserNotificationEmailInput, now = new Date()) {
  try {
    const user = await User.findOne({ _id: id, deactivatedAt: null }).select('notifications timezone email').lean();
    if (!user) return;
    const { settings, zone } = preferences(user);
    if (!settings[`${kind}Email`]) return;
    if (settings.weekly || silent(settings, zone, now)) {
      await User.updateOne({ _id: id, deactivatedAt: null, [`notifications.${kind}Email`]: { $ne: false } },
        { $inc: { ['notificationQueue.' + kind]: 1 } }, { timestamps: false });
      return;
    }
    const delivery = sendUserNotificationEmailSafe({ ...mail, to: user.email });
    if (kind === 'reviews') await delivery;
  } catch {
    console.error('No se pudo procesar el aviso opcional.');
  }
}
