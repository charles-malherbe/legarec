import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, client, OfflineError, OutdatedError, troubleOf, type Sent } from './client';

const answer = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const with_ = (reply: () => Response | Promise<Response>) => {
  const send = vi.fn(async (_path: string, _init: Sent) => reply());
  let keys = 0;
  return { send, ...client({ send, key: () => `key-${(keys += 1)}` }) };
};

const keys = (send: ReturnType<typeof with_>['send']) => send.mock.calls.map(([, init]) => init.headers['Idempotency-Key']);
describe('changes', () => {
  const pay = { method: 'POST', body: { amount: 12_000 } } as const;
  it.each([
    ['cut by the network', () => Promise.reject(new TypeError('Network request failed'))],
    ['failed on the server', () => answer(500, { code: 'ERROR' })],
  ])('keeps the name of a change %s, so that a payment tried again is recorded once', async (_what, broken) => {
    let working = false;
    const { api, send } = with_(() => (working ? answer(200, {}) : broken()));
    await expect(api(z.unknown(), '/cases/1/payments', pay)).rejects.toThrow();
    working = true;
    await api(z.unknown(), '/cases/1/payments', pay);
    // Answered: the same payment typed again is another one.
    await api(z.unknown(), '/cases/1/payments', pay);
    expect(keys(send)).toEqual(['key-1', 'key-1', 'key-2']);
  });
  it('never gives the name of a change to another one', async () => {
    const { api, send } = with_(() => Promise.reject(new TypeError('Network request failed')));
    await expect(api(z.unknown(), '/cases/1/payments', pay)).rejects.toThrow();
    await expect(api(z.unknown(), '/cases/2/payments', pay)).rejects.toThrow();
    await expect(api(z.unknown(), '/cases/1/payments', { method: 'POST', body: { amount: 12_001 } })).rejects.toThrow();
    expect(new Set(keys(send)).size).toBe(3);
  });
  it('asks for a proof once, then sends the change again; refused without one', async () => {
    let proved = false;
    const { api, send, onProofRequired } = with_(() => (proved ? answer(200, { done: true }) : answer(403, { code: 'PROOF_REQUIRED' })));
    await expect(api(z.unknown(), '/secrets', pay)).rejects.toMatchObject({ code: 'PROOF_REQUIRED' });
    const ask = vi.fn(async () => false);
    onProofRequired(ask);
    await expect(api(z.unknown(), '/secrets', pay)).rejects.toMatchObject({ code: 'PROOF_REQUIRED' });
    expect(ask).toHaveBeenCalledExactlyOnceWith('POST', '/secrets');
    onProofRequired(async () => (proved = true));
    send.mockClear();
    await expect(api(z.unknown(), '/secrets', pay)).resolves.toEqual({ done: true });
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('reads a file under its neutral name, and sends one as it is', async () => {
    const pdf = new Uint8Array([37, 80, 68, 70]);
    const { api, download, send } = with_(
      () =>
        new Response(pdf, { headers: { 'content-type': 'application/pdf; charset=binary', 'content-disposition': 'attachment; filename="document-1.pdf"' } }),
    );
    expect(await download('/documents/1/file')).toEqual({ bytes: pdf, name: 'document-1.pdf', type: 'application/pdf' });
    await api(z.unknown(), '/documents/import', { method: 'POST', file: { bytes: pdf, type: 'application/pdf' } });
    expect(send.mock.calls[1]![1]).toMatchObject({ body: pdf, headers: { 'Content-Type': 'application/pdf' } });
  });
});

describe('requests of the application', () => {
  it('reads an answer, and names each change so that it is made once', async () => {
    const { api, send } = with_(() => answer(200, { a: 1 }));
    await expect(api(z.object({ a: z.number() }), '/x')).resolves.toEqual({ a: 1 });
    await api(z.unknown(), '/x', { method: 'POST', body: { b: 2 } });
    expect(send.mock.calls[0]![1].headers).not.toHaveProperty('Idempotency-Key');
    expect(send.mock.calls[1]![1]).toMatchObject({
      method: 'POST',
      body: '{"b":2}',
      headers: { 'Idempotency-Key': 'key-1', 'Content-Type': 'application/json' },
    });
  });
  it('tells a session that ended from a wrong password', async () => {
    const { api, onSessionLost } = with_(() => answer(401, { code: 'UNAUTHORIZED' }));
    const lost = vi.fn();
    onSessionLost(lost);
    await expect(api(z.unknown(), '/auth/login', { method: 'POST' })).rejects.toBeInstanceOf(ApiError);
    expect(lost).not.toHaveBeenCalled();
    await expect(api(z.unknown(), '/dashboard')).rejects.toBeInstanceOf(ApiError);
    expect(lost).toHaveBeenCalledOnce();
  });
  it('tells a locked session from a blocked sign-in', async () => {
    const body = { code: 'LOCKED' } as Record<string, string>;
    const { api, onSessionLocked } = with_(() => answer(423, body));
    const locked = vi.fn();
    onSessionLocked(locked);
    await expect(api(z.unknown(), '/auth/login', { method: 'POST' })).rejects.toMatchObject({ code: 'LOCKED' });
    expect(locked).not.toHaveBeenCalled();
    body.session = 'LOCKED';
    await expect(api(z.unknown(), '/shell')).rejects.toBeInstanceOf(ApiError);
    expect(locked).toHaveBeenCalledOnce();
  });
  it.each([
    ['no network', () => Promise.reject(new TypeError('Network request failed')), OfflineError, 'Connexion impossible'],
    ['a page of the proxy', () => new Response('<html>', { status: 502 }), ApiError, 'Une erreur est survenue'],
    ['an answer of a later server', () => answer(200, { kind: 'NEW' }), OutdatedError, 'Application à mettre à jour'],
    ['a version too old', () => answer(426, { code: 'UPDATE_REQUIRED' }), ApiError, 'Application à mettre à jour'],
    ['the maintenance', () => answer(503, { code: 'MAINTENANCE' }), ApiError, 'Maintenance en cours'],
    ['a case of someone else', () => answer(403, { code: 'FORBIDDEN' }), ApiError, 'Accès refusé'],
  ])('says what happened: %s', async (_what, reply, kind, title) => {
    const error = await with_(reply)
      .api(z.object({ kind: z.enum(['OLD']) }), '/x')
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(kind);
    expect(troubleOf(error).title).toBe(title);
  });
});
