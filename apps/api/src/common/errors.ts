import { HttpException } from '@nestjs/common';

/** Error codes returned in `{ code, message }` bodies. UI maps them to copy. */
export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'INVALID_CREDENTIALS'
  | 'OTP_INVALID'
  | 'OTP_EXPIRED'
  | 'OTP_LOCKED'
  | 'OTP_NOT_FOUND'
  | 'OTP_RESEND_COOLDOWN'
  | 'OTP_RESEND_LIMIT'
  | 'TOKEN_INVALID'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_USED'
  | 'SETUP_STEP_ORDER'
  | 'EMAIL_TAKEN'
  | 'EMAIL_SEND_FAILED'
  | 'NOT_FOUND'
  | 'SELF_CHANGE_FORBIDDEN'
  | 'LAST_SUPER_ADMIN'
  | 'INVALID_STATE'
  | 'SLUG_TAKEN'
  | 'RULE_EXISTS'
  | 'VENDOR_UNSUPPORTED'
  | 'VENDOR_IN_USE'
  | 'CREDENTIAL_FORMAT'
  | 'INVALID_API_KEY'
  | 'API_KEY_SCOPE'
  | 'IP_NOT_ALLOWED'
  | 'OPEN_MANDATES'
  | 'MAINTENANCE'
  | 'MERCHANT_NOT_APPROVED'
  | 'IDEMPOTENCY_MISMATCH'
  | 'ROUTE_UNAVAILABLE'
  | 'WEBHOOK_SIGNATURE_INVALID'
  | 'CHECKOUT_CLOSED'
  | 'METHOD_UNAVAILABLE'
  | 'PROCESSOR_UNAVAILABLE'
  | 'TOO_MANY_ATTEMPTS'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'FILE_TOO_LARGE'
  | 'PLAN_UNAVAILABLE'
  | 'SUBSCRIPTION_EXISTS'
  | 'MANDATE_UNUSABLE'
  | 'REFUND_NOT_ALLOWED'
  | 'REFUND_TOO_LARGE'
  | 'NAME_TAKEN'
  | 'LIMIT_REACHED'
  | 'LAST_OWNER'
  | 'ROLE_IN_USE'
  | 'RATE_LIMITED'
  | 'STEP_UP_REQUIRED';

export function apiError(
  status: number,
  code: ErrorCode,
  message: string,
  extra: Record<string, unknown> = {},
): HttpException {
  return new HttpException({ code, message, ...extra }, status);
}

export const notFound = (what: string) => apiError(404, 'NOT_FOUND', `${what} not found`);
