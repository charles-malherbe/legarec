import { describe, expect, it } from 'vitest';
import { MySendingBoxClient } from '../../letters/mysendingbox';

const answering = (status: number, body: unknown) => {
  const asked: { url: string; body: unknown }[] = [];
  const client = new MySendingBoxClient((url, init) => {
    asked.push({ url, body: JSON.parse(init.body as string) });
    return Promise.resolve({ status, json: () => Promise.resolve(body) });
  });
  return { asked, client };
};

describe('the price of a letter (29/12/2026)', () => {
  it('asks MySendingBox for the letter Legarec posts, and reads its total in cents', async () => {
    const { asked, client } = answering(200, { pack: 'business', total: 7.02, postage: 5.6, service: 1.42 });
    expect(await client.price('test_key', 'lrar', 2)).toBe(702);
    expect(asked).toEqual([
      {
        url: 'https://api.mysendingbox.fr/letters/price',
        body: { postage_type: 'lrar', page_count: 2, channel: 'paper', color: 'bw', both_sides: false, postage_speed: 'D1' },
      },
    ]);
  });
  it('gives no price rather than a wrong one', async () => {
    for (const body of [{}, { total: '7.02' }, { total: 0 }, { total: 5_000 }, null])
      expect(await answering(200, body).client.price('test_key', 'lrar', 2)).toBeNull();
    await expect(answering(401, {}).client.price('test_key', 'lrar', 2)).rejects.toThrow('PROVIDER_KEY_REFUSED');
    await expect(answering(500, {}).client.price('test_key', 'lrar', 2)).rejects.toThrow('PROVIDER_FAILED');
  });
});
