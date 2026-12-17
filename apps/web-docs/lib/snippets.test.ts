import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SIGNATURE_VECTOR as v } from './signature-vector';
import { SIGNATURE_TOLERANCE_SECONDS, VERIFY_NODE, VERIFY_PYTHON } from './snippets';

type Verify = (rawBody: string, header: string | undefined, secret: string, now?: number) => boolean;

const at = (seconds: number) => (v.unixSeconds + seconds) * 1000;
const tampered = v.header.replace(/.$/, (c) => (c === '0' ? '1' : '0'));

describe('webhook verification, Node.js sample', async () => {
  const { verifyPayvoSignature: verify } = (await import(`data:text/javascript,${encodeURIComponent(VERIFY_NODE)}`)) as { verifyPayvoSignature: Verify };

  it("accepts a signature made by the API's signer", () => {
    expect(verify(v.body, v.header, v.secret, at(0))).toBe(true);
    expect(verify(v.body, v.header, v.secret, at(SIGNATURE_TOLERANCE_SECONDS))).toBe(true);
  });

  it('rejects a changed body, signature or secret, an old timestamp, and junk headers', () => {
    expect(verify(`${v.body} `, v.header, v.secret, at(0))).toBe(false);
    expect(verify(v.body, tampered, v.secret, at(0))).toBe(false);
    expect(verify(v.body, v.header, 'whsec_other', at(0))).toBe(false);
    expect(verify(v.body, v.header, v.secret, at(SIGNATURE_TOLERANCE_SECONDS + 1))).toBe(false);
    for (const header of [undefined, '', 'garbage', 't=abc,v1=00', `t=${v.unixSeconds}`]) expect(verify(v.body, header, v.secret, at(0))).toBe(false);
  });
});

describe('webhook verification, Python sample', () => {
  const python = (() => {
    try {
      execFileSync('python3', ['--version']);
      return 'python3';
    } catch {
      return null;
    }
  })();

  // CI images and developer machines have python3; skip rather than fail where they don't.
  it.skipIf(!python)("accepts the API's signature and rejects tampering", () => {
    const dir = mkdtempSync(join(tmpdir(), 'payvo-docs-'));
    writeFileSync(join(dir, 'verify_payvo.py'), VERIFY_PYTHON);
    const check = (body: string, header: string, now: number) =>
      execFileSync(python!, ['-I', '-c', `import sys; sys.path.insert(0, ${JSON.stringify(dir)}); from verify_payvo import verify_payvo_signature as f; print(f(${JSON.stringify(body)}.encode(), ${JSON.stringify(header)}, ${JSON.stringify(v.secret)}, now=${now}))`])
        .toString()
        .trim();
    expect(check(v.body, v.header, v.unixSeconds)).toBe('True');
    expect(check(`${v.body} `, v.header, v.unixSeconds)).toBe('False');
    expect(check(v.body, tampered, v.unixSeconds)).toBe('False');
    expect(check(v.body, v.header, v.unixSeconds + SIGNATURE_TOLERANCE_SECONDS + 1)).toBe('False');
    expect(check(v.body, 'garbage', v.unixSeconds)).toBe('False');
  });
});
