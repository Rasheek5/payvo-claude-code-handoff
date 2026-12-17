import { describe, expect, it } from 'vitest';
import { signPayload } from './signature.js';

/** The same vector as apps/web-docs/lib/signature-vector.ts: the docs' verification code accepts it. */
const VECTOR = {
  secret: 'whsec_docs_example',
  body: '{"id":"evt_1","object":"event"}',
  unixSeconds: 1766000000,
  header: 't=1766000000,v1=c82b959e4ce4fc3cf2ce183cd9cf1125be6a2e165cc20d11c9d2ea3f815154e0',
};

describe('webhook signature', () => {
  it('matches the documented format, so merchants verifying per the docs accept it', () => {
    expect(signPayload(VECTOR.secret, VECTOR.body, new Date(VECTOR.unixSeconds * 1000))).toBe(VECTOR.header);
  });
});
