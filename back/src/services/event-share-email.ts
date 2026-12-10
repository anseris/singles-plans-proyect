import nodemailer from 'nodemailer';

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
}

function readSmtpConfig(): SmtpConfig | null {
  const host = process.env['SMTP_HOST'];
  const user = process.env['SMTP_USER'];
  const password = process.env['SMTP_PASSWORD'];
  const from = process.env['SMTP_FROM'];
  const port = Number(process.env['SMTP_PORT'] ?? 587);
  if (!host || !user || !password || !from || !Number.isInteger(port) || port < 1) {
    return null;
  }
  return { host, port, secure: port === 465, user, password, from };
}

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
}

export async function sendEventShareEmail(input: EventShareEmailInput): Promise<void> {
  const config = readSmtpConfig();
  if (!config) {
    throw new Error('El envío de correos no está configurado.');
  }

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
  });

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
    html: `<p>Te comparto este plan de Plandeando:</p><p><strong>${safeTitle}</strong>${safeLocation}<br>${safeDate}</p><p><a href="${safeUrl}">Ver el evento</a></p>`,
  });
}
