import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { login, startApp, type TestApp } from './harness.js';

let t: TestApp;
let root: string;

beforeAll(async () => {
  t = await startApp();
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  await t.createActiveAdmin('fin@payvo.io', 'FINANCE');
  root = await login(t, 'admin', 'root@payvo.io');
});
afterAll(() => t?.close());

const create = (body: object, cookie = root) => t.req('POST', '/admin/api-keys', body, cookie);
const base = { label: 'Reconciliation job', type: 'live', scopes: ['payments:read', 'reports:read'], expiresInDays: 90 };

describe('platform API keys', () => {
  it('creates a key and returns the secret exactly once; only a hash is stored', async () => {
    const r = await create(base);
    expect(r.status).toBe(201);
    const { key, secret } = r.body;
    expect(secret).toMatch(/^pvk_live_[A-Za-z0-9_-]{43}$/);
    expect(key).toMatchObject({ label: 'Reconciliation job', type: 'live', status: 'active', maskedKey: `pvk_live_…${secret.slice(-4)}` });
    expect(new Date(key.expiresAt).getTime() - t.clock.now().getTime()).toBe(90 * 24 * 3600 * 1000);

    const row = await t.prisma.apiKey.findUniqueOrThrow({ where: { id: key.id } });
    expect(row.secretHash).toBe(createHash('sha256').update(secret).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(secret);

    const list = await t.req('GET', '/admin/api-keys', undefined, root);
    expect(list.body[0]).toMatchObject({ id: key.id, createdBy: 'root@payvo.io' });
    expect(JSON.stringify(list.body)).not.toContain(secret);
    expect(JSON.stringify((await t.prisma.auditLog.findMany()).map((e) => [e.before, e.after]))).not.toContain(secret);
  });

  it('validates input and de-duplicates scopes', async () => {
    const bad = await create({ label: '', type: 'prod', scopes: [], expiresInDays: 7 });
    expect(bad.status).toBe(400);
    expect(bad.body.issues.map((i: { path: string }) => i.path).sort()).toEqual(['expiresInDays', 'label', 'scopes', 'type']);
    const dup = await create({ ...base, type: 'test', scopes: ['payments:read', 'payments:read'], expiresInDays: null });
    expect(dup.body.key).toMatchObject({ scopes: ['payments:read'], expiresAt: null });
  });

  it('filters by type', async () => {
    await create({ ...base, type: 'sandbox' });
    const r = await t.req('GET', '/admin/api-keys?type=sandbox', undefined, root);
    expect(r.body.map((k: { type: string }) => k.type)).toEqual(['sandbox']);
  });

  it('revokes once', async () => {
    const { key } = (await create(base)).body;
    const r = await t.req('POST', `/admin/api-keys/${key.id}/revoke`, undefined, root);
    expect(r.body).toMatchObject({ status: 'revoked' });
    expect((await t.req('POST', `/admin/api-keys/${key.id}/revoke`, undefined, root)).body.code).toBe('INVALID_STATE');
    expect((await t.req('POST', '/admin/api-keys/nope/revoke', undefined, root)).status).toBe(404);
  });

  it('rotates: new secret, same settings and lifetime, old key revoked', async () => {
    const { key: old } = (await create(base)).body;
    t.clock.advance(3600);
    const r = await t.req('POST', `/admin/api-keys/${old.id}/rotate`, undefined, root);
    expect(r.status).toBe(200);
    expect(r.body.key).toMatchObject({ label: old.label, type: 'live', scopes: old.scopes, status: 'active' });
    expect(new Date(r.body.key.expiresAt).getTime() - t.clock.now().getTime()).toBe(90 * 24 * 3600 * 1000);
    const list = (await t.req('GET', '/admin/api-keys', undefined, root)).body as { id: string; status: string }[];
    expect(list.find((k) => k.id === old.id)!.status).toBe('revoked');
    expect((await t.req('POST', `/admin/api-keys/${old.id}/rotate`, undefined, root)).body.code).toBe('INVALID_STATE');
  });

  it('shows expired status after the expiry date', async () => {
    const { key } = (await create({ ...base, expiresInDays: 30 })).body;
    t.clock.advance(31 * 24 * 3600);
    const list = (await t.req('GET', '/admin/api-keys', undefined, root)).body as { id: string; status: string }[];
    expect(list.find((k) => k.id === key.id)!.status).toBe('expired');
  });

  it('requires apiKeys permissions (Finance has none)', async () => {
    const fin = await login(t, 'admin', 'fin@payvo.io');
    expect((await t.req('GET', '/admin/api-keys', undefined, fin)).status).toBe(403);
    expect((await create(base, fin)).status).toBe(403);
  });
});
