import type { SmsThread } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { composed, FILTERS, QUICK } from './threads';

const NOTICE = 'STOP : répondez STOP';
const thread = (part: Partial<SmsThread>) => ({ linked: true, unread: 0, status: 'REMINDER', messages: [], ...part }) as unknown as SmsThread;

describe('SMS', () => {
  it('leaves with the link when it is asked, and always with the way to stop', () => {
    expect(composed(' Merci. ', 'paiement.legarec.fr', NOTICE).text).toBe(`Merci. paiement.legarec.fr ${NOTICE}`);
    expect(composed('Merci.', null, NOTICE).text).toBe(`Merci. ${NOTICE}`);
    expect(composed('   ', 'paiement.legarec.fr', NOTICE)).toMatchObject({ text: '', segments: 0 });
  });
  it('holds back a value left between brackets', () => {
    expect(composed(QUICK[1][1], null, NOTICE).blank).toBe('[DATE]');
    expect(composed(QUICK[0][1], null, NOTICE).blank).toBeUndefined();
  });
  it.each(QUICK)('keeps the simple alphabet: %s', (_label, text) => expect(composed(text, 'paiement.legarec.fr', NOTICE).unicode).toBe(false));
  it('counts as to do what is unread or did not leave, never a settled case nor an unknown number', () => {
    const { test } = FILTERS.todo;
    const failed = [{ failed: true }] as SmsThread['messages'];
    expect(
      [thread({ unread: 1 }), thread({ messages: failed }), thread({}), thread({ unread: 1, status: 'SETTLED' }), thread({ unread: 1, linked: false })].map(
        test,
      ),
    ).toEqual([true, true, false, false, false]);
  });
});
