import type { EmailThread } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../lib/client';
import { answerOf, paragraphsOf, quotaOf, sent, type Sender } from './mailbox';

const mail = (part: Partial<EmailThread>) =>
  ({ source: 'EMAIL', verified: true, category: 'PAYMENT', email: 'a@b.example', canAct: true, ...part }) as EmailThread;

describe('mailbox', () => {
  it.each([
    ['email', {}],
    ['space', { source: 'DEBTOR_PORTAL', email: '' }],
    ['email', { source: 'DEBTOR_PORTAL', verified: false }],
    ['unreachable', { source: 'DEBTOR_PORTAL', verified: false, email: '' }],
    ['bounce', { category: 'BOUNCE' }],
    ['locked', { canAct: false, category: 'BOUNCE' }],
  ] as const)('answers by: %s', (way, part) => expect(answerOf(mail(part))).toBe(way));
  it('cuts a text into paragraphs, and warns near the quota', () => {
    expect(paragraphsOf('Bonjour,\n\n \nMerci.\nÀ bientôt\n\n')).toEqual(['Bonjour,', 'Merci.\nÀ bientôt']);
    const sender = (sentThisHour: number) => ({ hourlyQuota: 180, sentThisHour }) as Sender;
    expect(quotaOf(sender(12)).text).toBeNull();
    expect(quotaOf(sender(165))).toMatchObject({ left: 15, text: expect.stringContaining('Encore 15 envois') as string });
    expect(quotaOf(sender(180))).toMatchObject({ left: 0, text: expect.stringContaining('atteint') as string });
  });
  it('says why nothing left, and keeps an unknown failure', async () => {
    await expect(sent(Promise.reject(new ApiError(422, { code: 'NOT_A_CONTACT' })))).rejects.toThrow('contact enregistré');
    const unknown = new ApiError(500, null);
    await expect(sent(Promise.reject(unknown))).rejects.toBe(unknown);
  });
});
