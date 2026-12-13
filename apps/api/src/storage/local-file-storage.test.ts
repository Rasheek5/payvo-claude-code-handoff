import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LocalFileStorage } from './local-file-storage.js';

describe('LocalFileStorage', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'payvo-storage-'));
  const storage = new LocalFileStorage(dir);
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('stores, reads and deletes', async () => {
    await storage.put('kyc/m1/f1', Buffer.from('sealed'));
    expect((await storage.get('kyc/m1/f1'))?.toString()).toBe('sealed');
    await storage.delete('kyc/m1/f1');
    expect(await storage.get('kyc/m1/f1')).toBeNull();
  });

  it('refuses keys outside its directory', async () => {
    await expect(storage.put('../escape', Buffer.from('x'))).rejects.toThrow('Invalid storage key');
    await expect(storage.get('/etc/passwd')).rejects.toThrow('Invalid storage key');
  });
});
