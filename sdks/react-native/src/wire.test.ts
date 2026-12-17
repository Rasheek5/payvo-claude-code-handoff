import { describe, expect, it } from 'vitest';
import { fromWire } from './wire';

describe('fromWire', () => {
  it('reads each status the native SDKs send', () => {
    expect(fromWire({ status: 'completed', sessionId: 'cs_1', paymentId: 'pay_1' })).toEqual({ status: 'completed', sessionId: 'cs_1', paymentId: 'pay_1' });
    expect(fromWire({ status: 'processing', sessionId: 'cs_1', paymentId: 'pay_1' })).toEqual({ status: 'processing', sessionId: 'cs_1', paymentId: 'pay_1' });
    expect(fromWire({ status: 'canceled', sessionId: 'cs_1' })).toEqual({ status: 'canceled', sessionId: 'cs_1' });
    expect(fromWire({ status: 'expired', sessionId: 'cs_1', paymentId: null })).toEqual({ status: 'expired', sessionId: 'cs_1' });
    expect(fromWire({ status: 'failed', sessionId: null, errorCode: 'network_error', errorMessage: 'Offline' })).toEqual({
      status: 'failed',
      sessionId: null,
      error: { code: 'network_error', message: 'Offline' },
    });
  });

  it('turns anything malformed into failed, never success', () => {
    for (const wire of [null, undefined, {}, { status: 'completed', sessionId: 'cs_1' }, { status: 'paid', sessionId: 'cs_1' }, { status: 'canceled' }]) {
      expect(fromWire(wire as never)).toMatchObject({ status: 'failed', error: { code: 'unexpected_response' } });
    }
    expect(fromWire({ status: 'failed', sessionId: 'cs_1', errorCode: 'made_up' })).toMatchObject({ error: { code: 'unexpected_response' } });
  });
});
