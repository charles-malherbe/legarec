import { describe, expect, it } from 'vitest';
import { feedLineOf, GoCardlessFeed, type BankFeedError, type FeedFetch } from './bank-feed';
import { proposalOf, proposalsByTransaction, type Candidate } from './matching';

const KEYS = { secretId: 'id-x', secretKey: 'key-x' };
type Call = { url: string; method: string; headers: Record<string, string>; body?: string };

/** GoCardless as its documentation answers: no test ever reaches it. */
function fake(answers: Record<string, { status: number; body: unknown }>) {
  const calls: Call[] = [];
  const http: FeedFetch = (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, ...(init.body ? { body: init.body } : {}) });
    const path = new URL(url).pathname;
    const answer = answers[`${init.method} ${path}`] ?? { status: 404, body: {} };
    return Promise.resolve({ status: answer.status, json: () => Promise.resolve(answer.body) });
  };
  return { http, calls };
}
const TOKEN = { 'POST /api/v2/token/new/': { status: 200, body: { access: 'tok', access_expires: 86_400 } } };

describe('GoCardless Bank Account Data (17/12/2026)', () => {
  it('asks a consent: a token, a read-only agreement of 90 days, then the link of the bank', async () => {
    const { http, calls } = fake({
      ...TOKEN,
      'POST /api/v2/agreements/enduser/': { status: 201, body: { id: 'agr-1' } },
      'POST /api/v2/requisitions/': { status: 201, body: { id: 'req-1', link: 'https://ob.gocardless.com/psd2/start/req-1' } },
    });
    const made = await new GoCardlessFeed(http).connect(KEYS, {
      institution: 'BNP_PARIBAS_BNPAFRPP',
      redirect: 'https://espace.legarec.fr/comptabilite',
      reference: 'c1',
      days: 90,
    });
    expect(made).toEqual({ requisitionRef: 'req-1', link: 'https://ob.gocardless.com/psd2/start/req-1' });
    expect(JSON.parse(calls[0]!.body!)).toEqual({ secret_id: 'id-x', secret_key: 'key-x' });
    expect(JSON.parse(calls[1]!.body!)).toEqual({
      institution_id: 'BNP_PARIBAS_BNPAFRPP',
      max_historical_days: 90,
      access_valid_for_days: 90,
      access_scope: ['details', 'transactions'],
    });
    expect(calls[1]!.headers.authorization).toBe('Bearer tok');
    expect(JSON.parse(calls[2]!.body!)).toMatchObject({ agreement: 'agr-1', institution_id: 'BNP_PARIBAS_BNPAFRPP', reference: 'c1' });
    // Only reading: no call ever leaves for a payment.
    expect(calls.every((call) => !/payment/u.test(call.url))).toBe(true);
  });

  it('says where the consent stands, and reads the booked lines in our words', async () => {
    const { http, calls } = fake({
      ...TOKEN,
      'GET /api/v2/requisitions/req-1/': { status: 200, body: { id: 'req-1', status: 'LN', accounts: ['acc-1'] } },
      'GET /api/v2/accounts/acc-1/details/': { status: 200, body: { account: { iban: 'FR7630006000011234567890189' } } },
      'GET /api/v2/accounts/acc-1/transactions/': {
        status: 200,
        body: {
          transactions: {
            booked: [
              {
                transactionId: 't1',
                bookingDate: '2026-12-15',
                transactionAmount: { amount: '450.00', currency: 'EUR' },
                debtorName: 'Durand SARL',
                debtorAccount: { iban: 'FR7610278060000002049670154' },
                remittanceInformationUnstructured: 'LGR-2026-00012',
              },
              { transactionId: 't2', bookingDate: '2026-12-15', transactionAmount: { amount: '-30.00', currency: 'EUR' }, creditorName: 'Banque' },
              { transactionId: 't3', bookingDate: '2026-12-15', transactionAmount: { amount: '10.00', currency: 'USD' } },
            ],
            pending: [{ transactionId: 'p1' }],
          },
        },
      },
    });
    const feed = new GoCardlessFeed(http);
    expect(await feed.requisition(KEYS, 'req-1')).toEqual({ state: 'LINKED', accounts: ['acc-1'] });
    expect(await feed.iban(KEYS, 'acc-1')).toBe('FR7630006000011234567890189');
    expect(await feed.transactions(KEYS, 'acc-1', '2026-12-01')).toEqual([
      {
        fingerprint: 'GC:t1',
        bookedOn: '2026-12-15',
        amount: 45_000,
        counterparty: 'Durand SARL',
        text: 'LGR-2026-00012',
        iban: 'FR7610278060000002049670154',
      },
      { fingerprint: 'GC:t2', bookedOn: '2026-12-15', amount: -3000, counterparty: 'Banque', text: '', iban: null },
    ]);
    expect(calls.at(-1)!.url).toContain('date_from=2026-12-01');
    // One token for all of them.
    expect(calls.filter((call) => call.url.endsWith('/token/new/'))).toHaveLength(1);
  });

  it('puts its refusals in our words', async () => {
    const refused = async (status: number) => {
      const { http } = fake({ ...TOKEN, 'GET /api/v2/requisitions/r/': { status, body: {} } });
      return new GoCardlessFeed(http).requisition(KEYS, 'r').catch((error: unknown) => (error as BankFeedError).code);
    };
    expect(await refused(429)).toBe('LIMIT');
    expect(await refused(403)).toBe('CONSENT');
    expect(await refused(500)).toBe('FAILED');
    const { http } = fake({ 'POST /api/v2/token/new/': { status: 401, body: {} } });
    await expect(new GoCardlessFeed(http).requisition(KEYS, 'r')).rejects.toMatchObject({ code: 'KEYS' });
  });

  it('leaves out what cannot be read', () => {
    expect(feedLineOf({ transactionAmount: { amount: 'x', currency: 'EUR' }, bookingDate: '2026-12-01' })).toBeNull();
    expect(feedLineOf({ transactionAmount: { amount: '1.00', currency: 'EUR' } })).toBeNull();
  });
});

