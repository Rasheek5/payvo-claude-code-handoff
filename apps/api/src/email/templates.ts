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

/** Step-up: the code confirms an action, so the email says so (and that it isn't a sign-in). */
export function stepUpEmail(code: string, minutes: number): Rendered {
  return {
    subject: `${code} is your Payvo confirmation code`,
    text: `Use ${code} to confirm a sensitive action in Payvo, such as a payout, a bank detail change or a new API key. It expires in ${minutes} minutes. If you didn't just try to do this, change your password and tell your administrator.`,
    html: layout(
      'Confirm it’s you',
      `<p style="font-size:14px;color:#374151">Enter this code to confirm a sensitive action, such as a payout, a bank detail change or a new API key. It expires in ${minutes} minutes.</p>
<p style="font-family:'JetBrains Mono',monospace;font-size:28px;letter-spacing:6px;font-weight:600;margin:16px 0">${esc(code)}</p>
<p style="font-size:13px;color:#6B7280">If you didn’t just try to do this, change your password and tell your administrator.</p>`,
    ),
  };
}

/** To the security team. `lines` are already scrubbed of personal data. */
export function securityAlertEmail(title: string, lines: string[], auditLink: string): Rendered {
  return {
    subject: `[Payvo security] ${title}`,
    text: `${title}\n\n${lines.join('\n')}\n\nReview it in the Audit Log: ${auditLink}`,
    html: layout(
      title,
      `${lines.map((l) => `<p style="font-size:14px;color:#374151;margin:4px 0">${esc(l)}</p>`).join('')}
<p style="font-size:14px;margin-top:16px"><a href="${esc(auditLink)}">Review it in the Audit Log</a></p>`,
    ),
  };
}

