import { accountRecipient, createMailer, readSmtpConfig } from './smtp.js';

import { brandedEmail } from './email-template.js';

function frontendUrl(path: string): string {
  const origin = (process.env['FRONTEND_ORIGIN'] ?? 'http://localhost:4200').replace(/\/+$/, '');
  return new URL(path, `${origin}/`).toString();
}

export interface UserNotificationEmailInput {
  to: string;
  subject: string;
  title: string;
  message: string;
  actionPath?: string;
  actionLabel?: string;
}

export async function sendUserNotificationEmail(input: UserNotificationEmailInput): Promise<void> {
  const config = readSmtpConfig();
  if (!config) throw new Error('SMTP sin configurar');

  const transporter = createMailer(config);
  const actionUrl = input.actionPath ? frontendUrl(input.actionPath) : frontendUrl('/mensajes');
  const subject = input.subject.replace(/[\r\n]+/g, ' ').trim();

  await transporter.sendMail({
    from: config.from,
    to: accountRecipient(config, input.to),
    subject,
    text: `${input.title}\n\n${input.message}\n\nVer en Plandeando: ${actionUrl}`,
    ...brandedEmail({
      category: 'Notificación',
      title: input.title,
      message: input.message,
      action: { label: input.actionLabel ?? 'Ver en Plandeando', url: actionUrl },
    }),
  });
}

export async function sendUserNotificationEmailSafe(input: UserNotificationEmailInput): Promise<boolean> {
  try {
    await sendUserNotificationEmail(input);
    return true;
  } catch (error) {
    const smtp = error as { code?: string; responseCode?: number };
    console.error('No se pudo enviar el aviso por correo', {
      code: smtp?.code, responseCode: smtp?.responseCode, configured: !!readSmtpConfig(),
    });
    return false;
  }
}
