import { createMailer, readSmtpConfig } from './smtp.js';

export function isShareEmailConfigured(): boolean {
  return readSmtpConfig() !== null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface EventShareEmailInput {
  to: string;
  eventTitle: string;
  eventLocation: string;
  startsAt: Date;
  eventUrl: string;
  kind?: 'evento' | 'viaje';
}

export async function sendEventShareEmail(input: EventShareEmailInput): Promise<void> {
  const config = readSmtpConfig();
  if (!config) {
    throw new Error('El envío de correos no está configurado.');
  }

  const transporter = createMailer(config);

  const dateLabel = new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Europe/Madrid',
  }).format(input.startsAt);
  const locationLine = input.eventLocation ? ` en ${input.eventLocation}` : '';
  const safeTitle = escapeHtml(input.eventTitle);
  const safeLocation = escapeHtml(locationLine);
  const safeDate = escapeHtml(dateLabel);
  const safeUrl = escapeHtml(input.eventUrl);
  const subjectTitle = input.eventTitle.replace(/[\r\n]+/g, ' ').trim();

  await transporter.sendMail({
    from: config.from,
    to: input.to,
    subject: `${subjectTitle}: te comparto este plan`,
    text: `Te comparto este plan de Plandeando:\n\n${input.eventTitle}${locationLine}\n${dateLabel}\n\nMás información: ${input.eventUrl}`,
    html: `<p>Te comparto este plan de Plandeando:</p><p><strong>${safeTitle}</strong>${safeLocation}<br>${safeDate}</p><p><a href="${safeUrl}">Ver el ${input.kind ?? 'evento'}</a></p>`,
  });
}
