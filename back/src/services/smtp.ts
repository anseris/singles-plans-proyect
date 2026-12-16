import nodemailer from 'nodemailer';

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
}

export function readSmtpConfig(): SmtpConfig | null {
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

export function createMailer(config: SmtpConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
  });
}

export function accountRecipient(config: SmtpConfig, email: string) {
  // Resend de prueba exige el buzón exacto. Gmail entrega las etiquetas + en ese buzón.
  const isResendTest =
    config.host === 'smtp.resend.com' && config.from === 'onboarding@resend.dev';
  const address = isResendTest
    ? email.replace(/^([a-z0-9.]+)\+[a-z0-9._+-]+@gmail\.com$/i, '$1@gmail.com')
    : email;
  return { name: '', address };
}
