import { simulatedHunterAnswer } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { HunterClient, SimulatedVerifier, verdictOf, type HunterFetch } from './hunter';

const KEY = 'cle-de-test-hunter';
type Asked = { url: string; headers: Record<string, string> };

/** Hunter.io as a test sees it: what it was asked, and the answer it gives. No test ever reaches it. */
const fake = (status: number, body: unknown = null) => {
  const asked: Asked[] = [];
  const http: HunterFetch = (url, init) => {
    asked.push({ url, headers: init.headers });
    return Promise.resolve({ status, json: () => (body === null ? Promise.reject(new Error('no body')) : Promise.resolve(body)) });
  };
  return { asked, client: new HunterClient(http, 1_000, 0) };
};

describe('Hunter.io (13/12/2026)', () => {
  it('is asked for the address alone, the key in a header and never in the address of the request', async () => {
    const { asked, client } = fake(200, { data: { status: 'valid', score: 98, email: 'compta@batiplus.example', sources: [] } });
    expect(await client.verify('compta+relances@batiplus.example', KEY)).toEqual({ kind: 'verdict', verdict: 'VALID', score: 98 });
    expect(asked).toHaveLength(1);
    const url = new URL(asked[0]!.url);
    expect(`${url.origin}${url.pathname}`).toBe('https://api.hunter.io/v2/email-verifier');
    expect([...url.searchParams.entries()]).toEqual([['email', 'compta+relances@batiplus.example']]);
    expect(asked[0]!.url).not.toContain(KEY);
    expect(asked[0]!.headers['x-api-key']).toBe(KEY);
  });

  it('says in our words what Hunter.io says of an address', () => {
    expect(['valid', 'invalid', 'disposable', 'accept_all', 'webmail', 'unknown', 'blocked'].map(verdictOf)).toEqual([
      'VALID',
      'INVALID',
      'DISPOSABLE',
      'RISKY',
      'RISKY',
      'UNKNOWN',
      'UNKNOWN',
    ]);
  });

  it.each([
    [202, null, { kind: 'later', code: 'HUNTER_PENDING' }],
    [222, null, { kind: 'later', code: 'HUNTER_SMTP' }],
    [403, null, { kind: 'later', code: 'HUNTER_BUSY' }],
    [429, null, { kind: 'exhausted' }],
    // The owner of the address asked Hunter.io to leave it alone: nothing is known of it.
    [451, { errors: [{ id: 'claimed_email' }] }, { kind: 'verdict', verdict: 'UNKNOWN', score: null }],
    [400, { errors: [{ id: 'invalid_email', details: 'The email is invalid' }] }, { kind: 'verdict', verdict: 'INVALID', score: null }],
    [400, { errors: [{ id: 'wrong_params' }] }, { kind: 'failed', code: 'HUNTER_REFUSED', billed: false }],
    [401, null, { kind: 'failed', code: 'HUNTER_KEY_REFUSED', billed: false }],
    [500, null, { kind: 'failed', code: 'HUNTER_FAILED', billed: false }],
    // Accepted, then unreadable: a credit may be gone.
    [200, { data: { status: 42 } }, { kind: 'failed', code: 'HUNTER_FAILED', billed: true }],
  ])('answers %i as it should be read', async (status, body, expected) => {
    expect(await fake(status, body).client.verify('compta@batiplus.example', KEY)).toEqual(expected);
  });

  it('gives up a request that is cut or too slow, without a word of what it carried', async () => {
    const client = new HunterClient(
      () => Promise.reject(new Error(`GET https://api.hunter.io/v2/email-verifier?email=compta@batiplus.example ${KEY}`)),
      1_000,
      0,
    );
    const answer = await client.verify('compta@batiplus.example', KEY);
    expect(answer).toEqual({ kind: 'failed', code: 'HUNTER_UNREACHABLE', billed: true });
    expect(JSON.stringify(answer)).not.toContain('batiplus');
  });

  it('never asks more than five addresses a second', async () => {
    const times: number[] = [];
    const client = new HunterClient(
      () => (times.push(Date.now()), Promise.resolve({ status: 200, json: () => Promise.resolve({ data: { status: 'valid', score: 90 } }) })),
      1_000,
    );
    await Promise.all(['a', 'b', 'c'].map((local) => client.verify(`${local}@batiplus.example`, KEY)));
    expect(times[2]! - times[0]!).toBeGreaterThanOrEqual(390);
  });

  it('is simulated from the address itself outside production, as the screens simulate it', async () => {
    const simulated = new SimulatedVerifier();
    const said = async (address: string) => simulated.verify(address);
    expect(await said('compta@batiplus.example')).toEqual({ kind: 'verdict', verdict: 'VALID', score: 96 });
    expect(await said('invalide@batiplus.example')).toEqual({ kind: 'verdict', verdict: 'INVALID', score: 12 });
    expect(await said('contact@yopmail.com')).toMatchObject({ verdict: 'DISPOSABLE' });
    expect(await said('j.ferrand@gmail.com')).toMatchObject({ verdict: 'RISKY' });
    expect(await said('compta@catchall-btp.example')).toMatchObject({ verdict: 'RISKY' });
    expect(await said('inconnu@batiplus.example')).toEqual({ kind: 'verdict', verdict: 'UNKNOWN', score: null });
    expect(await said('refus@batiplus.example')).toEqual({ kind: 'verdict', verdict: 'UNKNOWN', score: null });
    expect(await said('attente@batiplus.example')).toEqual({ kind: 'later', code: 'HUNTER_PENDING' });
    expect(await said('quota@batiplus.example')).toEqual({ kind: 'exhausted' });
    expect(simulated.asked).toBe(9);
    expect(simulatedHunterAnswer(' Invalide@Batiplus.example ')).toBe('invalid');
  });
});
