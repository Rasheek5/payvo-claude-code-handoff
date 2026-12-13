/**
 * Minimal transactional templates. Real email designs are NOT done yet (docs/06) —
 * these use the design tokens so they look on-brand until then.
 */
const VIOLET = '#6C47FF';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#F7F7F8;font-family:Inter,Arial,sans-serif;color:#111827">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid #E5E7EB;border-radius:12px">
<tr><td style="padding:28px 32px">
<div style="font-weight:700;font-size:18px;color:${VIOLET};margin-bottom:20px">Payvo</div>
<h1 style="font-size:18px;font-weight:600;margin:0 0 12px">${esc(title)}</h1>
${bodyHtml}
<p style="font-size:12px;color:#9CA3AF;margin:24px 0 0">If you didn't expect this email, you can ignore it.</p>
</td></tr></table></td></tr></table></body></html>`;
}

function button(href: string, label: string): string {
  return `<a href="${esc(href)}" style="display:inline-block;background:${VIOLET};color:#FFFFFF;text-decoration:none;padding:.45rem .875rem;border-radius:8px;font-size:13px;font-weight:500">${esc(label)}</a>`;
}

export interface Rendered {
  subject: string;
  text: string;
  html: string;
}

export function otpEmail(code: string, minutes: number): Rendered {
  return {
    subject: `${code} is your Payvo verification code`,
    text: `Your Payvo verification code is ${code}. It expires in ${minutes} minutes.`,
    html: layout(
      'Your verification code',
      `<p style="font-size:14px;color:#374151">Enter this code to continue. It expires in ${minutes} minutes.</p>
<p style="font-family:'JetBrains Mono',monospace;font-size:28px;letter-spacing:6px;font-weight:600;margin:16px 0">${esc(code)}</p>`,
    ),
  };
}

export function adminInviteEmail(link: string, hours: number): Rendered {
  return {
    subject: 'You have been invited to the Payvo admin panel',
    text: `You have been invited to Payvo Admin. Set up your account: ${link}\nThis link expires in ${hours} hours.`,
    html: layout(
      'Join Payvo Admin',
      `<p style="font-size:14px;color:#374151">You have been invited to the Payvo admin panel. The link expires in ${hours} hours.</p>${button(link, 'Set up account')}`,
    ),
  };
}

export function merchantInviteEmail(link: string, legalName: string, hours: number): Rendered {
  return {
    subject: `Set up ${legalName} on Payvo`,
    text: `You have been invited to set up ${legalName} on Payvo: ${link}\nThis link expires in ${hours} hours.`,
    html: layout(
      'Welcome to Payvo',
      `<p style="font-size:14px;color:#374151">You have been invited to set up <b>${esc(legalName)}</b> on Payvo. The link expires in ${hours} hours.</p>${button(link, 'Get started')}`,
    ),
  };
}

export function passwordResetEmail(link: string, minutes: number): Rendered {
  return {
    subject: 'Reset your Payvo password',
    text: `Reset your Payvo password: ${link}\nThis link expires in ${minutes} minutes.`,
    html: layout(
      'Reset your password',
      `<p style="font-size:14px;color:#374151">Use the button below to choose a new password. The link expires in ${minutes} minutes.</p>${button(link, 'Reset password')}`,
    ),
  };
}

export function passwordChangedEmail(): Rendered {
  return {
    subject: 'Your Payvo password was changed',
    text: 'Your Payvo password was just changed and all other sessions were signed out. If this was not you, contact your Payvo administrator immediately.',
    html: layout(
      'Your password was changed',
      `<p style="font-size:14px;color:#374151">Your Payvo password was just changed and all other sessions were signed out.</p>
<p style="font-size:14px;color:#374151">If this wasn't you, contact your Payvo administrator immediately.</p>`,
    ),
  };
}

export function applicationReceivedEmail(legalName: string, reference: string): Rendered {
  return {
    subject: `We received your Payvo application (${reference})`,
    text: `Thanks for applying, ${legalName}. Your reference is ${reference}. Our compliance team reviews applications within 1–2 business days and will email you with the outcome.`,
    html: layout(
      'Application received',
      `<p style="font-size:14px;color:#374151">Thanks for applying, ${esc(legalName)}. Our compliance team reviews applications within <strong>1–2 business days</strong> and will email you with the outcome.</p>
<p style="font-size:13px;color:#6B7280">Reference: <span style="font-family:'JetBrains Mono',monospace;color:${VIOLET}">${esc(reference)}</span></p>`,
    ),
  };
}

export function applicationApprovedEmail(legalName: string, link: string): Rendered {
  return {
    subject: `${legalName} is approved on Payvo`,
    text: `Good news: ${legalName} has been approved on Payvo. Your subscription starts now. Sign in: ${link}`,
    html: layout(
      'Your account is approved',
      `<p style="font-size:14px;color:#374151">Good news: <strong>${esc(legalName)}</strong> has been approved on Payvo. Your subscription starts now and live payments can be switched on.</p>${button(link, 'Sign in to Payvo')}`,
    ),
  };
}

export function applicationRejectedEmail(legalName: string, reason: string, link: string): Rendered {
  return {
    subject: `Action needed on your Payvo application`,
    text: `We could not approve ${legalName} yet. What to fix:\n\n${reason}\n\nUpdate your application and submit it again: ${link}`,
    html: layout(
      'Your application needs changes',
      `<p style="font-size:14px;color:#374151">We could not approve <strong>${esc(legalName)}</strong> yet. Here is what to fix:</p>
<p style="font-size:14px;color:#111827;background:#F9F9FA;border:1px solid #E5E7EB;border-radius:8px;padding:12px;white-space:pre-wrap">${esc(reason)}</p>
<p style="font-size:14px;color:#374151">Update your application and submit it again.</p>${button(link, 'Update application')}`,
    ),
  };
}
