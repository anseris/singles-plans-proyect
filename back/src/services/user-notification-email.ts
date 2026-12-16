import { accountRecipient, createMailer, readSmtpConfig } from './smtp.js';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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
  const safeTitle = escapeHtml(input.title);
  const safeMessage = escapeHtml(input.message).replace(/\n/g, '<br>');
  const actionUrl = input.actionPath ? frontendUrl(input.actionPath) : frontendUrl('/mensajes');
  const actionLabel = escapeHtml(input.actionLabel ?? 'Ver en Plandeando');
  const safeUrl = escapeHtml(actionUrl);
  const subject = input.subject.replace(/[\r\n]+/g, ' ').trim();

  await transporter.sendMail({
    from: config.from,
    to: accountRecipient(config, input.to),
    subject,
    text: `${input.title}\n\n${input.message}\n\nVer en Plandeando: ${actionUrl}`,
    html: `<p><strong>${safeTitle}</strong></p><p>${safeMessage}</p><p><a href="${safeUrl}">${actionLabel}</a></p>`,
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
