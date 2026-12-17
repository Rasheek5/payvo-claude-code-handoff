/**
 * Makes a new data-encryption key for SECRETS_ENCRYPTION_KEYS. With SECRETS_KMS_KEY_ID set it
 * prints only the KMS-wrapped key, so the plaintext key is never shown or stored.
 *   pnpm --filter @payvo/api keys:new k2
 */
import { randomBytes } from 'node:crypto';
import { KEY_VERSION, kmsContext } from '../secrets/keyring.js';

const version = process.argv[2] ?? '';
if (!KEY_VERSION.test(version)) {
  console.error('Usage: keys:new <version>, e.g. keys:new k2');
  process.exit(1);
}
const key = randomBytes(32);
const kmsKeyId = process.env.SECRETS_KMS_KEY_ID;
let value = key.toString('base64');
if (kmsKeyId) {
  const { KMSClient, EncryptCommand } = await import('@aws-sdk/client-kms');
  const out = await new KMSClient({}).send(new EncryptCommand({ KeyId: kmsKeyId, Plaintext: key, EncryptionContext: kmsContext(version) }));
  value = Buffer.from(out.CiphertextBlob!).toString('base64');
}
key.fill(0);
console.log(`Add to the FRONT of SECRETS_ENCRYPTION_KEYS, then deploy and run keys:rotate:\n${version}:${value}`);