/** Operational notifications (Admin → Settings → Notifications): high-value payments, vendor health. */
export function opsNotificationEmail(title: string, lines: string[], link: string): Rendered {
  return {
    subject: `[Payvo] ${title}`,
    text: `${title}\n\n${lines.join('\n')}\n\nOpen in Payvo Admin: ${link}`,
    html: layout(
      title,
      `${lines.map((l) => `<p style="font-size:14px;color:#374151;margin:4px 0">${esc(l)}</p>`).join('')}
<p style="font-size:14px;margin-top:16px"><a href="${esc(link)}">Open in Payvo Admin</a></p>`,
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

export function memberInviteEmail(link: string, legalName: string, invitedBy: string, hours: number): Rendered {
  return {
    subject: `Join ${legalName} on Payvo`,
    text: `${invitedBy} invited you to join ${legalName} on Payvo: ${link}\nThis link expires in ${hours} hours.`,
    html: layout(
      `Join ${esc(legalName)} on Payvo`,
      `<p style="font-size:14px;color:#374151">${esc(invitedBy)} invited you to join <b>${esc(legalName)}</b> on Payvo. The link expires in ${hours} hours.</p>${button(link, 'Accept invite')}`,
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

/** Business Profile: Payvo's decision on a change request. `note` is the reason when turned down. */
export function profileChangeDecidedEmail(legalName: string, section: string, approved: boolean, note: string | null, link: string): Rendered {
  const what = section.toLowerCase();
  const reason = note
    ? `<p style="font-size:14px;color:#111827;background:#F9F9FA;border:1px solid #E5E7EB;border-radius:8px;padding:12px;white-space:pre-wrap">${esc(note)}</p>`
    : '';
  return approved
    ? {
        subject: `Your ${what} change is approved`,
        text: `Payvo approved the change to ${legalName}'s ${what}. It applies now.${note ? `\n\n${note}` : ''}\n\n${link}`,
        html: layout(
          'Profile change approved',
          `<p style="font-size:14px;color:#374151">Payvo approved the change to <strong>${esc(legalName)}</strong>'s ${esc(what)}. It applies now.</p>${reason}${button(link, 'View Business Profile')}`,
        ),
      }
    : {
        subject: `Your ${what} change was not approved`,
        text: `Payvo could not approve the change to ${legalName}'s ${what}. Why:\n\n${note ?? ''}\n\nYour current details stay in use. You can send a new request: ${link}`,
        html: layout(
          'Profile change not approved',
          `<p style="font-size:14px;color:#374151">Payvo could not approve the change to <strong>${esc(legalName)}</strong>'s ${esc(what)}. Here is why:</p>${reason}
<p style="font-size:14px;color:#374151">Your current details stay in use. You can send a new request.</p>${button(link, 'View Business Profile')}`,
        ),
      };
}

// ── billing (Phase 7) ──

export interface InvoiceEmail {
  legalName: string;
  number: string;
  /** "SGD 399.00" */
  amount: string;
  description: string;
  /** "20 Dec 2026" */
  dueDate: string;
  url: string;
}

function invoiceBox(i: InvoiceEmail): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F9F9FA;border:1px solid #E5E7EB;border-radius:8px;margin:12px 0;font-size:13px;color:#374151">
<tr><td style="padding:10px 12px">Invoice</td><td align="right" style="padding:10px 12px;font-family:'JetBrains Mono',monospace">${esc(i.number)}</td></tr>
<tr><td style="padding:0 12px 10px">${esc(i.description)}</td><td align="right" style="padding:0 12px 10px;font-family:'JetBrains Mono',monospace;font-weight:600;color:#111827">${esc(i.amount)}</td></tr>
<tr><td style="padding:0 12px 10px">Due</td><td align="right" style="padding:0 12px 10px">${esc(i.dueDate)}</td></tr>
</table>`;
}

export function invoiceIssuedEmail(i: InvoiceEmail): Rendered {
  return {
    subject: `Payvo invoice ${i.number} for ${i.amount}`,
    text: `Your Payvo invoice ${i.number} for ${i.legalName}: ${i.description}, ${i.amount}, due ${i.dueDate}.\n\nView and pay it here (online or by bank transfer): ${i.url}`,
    html: layout(
      'Your Payvo invoice',
      `<p style="font-size:14px;color:#374151">Here is the invoice for <strong>${esc(i.legalName)}</strong>'s Payvo subscription. You can pay online or by bank transfer.</p>${invoiceBox(i)}${button(i.url, 'View and pay invoice')}`,
    ),
  };
}

export function invoiceReminderEmail(i: InvoiceEmail, daysOverdue: number): Rendered {
  return {
    subject: `Reminder: Payvo invoice ${i.number} is ${daysOverdue} days overdue`,
    text: `Payvo invoice ${i.number} for ${i.legalName} (${i.amount}) was due on ${i.dueDate} and is still unpaid. Pay it here: ${i.url}\n\nIf you have already paid by bank transfer, you can ignore this email.`,
    html: layout(
      'Your invoice is overdue',
      `<p style="font-size:14px;color:#374151">Invoice <strong>${esc(i.number)}</strong> for ${esc(i.legalName)} was due on ${esc(i.dueDate)} and is still unpaid.</p>${invoiceBox(i)}${button(i.url, 'Pay invoice')}<p style="font-size:13px;color:#6B7280;margin-top:16px">If you have already paid by bank transfer, you can ignore this email.</p>`,
    ),
  };
}

export function invoicePaidEmail(i: InvoiceEmail, paidOn: string): Rendered {
  return {
    subject: `Payment received for Payvo invoice ${i.number}`,
    text: `Thank you. We received ${i.amount} for Payvo invoice ${i.number} (${i.legalName}) on ${paidOn}. Receipt: ${i.url}`,
    html: layout(
      'Payment received',
      `<p style="font-size:14px;color:#374151">Thank you. We received your payment for invoice <strong>${esc(i.number)}</strong> on ${esc(paidOn)}.</p>${invoiceBox(i)}${button(i.url, 'View receipt')}`,
    ),
  };
}

/** Phase 8: a payout to the merchant's bank account was sent. Amounts are pre-formatted. */
export interface SettlementEmail {
  legalName: string;
  reference: string;
  gross: string;
  refunds: string;
  fees: string;
  net: string;
  bank: string;
  paidOn: string;
}

export function settlementPaidEmail(s: SettlementEmail): Rendered {
  const row = (label: string, value: string, strong = false) =>
    `<tr><td style="padding:6px 12px">${esc(label)}</td><td align="right" style="padding:6px 12px;font-family:'JetBrains Mono',monospace;${strong ? 'font-weight:600;color:#111827' : ''}">${esc(value)}</td></tr>`;
  return {
    subject: `Payvo payout of ${s.net} sent`,
    text: `We sent ${s.net} to ${s.bank} for ${s.legalName} on ${s.paidOn} (transfer reference ${s.reference}). Payments ${s.gross}, refunds -${s.refunds}, processing fees -${s.fees}.`,
    html: layout(
      'Payout sent',
      `<p style="font-size:14px;color:#374151">We sent your payout to <strong>${esc(s.bank)}</strong> on ${esc(s.paidOn)}.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F9F9FA;border:1px solid #E5E7EB;border-radius:8px;margin:12px 0;font-size:13px;color:#374151">
${row('Payments', s.gross)}${row('Refunds', `-${s.refunds}`)}${row('Processing fees (at cost)', `-${s.fees}`)}${row('Paid to you', s.net, true)}${row('Transfer reference', s.reference)}
</table>`,
    ),
  };
}
