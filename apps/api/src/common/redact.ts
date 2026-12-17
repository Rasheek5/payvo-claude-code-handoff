import { ConsoleLogger } from '@nestjs/common';

/**
 * Log scrubbing (docs/SECURITY.md, S3). Logs leave the database's protection (log shippers,
 * dashboards, support screenshots), so nothing personal or secret may reach them. Every API log
 * line, stack traces included, goes through `redact`.
 */
const RULES: [RegExp, string | ((m: string, ...g: string[]) => string)][] = [
  // Secrets with known prefixes: Payvo keys, vendor keys, webhook secrets.
  [/\b(pvsk|pvk|sk|rk|pk)_(live|test)_[A-Za-z0-9_-]{6,}/g, '$1_$2_[redacted]'],
  [/\bwhsec_[A-Za-z0-9_-]+/g, 'whsec_[redacted]'],
  [/\brzp_(live|test)_[A-Za-z0-9]+/g, 'rzp_$1_[redacted]'],
  // Credentials in headers and URLs.
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [redacted]'],
  [/\b(payvo_(?:admin|merchant)_sid)=[^;\s]+/g, '$1=[redacted]'],
  [/\b(password|secret|token|apiKey|api_key|client_secret|code)(["']?\s*[:=]\s*["']?)[^"',;\s&}]+/gi, '$1$2[redacted]'],
  // Ciphertext from SecretBox: useless to a reader, and noise.
  [/\bk\d+\.[\w-]{10,}\.[\w-]{10,}\.[\w-]+/g, '[ciphertext]'],
  // Email addresses: keep the domain (useful when a provider rejects one), drop the person.
  [/\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, '[email]@$1'],
  // Long digit runs (card, bank account, ID numbers): keep the last 4.
  [/\b\d(?:[ -]?\d){8,}\b/g, (m) => `[number …${m.replace(/\D/g, '').slice(-4)}]`],
];

export function redact(text: string): string {
  return RULES.reduce((s, [re, to]) => s.replace(re, to as string), text);
}

function redactArg(arg: unknown): unknown {
  if (typeof arg === 'string') return redact(arg);
  if (arg instanceof Error) {
    const copy = new Error(redact(arg.message));
    copy.name = arg.name;
    copy.stack = arg.stack && redact(arg.stack);
    return copy;
  }
  if (arg && typeof arg === 'object') {
    try {
      return JSON.parse(redact(JSON.stringify(arg, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))));
    } catch {
      return '[unloggable object]';
    }
  }
  return arg;
}

/** Nest's console logger, with every message, error and stack scrubbed first. */
export class RedactingLogger extends ConsoleLogger {
  override log(message: unknown, ...rest: unknown[]) {
    super.log(redactArg(message), ...rest.map(redactArg));
  }
  override warn(message: unknown, ...rest: unknown[]) {
    super.warn(redactArg(message), ...rest.map(redactArg));
  }
  override error(message: unknown, ...rest: unknown[]) {
    super.error(redactArg(message), ...rest.map(redactArg));
  }
  override debug(message: unknown, ...rest: unknown[]) {
    super.debug(redactArg(message), ...rest.map(redactArg));
  }
  override verbose(message: unknown, ...rest: unknown[]) {
    super.verbose(redactArg(message), ...rest.map(redactArg));
  }
  override fatal(message: unknown, ...rest: unknown[]) {
    super.fatal(redactArg(message), ...rest.map(redactArg));
  }
}
