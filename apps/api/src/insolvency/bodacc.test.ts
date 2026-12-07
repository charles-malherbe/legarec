import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProviderRefused } from '../emails/resend';
import { BodaccClient, familyOf, kindOf, natureOf, noticesOf, sirensOf, type BodaccFetch } from './bodacc';

/**
 * A day of the export of the BODACC, recorded then made fictitious: the SIREN fail the key of Luhn, so that no company
 * holds them, and no name nor address is there. Ten notices: six that name a SIREN, one that names none, three that
 * cannot be read (another day, no number, a judgment that is not JSON). Read from the root, as the other tests that run in
 * a browser environment, where the address of a module is no file.
 */
const TEXT = readFileSync(join(process.cwd(), 'apps/api/src/insolvency/bodacc.sample.json'), 'utf8');
const SAMPLE = JSON.parse(TEXT) as unknown[];
const URL_OF = (id: string) => `https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:${id}`;

/** The BODACC as a test stands for it: what it was asked, and the answer given. */
const answering = (status: number, text: string | null) => {
  const asked: string[] = [];
  const http: BodaccFetch = (url) => {
    asked.push(url);
    return Promise.resolve({ status, body: text === null ? null : new Response(text).body });
  };
  return { asked, client: new BodaccClient(http) };
};

describe('a day of the BODACC', () => {
  it('reads each notice of collective procedure of the day, and counts what it cannot read', () => {
    const day = noticesOf(SAMPLE, '2026-12-04');
    expect(day.total).toBe(10);
    expect(day.skipped).toBe(3);
    expect(day.notices.map((notice) => notice.bodaccId)).toEqual([
      'A202600000101',
      'A202600000102',
      'A202600000103',
      'A202600000104',
      'A202600000105',
      'A202600000106',
    ]);
    expect(day.notices[0]).toEqual({
      bodaccId: 'A202600000101',
      sirens: ['900000002'],
      kind: 'ANNOUNCEMENT',
      publishedOn: '2026-12-04',
      family: 'OPENING',
      nature: 'OPENING_RECOVERY',
      judgedOn: '2026-12-01',
      court: 'Greffe du Tribunal de Commerce de Lyon',
      url: URL_OF('A202600000101'),
    });
    // A sole trader is named by the same register: « 900 000 003 ».
    expect(day.notices[1]).toMatchObject({ sirens: ['900000003'], family: 'OPENING', nature: 'OPENING_LIQUIDATION', judgedOn: '2026-12-02' });
    expect(day.notices[3]).toMatchObject({ family: 'FILING', nature: 'CLAIMS_FILED' });
    // A correction keeps its kind; an address outside the BODACC is never kept: its page is rebuilt from its number.
    expect(day.notices[4]).toMatchObject({ kind: 'CORRECTION', family: 'RULING', nature: 'CONVERSION_LIQUIDATION', url: URL_OF('A202600000105') });
    // A court too long to be shown is left out, never cut.
    expect(day.notices[5]).toMatchObject({ kind: 'CANCELLATION', family: 'EXTRACT', nature: 'PLAN_TRANSFER', court: null });
    // Nothing of a name nor of what the judgment adds.
    expect(JSON.stringify(day)).not.toContain('mandataire');
  });

  it('reads the SIREN of the register, spaced or not, and nothing else', () => {
    expect(sirensOf(['900 000 002', '900000002', 'RCS Lyon', '12345', ' 900 000 003 '])).toEqual(['900000002', '900000003']);
    expect(sirensOf(null)).toEqual([]);
  });

  it('knows the kinds, the families and the natures of the judgments as the BODACC writes them', () => {
    expect([kindOf('annonce'), kindOf('Rectificatif'), kindOf('annulation'), kindOf('avis nouveau'), kindOf(null)]).toEqual([
      'ANNOUNCEMENT',
      'CORRECTION',
      'CANCELLATION',
      'ANNOUNCEMENT',
      'ANNOUNCEMENT',
    ]);
    expect(
      [
        'Jugement d’ouverture',
        'Jugement prononçant',
        'Jugement de clôture',
        'Extrait de jugement',
        'Avis de dépôt',
        'Arrêt de la Cour d’Appel',
        'Avis divers',
      ].map(familyOf),
    ).toEqual(['OPENING', 'RULING', 'CLOSURE', 'EXTRACT', 'FILING', 'APPEAL', 'OTHER']);
    const natures: [string, string][] = [
      ['Jugement d’ouverture d’une procédure de sauvegarde', 'OPENING_SAFEGUARD'],
      ['Jugement d’ouverture d’une procédure de redressement judiciaire', 'OPENING_RECOVERY'],
      ['Jugement d’ouverture de liquidation judiciaire', 'OPENING_LIQUIDATION'],
      ['Jugement d’extension de liquidation judiciaire', 'EXTENSION'],
      ['Jugement de conversion en redressement judiciaire de la procédure de sauvegarde', 'CONVERSION_RECOVERY'],
      ['Jugement de conversion en liquidation judiciaire', 'CONVERSION_LIQUIDATION'],
      ['Jugement de conversion en liquidation judiciaire de la procédure de sauvegarde', 'CONVERSION_LIQUIDATION'],
      ['Jugement prononçant la résolution du plan de sauvegarde et le redressement judiciaire', 'RESOLUTION_RECOVERY'],
      ['Jugement prononçant la résolution du plan de redressement et la liquidation judiciaire', 'RESOLUTION_LIQUIDATION'],
      ['Jugement arrêtant le plan de sauvegarde', 'PLAN_SAFEGUARD'],
      ['Jugement de plan de redressement', 'PLAN_RECOVERY'],
      ['Jugement arrêtant un plan de cession', 'PLAN_TRANSFER'],
      ['Jugement modifiant le plan de redressement', 'PLAN_CHANGE'],
      ['Jugement mettant fin à la procédure de sauvegarde', 'END_OF_PROCEDURE'],
      ['Jugement de clôture pour insuffisance d’actif', 'CLOSURE_NO_ASSETS'],
      ['Jugement de clôture pour extinction du passif', 'CLOSURE_PAID'],
      ['Dépôt de l’état des créances', 'CLAIMS_FILED'],
      ['Liste des créances nées après le jugement d’ouverture d’une procédure de redressement judiciaire', 'CLAIMS_FILED'],
      ['Dépôt du projet de répartition', 'DISTRIBUTION_FILED'],
      ['Dépôt de l’état des créances et du projet de répartition', 'DISTRIBUTION_FILED'],
      ['Dépôt de l’état de collocation', 'DISTRIBUTION_FILED'],
      ['Jugement de faillite personnelle', 'PERSONAL_BANKRUPTCY'],
      ['Jugement d’interdiction de gérer', 'MANAGEMENT_BAN'],
      ['Arrêt de la cour d’appel infirmant une décision soumise à publicité', 'APPEAL_REVERSAL'],
      ['Autre jugement et ordonnance', 'OTHER'],
      ['', 'OTHER'],
    ];
    expect(natures.map(([words]) => [words, natureOf(words)])).toEqual(natures);
  });
});

