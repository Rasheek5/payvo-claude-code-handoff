import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';
import { setStepUpPrompt } from './step-up';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const STEP_UP = { code: 'STEP_UP_REQUIRED', message: 'Confirm it’s you' };

function stubFetch(...replies: Response[]) {
  const fetch = vi.fn(async () => replies.shift() ?? Promise.reject(new Error('unexpected call')));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

let unregister: (() => void) | undefined;
afterEach(() => {
  unregister?.();
  vi.unstubAllGlobals();
});

describe('api() step-up', () => {
  it('asks for a code once, then sends the action again', async () => {
    const fetch = stubFetch(json(403, STEP_UP), json(201, { id: 'key_1' }));
    const prompt = vi.fn(async () => true);
    unregister = setStepUpPrompt(prompt);
    expect(await api('POST', '/admin/api-keys', { label: 'Job' })).toEqual({ ok: true, status: 201, data: { id: 'key_1' } });
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps the refusal when the user cancels, and sends nothing more', async () => {
    const fetch = stubFetch(json(403, STEP_UP));
    unregister = setStepUpPrompt(async () => false);
    const r = await api('POST', '/admin/api-keys', {});
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.code).toBe('STEP_UP_REQUIRED');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('shows one prompt for actions refused at the same time', async () => {
    stubFetch(json(403, STEP_UP), json(403, STEP_UP), json(200, {}), json(200, {}));
    let release!: (ok: boolean) => void;
    const prompt = vi.fn(() => new Promise<boolean>((r) => (release = r)));
    unregister = setStepUpPrompt(prompt);
    const both = Promise.all([api('GET', '/a'), api('GET', '/b')]);
    await vi.waitFor(() => expect(prompt).toHaveBeenCalled());
    release(true);
    expect((await both).every((r) => r.ok)).toBe(true);
    expect(prompt).toHaveBeenCalledTimes(1);
  });
});
