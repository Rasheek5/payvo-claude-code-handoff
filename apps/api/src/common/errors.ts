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
  | 'EMAIL_SEND_FAILED';

export function apiError(
  status: number,
  code: ErrorCode,
  message: string,
  extra: Record<string, unknown> = {},
): HttpException {
  return new HttpException({ code, message, ...extra }, status);
}
