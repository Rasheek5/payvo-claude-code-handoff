import nodemailer, { type Transporter } from 'nodemailer';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Template id, for logs/tests (e.g. "otp", "admin-invite"). */
  template: string;
}

/** Provider boundary: SMTP (Mailpit locally) now; Postmark/SES later behind the same interface. */
export abstract class EmailTransport {
  abstract send(message: OutgoingEmail): Promise<void>;
}

export class SmtpEmailTransport extends EmailTransport {
  private readonly transporter: Transporter;

  constructor(
    smtpUrl: string,
    private readonly from: string,
  ) {
    super();
    this.transporter = nodemailer.createTransport(smtpUrl);
  }

  async send(m: OutgoingEmail): Promise<void> {
    await this.transporter.sendMail({ from: this.from, to: m.to, subject: m.subject, text: m.text, html: m.html });
  }
}

/** Collects emails in memory. Used in tests. */
export class MemoryEmailTransport extends EmailTransport {
  readonly sent: OutgoingEmail[] = [];

  async send(m: OutgoingEmail): Promise<void> {
    this.sent.push(m);
  }

  lastTo(to: string): OutgoingEmail | undefined {
    return this.sent.filter((m) => m.to === to).at(-1);
  }
}
