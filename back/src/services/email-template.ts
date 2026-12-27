import { readFileSync } from 'node:fs';

interface EmailContent {
  category: string;
  title: string;
  message: string;
  action?: { label: string; url: string };
  note?: string;
}

function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const logoId = 'logo@plandeando';
let logo: Buffer | undefined;

export function brandedEmail({ category, title, message, action, note }: EmailContent) {
  logo ??= readFileSync(new URL('../../assets/plandeando.png', import.meta.url));
  if (action && !['https:', 'http:'].includes(new URL(action.url).protocol)) {
    throw new Error('Enlace de correo no válido.');
  }
  const button = action ? `
    <table role="presentation" cellspacing="0" cellpadding="0" border="0">
      <tr><td bgcolor="#04694e" style="border-radius:12px;text-align:center;mso-padding-alt:14px 22px">
        <a href="${escapeHtml(action.url)}" style="display:inline-block;padding:14px 22px;color:#ffffff;text-decoration:none;font-size:16px;line-height:22px;font-weight:bold">${escapeHtml(action.label)}</a>
      </td></tr>
    </table>` : '';
  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>@media only screen and (max-width:480px){.body-cell{padding:24px 20px!important}.heading{font-size:23px!important;line-height:29px!important}}</style>
</head>
<body style="margin:0;padding:0;background:#f4f8f6">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f4f8f6">
<tr><td align="center" style="padding:28px 12px">
  <!--[if mso]><table role="presentation" width="580"><tr><td><![endif]-->
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#ffffff"
    style="max-width:580px;border:1px solid #dce8e2;border-radius:20px;font-family:Arial,Helvetica,sans-serif;color:#112e2a">
    <tr><td bgcolor="#fff8ee" style="padding:20px 24px;border-radius:20px 20px 0 0;border-bottom:1px solid #dce8e2">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
        <td><img width="48" height="48" src="cid:${logoId}" alt="" style="display:block;border:0"></td>
        <td style="padding-left:6px;color:#112e2a;font-size:25px;font-weight:bold;letter-spacing:-1px">Plan<span style="color:#04694e">deando</span></td>
      </tr></table>
    </td></tr>
    <tr><td class="body-cell" style="padding:32px;overflow-wrap:anywhere;word-break:break-word">
      <p style="margin:0 0 12px;color:#04694e;font-size:12px;line-height:18px;letter-spacing:1.4px;text-transform:uppercase;font-weight:bold">${escapeHtml(category)}</p>
      <h1 class="heading" style="margin:0 0 16px;font-size:27px;line-height:34px;color:#112e2a">${escapeHtml(title)}</h1>
      <p style="margin:0 0 ${action ? 24 : 0}px;font-size:16px;line-height:25px;color:#22494a">${escapeHtml(message).replace(/\r?\n/g, '<br>')}</p>
      ${button}
      ${note ? `<p style="margin:22px 0 0;padding:14px;background:#f4f8f6;border-left:3px solid #07865f;color:#365853;font-size:14px;line-height:21px">${escapeHtml(note)}</p>` : ''}
    </td></tr>
    <tr><td bgcolor="#073f35" style="padding:18px 24px;border-radius:0 0 20px 20px;text-align:center;font-size:13px;line-height:20px;color:#e1f7ed">
      <strong style="color:#ffffff">Plandeando</strong> &nbsp;·&nbsp; Eventos y viajes para compartir
    </td></tr>
  </table>
  <!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
  return {
    html,
    attachments: [{ filename: 'plandeando.png', content: logo, cid: logoId, contentType: 'image/png', contentDisposition: 'inline' as const }],
  };
}
