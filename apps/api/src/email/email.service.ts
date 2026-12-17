import { Inject, Injectable, Logger } from '@nestjs/common';
import { OTP_TTL_SECONDS, SETUP_TOKEN_TTL_SECONDS, type Realm } from '@payvo/schemas';
import { ENV, type Env } from '../config/env.js';
import { apiError } from '../common/errors.js';
import { EmailTransport } from './email.transport.js';
import * as t from './templates.js';

export type { InvoiceEmail } from './templates.js';

@Injectable()
export class EmailService {
  private readonly log = new Logger(EmailService.name);

  constructor(
    private readonly transport: EmailTransport,
    @Inject(ENV) private readonly env: Env,
  ) {}

  appUrl(realm: Realm): string {
    return realm === 'admin' ? this.env.ADMIN_APP_URL : this.env.MERCHANT_APP_URL;
  }

  setupLink(realm: Realm, token: string): string {
    return `${this.appUrl(realm)}/setup/${encodeURIComponent(token)}`;
  }

  sendOtp(to: string, code: string) {
    return this.deliver(to, 'otp', t.otpEmail(code, OTP_TTL_SECONDS / 60));
  }

  sendSecurityAlert(to: string, title: string, lines: string[], auditLink: string) {
    return this.deliver(to, 'security-alert', t.securityAlertEmail(title, lines, auditLink));
  }

  sendOpsNotification(to: string, title: string, lines: string[], link: string) {
    return this.deliver(to, 'ops-notification', t.opsNotificationEmail(title, lines, link));
  }

  sendStepUpCode(to: string, code: string) {
    return this.deliver(to, 'step-up', t.stepUpEmail(code, OTP_TTL_SECONDS / 60));
  }

  sendAdminInvite(to: string, token: string) {
    return this.deliver(to, 'admin-invite', t.adminInviteEmail(this.setupLink('admin', token), SETUP_TOKEN_TTL_SECONDS.admin / 3600));
  }

  sendMerchantInvite(to: string, token: string, legalName: string) {
    return this.deliver(
      to,
      'merchant-invite',
      t.merchantInviteEmail(this.setupLink('merchant', token), legalName, SETUP_TOKEN_TTL_SECONDS.merchant / 3600),
    );
  }

  sendMemberInvite(to: string, token: string, legalName: string, invitedBy: string) {
    return this.deliver(to, 'member-invite', t.memberInviteEmail(this.setupLink('merchant', token), legalName, invitedBy, SETUP_TOKEN_TTL_SECONDS.member / 3600));
  }

  sendPasswordReset(realm: Realm, to: string, token: string) {
    return this.deliver(to, 'password-reset', t.passwordResetEmail(this.setupLink(realm, token), SETUP_TOKEN_TTL_SECONDS.reset / 60));
  }

  sendPasswordChanged(to: string) {
    return this.deliver(to, 'password-changed', t.passwordChangedEmail());
  }

  sendApplicationReceived(to: string, legalName: string, reference: string) {
    return this.deliver(to, 'application-received', t.applicationReceivedEmail(legalName, reference));
  }

  sendApplicationApproved(to: string, legalName: string) {
    return this.deliver(to, 'application-approved', t.applicationApprovedEmail(legalName, this.appUrl('merchant')));
  }

  sendApplicationRejected(to: string, legalName: string, reason: string) {
    return this.deliver(to, 'application-rejected', t.applicationRejectedEmail(legalName, reason, `${this.appUrl('merchant')}/onboarding`));
  }

  sendProfileChangeDecided(to: string, legalName: string, section: string, approved: boolean, note: string | null) {
    return this.deliver(to, 'profile-change-decided', t.profileChangeDecidedEmail(legalName, section, approved, note, `${this.appUrl('merchant')}/profile`));
  }

  sendInvoiceIssued(to: string, invoice: t.InvoiceEmail) {
    return this.deliver(to, 'invoice-issued', t.invoiceIssuedEmail(invoice));
  }

  sendInvoiceReminder(to: string, invoice: t.InvoiceEmail, daysOverdue: number) {
    return this.deliver(to, 'invoice-reminder', t.invoiceReminderEmail(invoice, daysOverdue));
  }

  sendInvoicePaid(to: string, invoice: t.InvoiceEmail, paidOn: string) {
    return this.deliver(to, 'invoice-paid', t.invoicePaidEmail(invoice, paidOn));
  }

  sendSettlementPaid(to: string, settlement: t.SettlementEmail) {
    return this.deliver(to, 'settlement-paid', t.settlementPaidEmail(settlement));
  }

  private async deliver(to: string, template: string, r: t.Rendered): Promise<void> {
    try {
      await this.transport.send({ to, template, ...r });
    } catch (err) {
      // Never log the body: it contains codes / links.
      this.log.error(`Failed to send "${template}" email: ${(err as Error).message}`);
      throw apiError(503, 'EMAIL_SEND_FAILED', 'We could not send the email. Please try again.');
    }
  }
}
