import { describe, expect, it } from 'vitest';
import {
  KYC_DOCUMENTS,
  applicationDecisionSchema,
  applicationReference,
  bankAccountsSchema,
  directorsSchema,
  planChoiceSchema,
  saveStepSchema,
} from './onboarding.js';

const director = {
  id: 'dir_000001',
  firstName: 'Wei',
  lastName: 'Lim',
  dob: '1985-04-02',
  nationality: 'Singaporean',
  idType: 'NRIC (Singapore)',
  idNumber: 'S1234567A',
  email: 'wei@acme.sg',
  role: 'Director',
  address: '10 Orchard Rd',
  primary: true,
};
const account = { id: 'bank_00001', holderName: 'Acme', bankName: 'DBS Bank', currency: 'SGD', accountNumber: '0012345678', swift: 'dbsssgsg', primary: true };
const messages = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues.map((i) => i.message) ?? [];

describe('onboarding schemas', () => {
  it('requires exactly one primary director, aged 18+', () => {
    expect(directorsSchema.safeParse({ directors: [director] }).success).toBe(true);
    expect(messages(directorsSchema.safeParse({ directors: [] }))).toEqual(['Add at least one director or UBO']);
    expect(messages(directorsSchema.safeParse({ directors: [director, { ...director, id: 'dir_000002' }] }))).toEqual(['Mark exactly one director as primary']);
    const minor = new Date();
    minor.setUTCFullYear(minor.getUTCFullYear() - 17);
    expect(messages(directorsSchema.safeParse({ directors: [{ ...director, dob: minor.toISOString().slice(0, 10) }] }))).toEqual(['Directors must be at least 18']);
  });

  it('normalises SWIFT codes and checks their length', () => {
    expect(bankAccountsSchema.parse({ accounts: [account] }).accounts[0]!.swift).toBe('DBSSSGSG');
    expect(bankAccountsSchema.safeParse({ accounts: [{ ...account, swift: 'DBSSSGSGX' }] }).success).toBe(false);
  });

  it('needs requirements for the custom plan', () => {
    expect(planChoiceSchema.safeParse({ planId: 'growth', cycle: 'annual' }).success).toBe(true);
    expect(planChoiceSchema.safeParse({ planId: 'custom', cycle: 'monthly' }).error?.issues[0]?.path).toEqual(['custom']);
  });

  it('autosaves any small JSON object', () => {
    expect(saveStepSchema.safeParse({ data: { legalName: 'Ac', businessEmail: 'half@' } }).success).toBe(true);
    expect(saveStepSchema.safeParse({ data: { blob: 'x'.repeat(70_000) } }).success).toBe(false);
    expect(saveStepSchema.safeParse({ data: [] }).success).toBe(false);
  });

  it('requires a reason to reject', () => {
    expect(applicationDecisionSchema.safeParse({ decision: 'APPROVED' }).success).toBe(true);
    expect(applicationDecisionSchema.safeParse({ decision: 'REJECTED' }).success).toBe(false);
    expect(applicationDecisionSchema.safeParse({ decision: 'REJECTED', reason: 'Upload a recent bank statement' }).success).toBe(true);
  });

  it('lists six required KYC documents and builds references', () => {
    expect(KYC_DOCUMENTS.filter((d) => d.required)).toHaveLength(6);
    expect(applicationReference('cmabc123xyz9k2', new Date('2026-03-01T00:00:00Z'))).toBe('APP-2026-XYZ9K2');
  });
});
