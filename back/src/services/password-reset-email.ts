import { brandedEmail } from './email-template.js';
import { accountRecipient, createMailer, readSmtpConfig } from './smtp.js';

export function isPasswordResetEmailConfigured(): boolean {
  return readSmtpConfig() !== null;
}

export async function sendPasswordResetEmail(email: string, token: string): Promise<void> {
  const config = readSmtpConfig();
  if (!config) {
    throw new Error('Configura SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM y SMTP_PORT.');
  }

  const frontendOrigin = (process.env['FRONTEND_ORIGIN'] ?? 'http://localhost:4200').replace(
    /\/+$/,
    '',
  );
  const resetUrl = new URL('/cuenta/restablecer', frontendOrigin);
  resetUrl.hash = `token=${encodeURIComponent(token)}`;

  const transporter = createMailer(config);
  await transporter.sendMail({
    from: config.from,
    to: accountRecipient(config, email),
    subject: 'Restablece tu contraseña de Plandeando',
    text: `Para elegir una nueva contraseña, abre este enlace (válido durante una hora): ${resetUrl.toString()}`,
    ...brandedEmail({
      category: 'Seguridad de tu cuenta',
      title: 'Restablece tu contraseña',
      message: 'Hemos recibido una solicitud para restablecer la contraseña de tu cuenta.',
      action: { label: 'Elegir una nueva contraseña', url: resetUrl.toString() },
      note: 'El enlace caduca en una hora. Si no solicitaste este cambio, ignora este correo.',
    }),
  });
}
