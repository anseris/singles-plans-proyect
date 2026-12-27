import { createMailer, readSmtpConfig } from './smtp.js';

import { brandedEmail } from './email-template.js';

export function isShareEmailConfigured(): boolean {
  return readSmtpConfig() !== null;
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
  const subjectTitle = input.eventTitle.replace(/[\r\n]+/g, ' ').trim();

  await transporter.sendMail({
    from: config.from,
    to: input.to,
    subject: `${subjectTitle}: te comparto este plan`,
    text: `Te comparto este plan de Plandeando:\n\n${input.eventTitle}${locationLine}\n${dateLabel}\n\nMás información: ${input.eventUrl}`,
    ...brandedEmail({
      category: 'Te comparto este plan de Plandeando',
      title: input.eventTitle,
      message: [input.eventLocation, dateLabel].filter(Boolean).join('\n'),
      action: { label: 'Ver el ' + (input.kind ?? 'evento'), url: input.eventUrl },
    }),
  });
}
