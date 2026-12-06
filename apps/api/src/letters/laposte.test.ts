import { describe, expect, it } from 'vitest';
import { ProviderRefused } from '../emails/resend';
import { LaPosteClient, mergedTrack, postalTrackOf, trackingNumberOf, type TrackingClient } from './laposte';

const KEY = 'okapi-key-of-the-firm-0123456789';
const NUMBER = '1A01234567890';
const at = (day: number, hour = 9) => new Date(Date.UTC(2026, 10, day, hour));

/** A La Poste that answers `status` and `body`, and notes what it was asked. */
const laPoste = (status: number, body: unknown = {}) => {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const http: TrackingClient = (url, init) => {
    asked.push({ url, headers: init.headers });
    return Promise.resolve({ status, json: () => Promise.resolve(body) });
  };
  return { client: new LaPosteClient(http), asked };
};
const shipment = (events: unknown[], idShip: unknown = NUMBER) => ({
  lang: 'fr_FR',
  returnCode: 200,
  shipment: {
    idShip,
    holder: 1,
    product: 'Lettre recommandée',
    isFinal: false,
    event: events,
    timeline: [{ id: 1, shortLabel: 'Pris en charge', status: true }],
    contextData: { removalPoint: { name: 'Bureau de poste de Lyon Part-Dieu' } },
  },
});

describe('the number of a registered letter', () => {
  it('is read as La Poste writes it, or not at all', () => {
    expect(trackingNumberOf('1A 012 345 6789 0')).toBe(NUMBER);
    expect(trackingNumberOf('1a01234567890')).toBe(NUMBER);
    expect(trackingNumberOf('AZ59302348DE')).toBe('AZ59302348DE');
    for (const wrong of ['', '1A0123', '1A01234567890123', '1A0123456789-', '../accounts', 12345678901, null, undefined])
      expect(trackingNumberOf(wrong)).toBeNull();
  });
});

describe('La Poste, asked about a registered letter (API Suivi v2)', () => {
  it('is asked with the key in a header, never in the address', async () => {
    const { client, asked } = laPoste(200, shipment([{ code: 'PC1', label: 'Pris en charge', date: '2026-11-16T09:00:00+01:00', order: 1 }]));
    expect(await client.read(KEY, NUMBER)).toEqual({ events: [{ code: 'PC1', at: new Date('2026-11-16T08:00:00Z') }] });
    expect(asked).toEqual([
      { url: `https://api.laposte.fr/suivi/v2/idships/${NUMBER}?lang=fr_FR`, headers: { 'x-okapi-key': KEY, accept: 'application/json' } },
    ]);
  });

  it('is never asked about something that is not a number', async () => {
    const { client, asked } = laPoste(200, shipment([]));
    for (const wrong of ['1a01234567890', '1A 0123 4567 890', '../../users', '1A0123?x=1']) expect(await client.read(KEY, wrong)).toBeNull();
    expect(asked).toEqual([]);
  });

  it('keeps the code and the date of each event, nothing else, and nothing of another item', async () => {
    const { client } = laPoste(
      200,
      shipment([
        { code: 'AG1', label: 'Votre courrier vous attend au bureau de poste de Lyon Part-Dieu', date: '2026-11-18T10:00:00+01:00' },
        { code: 'DI1', date: 'not a date' },
        { code: 'distribué', date: '2026-11-19T10:00:00+01:00' },
        { label: 'sans code', date: '2026-11-19T10:00:00+01:00' },
        null,
      ]),
    );
    const read = await client.read(KEY, NUMBER);
    expect(read).toEqual({ events: [{ code: 'AG1', at: new Date('2026-11-18T09:00:00Z') }] });
    expect(JSON.stringify(read)).not.toContain('Lyon');
    expect(await laPoste(200, shipment([{ code: 'DI1', date: '2026-11-19T10:00:00+01:00' }], '1A99999999999')).client.read(KEY, NUMBER)).toBeNull();
    expect(await laPoste(200, { returnCode: 200 }).client.read(KEY, NUMBER)).toBeNull();
  });

  it('says nothing of a number it does not know yet, and fails without quoting anything', async () => {
    expect(await laPoste(404, { returnCode: 404, returnMessage: `Numéro ${NUMBER} inconnu` }).client.read(KEY, NUMBER)).toBeNull();
    expect(await laPoste(400, { returnCode: 400 }).client.read(KEY, NUMBER)).toBeNull();
    const failure = async (status: number) =>
      laPoste(status, { returnMessage: NUMBER })
        .client.read(KEY, NUMBER)
        .then(
          () => null,
          (error: Error) => error,
        );
    expect(await failure(401)).toEqual(new ProviderRefused('PROVIDER_KEY_REFUSED'));
    expect(await failure(403)).toEqual(new ProviderRefused('PROVIDER_KEY_REFUSED'));
    expect(await failure(429)).toEqual(new ProviderRefused('PROVIDER_BUSY'));
    expect(await failure(500)).toEqual(new Error('PROVIDER_FAILED'));
    const unreachable = await new LaPosteClient(() => Promise.reject(new Error(`timeout on ${NUMBER} with ${KEY}`)))
      .read(KEY, NUMBER)
      .catch((error: Error) => error);
    expect(unreachable).toEqual(new Error('PROVIDER_UNREACHABLE'));
    for (const error of [await failure(401), await failure(500), unreachable]) expect(`${String(error)} ${JSON.stringify(error)}`).not.toMatch(/1A0123|okapi/u);
  });
});

