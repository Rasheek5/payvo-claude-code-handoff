/**
 * A webhook signature made by the API's signer (apps/api/src/webhooks/signature.ts). The API's
 * signature.test.ts pins the signer to it; snippets.test.ts checks the docs' verifiers accept it.
 */
export const SIGNATURE_VECTOR = {
  secret: 'whsec_docs_example',
  body: '{"id":"evt_1","object":"event"}',
  unixSeconds: 1766000000,
  header: 't=1766000000,v1=c82b959e4ce4fc3cf2ce183cd9cf1125be6a2e165cc20d11c9d2ea3f815154e0',
} as const;