describe('the client of the BODACC', () => {
  it('downloads the whole day of the collective procedures, and never names a debtor', async () => {
    const { asked, client } = answering(200, TEXT);
    expect(await client.day('2026-12-04')).toEqual(noticesOf(SAMPLE, '2026-12-04'));
    expect(asked).toHaveLength(1);
    const url = new URL(asked[0]!);
    expect(`${url.origin}${url.pathname}`).toBe(
      'https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/exports/json',
    );
    expect(url.searchParams.get('where')).toBe(`familleavis="collective" AND dateparution=date'2026-12-04'`);
    expect(url.searchParams.get('select')).toBe('id,dateparution,registre,jugement,tribunal,typeavis,url_complete');
    expect(asked[0]).not.toMatch(/\d{9}/u);
  });

  it('says a code, never what the BODACC answered nor what was asked', async () => {
    // Busy: tried again later, as a refusal of a provider.
    await expect(answering(429, 'Trop de requêtes').client.day('2026-12-04')).rejects.toBeInstanceOf(ProviderRefused);
    await expect(answering(429, 'Trop de requêtes').client.day('2026-12-04')).rejects.toThrow(/^PROVIDER_BUSY$/u);
    await expect(answering(503, 'Indisponible').client.day('2026-12-04')).rejects.toThrow(/^PROVIDER_FAILED$/u);
    await expect(answering(200, '<html>maintenance</html>').client.day('2026-12-04')).rejects.toThrow(/^PROVIDER_FAILED$/u);
    await expect(answering(200, '{"results": []}').client.day('2026-12-04')).rejects.toThrow(/^PROVIDER_FAILED$/u);
    await expect(answering(200, TEXT).client.day('demain')).rejects.toThrow(/^INVALID_DAY$/u);
    const cut = new BodaccClient(() => Promise.reject(new Error('getaddrinfo ENOTFOUND bodacc-datadila.opendatasoft.com')));
    await expect(cut.day('2026-12-04')).rejects.toThrow(/^PROVIDER_UNREACHABLE$/u);
    // An answer without a body is no day: an empty day is an empty list.
    await expect(answering(200, null).client.day('2026-12-04')).rejects.toThrow(/^PROVIDER_FAILED$/u);
    expect(await answering(200, '[]').client.day('2026-12-04')).toEqual({ notices: [], skipped: 0, total: 0 });
  });

  it('stops reading beyond its size, and waits no longer than its limit', async () => {
    const big = new BodaccClient(() => Promise.resolve({ status: 200, body: new Response(TEXT).body }), 10_000, 1_000);
    await expect(big.day('2026-12-04')).rejects.toThrow(/^PROVIDER_TOO_LARGE$/u);
    // The limit holds for the body too: a BODACC that answers, then never ends.
    const slow = new BodaccClient(
      (_url, init) =>
        Promise.resolve({
          status: 200,
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('['));
              init.signal.addEventListener('abort', () => controller.error(init.signal.reason));
            },
          }),
        }),
      50,
    );
    await expect(slow.day('2026-12-04')).rejects.toThrow(/^PROVIDER_UNREACHABLE$/u);
  });
});
