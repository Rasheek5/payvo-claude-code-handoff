import { describe, expect, it } from 'vitest';
import { checkPassword, passwordSchema, passwordStrength, loginBodySchema, otpCodeSchema } from './auth.js';
import { can, ROLE_PERMISSIONS, ADMIN_MODULES } from './rbac.js';

describe('password policy', () => {
  it('accepts a password meeting all rules', () => {
    expect(passwordSchema.safeParse('Correct-Horse9').success).toBe(true);
    expect(passwordStrength('Correct-Horse9')).toBe(4);
  });
  it.each([
    ['Short-1A', 'length'],
    ['lowercase-only-9', 'upper'],
    ['NoNumbersHere!!', 'number'],
    ['NoSpecialChar99', 'special'],
  ])('rejects %s (fails %s)', (pw, rule) => {
    expect(passwordSchema.safeParse(pw).success).toBe(false);
    expect(checkPassword(pw)[rule as keyof ReturnType<typeof checkPassword>]).toBe(false);
  });
});

describe('auth bodies', () => {
  it('normalises email', () => {
    expect(loginBodySchema.parse({ email: '  Ops@Payvo.IO ', password: 'x' }).email).toBe('ops@payvo.io');
  });
  it('requires exactly six digits for OTP', () => {
    expect(otpCodeSchema.safeParse('123456').success).toBe(true);
    expect(otpCodeSchema.safeParse('12345').success).toBe(false);
    expect(otpCodeSchema.safeParse('12345a').success).toBe(false);
  });
});

describe('rbac', () => {
  it('super admin can edit everything', () => {
    for (const m of ADMIN_MODULES) expect(can('SUPER_ADMIN', m, 'edit')).toBe(true);
  });
  it('only super admin can manage team', () => {
    for (const role of Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]) {
      expect(can(role, 'team', 'edit')).toBe(role === 'SUPER_ADMIN');
    }
  });
  it('edit implies view; support is read-only', () => {
    expect(can('OPERATIONS', 'merchants', 'view')).toBe(true);
    for (const m of ADMIN_MODULES) expect(can('SUPPORT', m, 'edit')).toBe(false);
  });
});