const candidate = (some: Partial<Candidate>): Candidate => ({
  transaction_id: 't1',
  case_id: 'k1',
  reference: 'LGR-2026-00012',
  debtor: 'Durand SARL',
  creditor: 'Alpha',
  by_reference: false,
  by_transfer: false,
  by_installment: false,
  name_similarity: null,
  by_iban: false,
  can_act: true,
  ...some,
});

describe('proposals of a credit', () => {
  it('weighs the reference most, and reconciles the transfer announced rather than recording another', () => {
    expect(proposalOf(candidate({ by_reference: true, by_transfer: true }))).toMatchObject({
      score: 80,
      reasons: ['REFERENCE', 'TRANSFER'],
      mode: 'RECONCILE',
    });
    expect(proposalOf(candidate({ by_installment: true, name_similarity: 0.5 }))).toMatchObject({
      score: 25,
      reasons: ['INSTALLMENT', 'NAME'],
      mode: 'RECORD',
    });
    expect(proposalOf(candidate({ name_similarity: 0.3 })).reasons).toEqual([]);
  });

  it('keeps the three best of each credit, the best first', () => {
    const grouped = proposalsByTransaction([
      candidate({ case_id: 'a', reference: 'LGR-2026-00001', by_installment: true }),
      candidate({ case_id: 'b', reference: 'LGR-2026-00002', by_reference: true }),
      candidate({ case_id: 'c', reference: 'LGR-2026-00003', by_iban: true }),
      candidate({ case_id: 'd', reference: 'LGR-2026-00004', name_similarity: 0.9 }),
      candidate({ case_id: 'e', reference: 'LGR-2026-00005', name_similarity: 0.2 }),
    ]);
    expect(grouped.get('t1')!.map((item) => item.caseId)).toEqual(['b', 'c', 'd']);
  });
});
