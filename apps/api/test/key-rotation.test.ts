import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Keyring } from '../src/secrets/keyring.js';
import { KeyRotation } from '../src/secrets/key-rotation.service.js';
import { SecretBox } from '../src/secrets/secret-box.service.js';
import { login, startApp, type TestApp } from './harness.js';

const K1 = Buffer.alloc(32, 7); // the harness's key, now retired to decrypt-only
const K2 = Buffer.alloc(32, 8);
/** What the API sealed with before k2 was added. */
const oldBox = new SecretBox(new Keyring('k1', new Map([['k1', K1]]), 'k1'));

let t: TestApp;
let root: string;

beforeAll(async () => {
  t = await startApp({ env: { SECRETS_ENCRYPTION_KEYS: `k2:${K2.toString('base64')},k1:${K1.toString('base64')}` } });
  await t.createActiveAdmin('root@payvo.io', 'SUPER_ADMIN');
  root = await login(t, 'admin', 'root@payvo.io');
});
afterAll(() => t?.close());

describe('key rotation (docs/SECURITY.md, S5)', () => {
  it('re-seals data from the old key with the new one; everything still reads', async () => {
    // A vendor API secret as it was stored under k1.
    const vendor = (await t.req('POST', '/admin/vendors', { name: 'Stripe', slug: 'stripe', adapter: 'stripe', countries: ['SG'], methods: ['cards'] }, root)).body;
    const created = await t.req('POST', `/admin/vendors/${vendor.id}/credentials`, { label: 'Sandbox', type: 'test', keyId: 'pk_test_51abc', secret: 'sk_test_rotate_me' }, root);
    const cred = created.body.credentials[0];
    expect((await t.prisma.vendorCredential.findUniqueOrThrow({ where: { id: cred.id } })).encryptedSecret).toMatch(/^k2\./);
    const k1Secret = oldBox.seal('sk_test_rotate_me', `VendorCredential:${cred.id}:secret`);
    await t.prisma.$executeRaw`UPDATE "VendorCredential" SET "encryptedSecret" = ${k1Secret} WHERE "id" = ${cred.id}`;

    const report = await t.app.get(KeyRotation).run();
    expect(report.resealed['VendorCredential.encryptedSecret']).toBe(1);

    const row = await t.prisma.vendorCredential.findUniqueOrThrow({ where: { id: cred.id } });
    expect(row.encryptedSecret).toMatch(/^k2\./);
    expect(t.app.get(SecretBox).open(row.encryptedSecret, `VendorCredential:${cred.id}:secret`)).toBe('sk_test_rotate_me');
    expect((await t.app.get(KeyRotation).run()).resealed).toEqual({});
  });

  it('reports audit-log IPs still on the old key (they are immutable, so k1 must stay to read them)', async () => {
    const k1Ip = oldBox.seal('203.0.113.9', 'pii:ip');
    await t.prisma.$executeRaw`INSERT INTO "AuditLog" ("actorType", "action", "ip") VALUES ('SYSTEM', 'test.old', ${k1Ip})`;
    expect((await t.app.get(KeyRotation).run()).auditLogOnOlderKeys).toBe(1);
    const entry = (await t.req('GET', '/admin/audit-log?action=test.old', undefined, root)).body.data[0];
    expect(entry.ip).toBe('203.0.113.9');
  });
});
