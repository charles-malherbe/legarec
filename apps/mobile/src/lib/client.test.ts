import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, client, OfflineError, OutdatedError, troubleOf } from './client';

const answer = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const with_ = (reply: () => Response | Promise<Response>) => {
  const send = vi.fn(async (_path: string, _init: { method: string; headers: Record<string, string>; body?: string }) => reply());
  let keys = 0;
  return { send, ...client({ send, key: () => `key-${(keys += 1)}` }) };
};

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
    ['a page of the proxy', () => new Response('<html>', { status: 502 }), OfflineError, 'Connexion impossible'],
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