describe('the events of La Poste', () => {
  it('give each fact on the date of its first event', () => {
    expect(postalTrackOf([])).toEqual({});
    expect(postalTrackOf([{ code: 'DR1', at: at(15) }])).toEqual({});
    expect(
      postalTrackOf([
        { code: 'AG1', at: at(18) },
        { code: 'PC1', at: at(16) },
        { code: 'ET1', at: at(17) },
        { code: 'AG1', at: at(19) },
      ]),
    ).toEqual({ posted: at(16), presented: at(18) });
    expect(postalTrackOf([{ code: 'DI1', at: at(20) }])).toEqual({ posted: at(20), delivered: at(20) });
    // Presented, never collected, back to its sender.
    expect(
      postalTrackOf([
        { code: 'PC1', at: at(16) },
        { code: 'AG1', at: at(18) },
        { code: 'RE1', at: at(28) },
        { code: 'DI2', at: at(30) },
      ]),
    ).toEqual({ posted: at(16), presented: at(18), undelivered: { at: at(28), reason: 'RETURNED' } });
    expect(postalTrackOf([{ code: 'ND1', at: at(18) }])).toEqual({ posted: at(18), undelivered: { at: at(18), reason: 'WRONG_ADDRESS' } });
  });

  it('let a delivery win over a return, and say nothing of a code they do not know', () => {
    expect(
      postalTrackOf([
        { code: 'ND1', at: at(18) },
        { code: 'DI1', at: at(19) },
      ]),
    ).toEqual({ posted: at(18), delivered: at(19) });
    expect(
      postalTrackOf([
        { code: 'PB1', at: at(17) },
        { code: 'ZZ9', at: at(18) },
        { code: 'DO1', at: at(18) },
      ]),
    ).toEqual({});
  });

  it('join what MySendingBox says, each fact on its earliest date', () => {
    expect(mergedTrack({}, {})).toEqual({});
    expect(mergedTrack({ posted: at(17), delivered: at(21) }, { posted: at(16), presented: at(18), delivered: at(20) })).toEqual({
      posted: at(16),
      presented: at(18),
      delivered: at(20),
    });
    // One says it came back, the other that it was delivered: delivered.
    expect(mergedTrack({ posted: at(16), undelivered: { at: at(28), reason: 'RETURNED' } }, { delivered: at(20) })).toEqual({
      posted: at(16),
      delivered: at(20),
    });
    expect(mergedTrack({ undelivered: { at: at(29), reason: 'RETURNED' } }, { undelivered: { at: at(28), reason: 'WRONG_ADDRESS' } })).toEqual({
      undelivered: { at: at(28), reason: 'WRONG_ADDRESS' },
    });
  });
});
