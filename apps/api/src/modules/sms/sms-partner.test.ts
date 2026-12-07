import { describe, expect, it } from 'vitest';
import { SmsRefused, type JsonClient } from './sms-api';
import { replyToken, SMS_PARTNER_ENDPOINT, SmsPartnerClient } from './sms-partner';

type Call = { url: string; body: Record<string, unknown> };
/** SMS Partner as a test sees it: it answers what it is told, and remembers what it was asked. */
function partner(status: number, answer: unknown): { client: JsonClient; calls: Call[] } {
  const calls: Call[] = [];
  const client: JsonClient = (url, init) => {
    calls.push({ url, body: JSON.parse(init.body ?? '{}') as Record<string, unknown> });
    return Promise.resolve({ status, json: () => Promise.resolve(answer) });
  };
  return { client, calls };
}
const REPLIES = 'https://api.legarec.fr/hooks/smspartner/jeton';
const refusal = async (promise: Promise<unknown>) =>
  promise.then(
    () => 'sent',
    (error: unknown) => (error instanceof SmsRefused ? error.code : String(error)),
  );

describe('the client of SMS Partner', () => {
  it('sends from the short number, with the STOP mention and the address of the answers', async () => {
    const { client, calls } = partner(200, { success: true, code: 200, message_id: 307, nb_sms: 1, cost: 0.038, currency: 'EUR' });
    expect(await new SmsPartnerClient(client, 'cle', REPLIES).send('+33699000101', 'Bonjour.')).toBe('307');
    expect(calls).toEqual([
      { url: `${SMS_PARTNER_ENDPOINT}/send`, body: { apiKey: 'cle', phoneNumbers: '+33699000101', message: 'Bonjour.', isStopSms: 1, urlResponse: REPLIES } },
    ]);
    expect(calls[0]!.body).not.toHaveProperty('sender');
  });

  it('says why an SMS did not leave: a number on the STOP list, a refusal, too many calls, nobody', async () => {
    const send = (status: number, answer: unknown) => refusal(new SmsPartnerClient(partner(status, answer).client, 'cle', REPLIES).send('+33699000101', 'x'));
    expect(await send(200, { success: false, code: 14, message: 'Le numéro est dans la liste des STOP SMS' })).toBe('STOPPED');
    expect(await send(400, { success: false, code: 10, message: 'Clé API incorrecte' })).toBe('SMS_REFUSED');
    expect(await send(200, { success: true, message_id: 'pas un nombre' })).toBe('SMS_REFUSED');
    expect(await send(200, 'illisible')).toBe('SMS_REFUSED');
    expect(await send(429, { success: false, code: 429 })).toBe('SMS_BUSY');
    expect(await send(502, null)).toBe('SMS_UNREACHABLE');
    const down: JsonClient = () => Promise.reject(new Error('down'));
    expect(await refusal(new SmsPartnerClient(down, 'cle', REPLIES).send('+33699000101', 'x'))).toBe('SMS_UNREACHABLE');
    // A number that is not international never leaves.
    const { client, calls } = partner(200, {});
    expect(await refusal(new SmsPartnerClient(client, 'cle', REPLIES).send('0699000101', 'x'))).toBe('SMS_REFUSED');
    expect(calls).toEqual([]);
  });

  it('asks the fate of the SMS sent in one call, and keeps only what it asked about', async () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    const { client, calls } = partner(200, {
      success: true,
      code: 200,
      StatutResponse_List: [
        { success: true, phoneNumber: '+33699000101', messageId: 11, status: 'Delivered', date: '1765108800' },
        { success: true, phoneNumber: '+33699000202', messageId: 12, status: 'Not delivered' },
        { success: true, phoneNumber: '+33699000303', messageId: 13, status: 'Waiting' },
        { success: true, phoneNumber: '+33699000404', messageId: 99, status: 'Delivered' },
      ],
    });
    const found = await new SmsPartnerClient(client, 'cle', REPLIES, () => now).reports([
      { id: '11', to: '+33699000101' },
      { id: '12', to: '+33699000202' },
      { id: '13', to: '+33699000303' },
      { id: 'abc', to: '+33699000404' },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      url: `${SMS_PARTNER_ENDPOINT}/multi-status`,
      body: {
        apiKey: 'cle',
        SMSStatut_List: [
          { phoneNumber: '+33699000101', messageId: 11 },
          { phoneNumber: '+33699000202', messageId: 12 },
          { phoneNumber: '+33699000303', messageId: 13 },
        ],
      },
    });
    expect(Object.fromEntries(found)).toEqual({
      '11': { state: 'DELIVERED', at: new Date(1765108800 * 1000) },
      '12': { state: 'FAILED' },
      '13': { state: 'PENDING' },
    });
  });

  it('draws the token of the answers from the key: another key, another address', () => {
    expect(replyToken('cle')).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(replyToken('cle')).toBe(replyToken('cle'));
    expect(replyToken('autre')).not.toBe(replyToken('cle'));
  });
});
