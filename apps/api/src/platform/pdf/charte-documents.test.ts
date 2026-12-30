import {
  CaseStatement,
  PaymentPlan,
  Receipt,
  SignedPlan,
  renderPage,
  Rib,
  Statement,
  type CaseStatementData,
  type PaymentPlanData,
  type ReceiptData,
  type RibData,
  type SignedPlanData,
  type StatementData,
} from '@legarec/documents';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { ribView } from '../../modules/debtor-access/rib';
import { statementView, type RemittancePrint, type StatementPrint } from '../../modules/partners/statement-pdf';
import { charteAssets } from './charte';
import { PLACEHOLDER } from './pdf';

const assets = charteAssets(fileURLToPath(new URL('../../../templates/pdf/', import.meta.url)));
const receipt = (data: ReceiptData) => renderPage(createElement(Receipt, { data, assets }));
const plan = (data: PaymentPlanData) => renderPage(createElement(PaymentPlan, { data, assets }));
const caseStatement = (data: CaseStatementData) => renderPage(createElement(CaseStatement, { data, assets }));
const statement = (data: StatementData) => renderPage(createElement(Statement, { data, assets }));
const signedPlan = (data: SignedPlanData) => renderPage(createElement(SignedPlan, { data, assets }));
const rib = (data: RibData) => renderPage(createElement(Rib, { data, assets }));
const FIRM = {
  name: 'LEGAREC',
  address: '10 rue de la Paix, 75002 Paris',
  phone: '01 23 45 67 89',
  email: 'recouvrement@cabinet.example',
  siren: '732 829 007',
};
/** The firm at the foot of every page, as the style of the page writes it (its « @ » escaped). */
const FOOT = "content: 'LEGAREC · SIREN 732 829 007 · 10 rue de la Paix, 75002 Paris · 01 23 45 67 89 · www.legarec.fr'";
const LEGAL = { legalForm: 'SAS au capital de 10 000 €', rcs: 'RCS Paris 732 829 007' };
/** The text of a page, without its styles and its tags (a word in bold, or a reference kept whole, stays with its point). */
const text = (html: string) =>
  html
    .replace(/<style>[\s\S]*?<\/style>/gu, '')
    .replace(/<\/?strong>|<span class="ref">|<\/span>/gu, '')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/\s+/gu, ' ');
/** What each of these documents takes from the charte: the logo of the kit, its fonts, its numbered pages, nothing left to fill. */
const atCharte = (html: string) => {
  expect(html).toContain('<img class="logo" src="data:image/png;base64,');
  expect(html).toContain("font-weight: 700; font-style: normal; src: url('data:font/woff;base64,");
  expect(html).toContain("font-family: 'Roboto'; font-weight: 700; font-style: normal; src: url('data:font/woff;base64,");
  expect(html).toContain("content: 'Page ' counter(page) ' / ' counter(pages)");
  expect(html).not.toMatch(/font-family:\s*Arial/u);
  expect(html).not.toContain('{{');
};
const print: StatementPrint = {
  creditor: { name: 'Matériaux Delta', legalName: 'Matériaux Delta SAS' },
  from: '2026-11-01',
  to: '2026-11-30',
  cases: [
    {
      reference: 'LGR-2026-00001',
      externalReference: 'F-1',
      debtor: 'Boulangerie Rivaud',
      status: 'PLAN',
      openedOn: '2026-11-02',
      confided: 80_000,
      recovered: 40_000,
    },
  ],
  payments: [
    { on: '2026-11-04', reference: 'LGR-2026-00001', externalReference: 'F-1', debtor: 'Boulangerie Rivaud', method: 'CHEQUE', amount: 40_000, bounced: false },
  ],
  remittances: [{ on: '2026-11-15', count: 1, collected: 40_000, fee: 3_840, net: 36_160 }],
};

/** The documents the application writes by a button, laid out as the cabinet's models of 29/12/2026, their texts word for word. */
describe('the other documents at the charte of the cabinet', () => {
  it('prints a receipt with its references, its parties and the amount paid as a total', () => {
    const html = receipt({
      firm: FIRM,
      receipt: { number: 'Q-2026-00012', date: '05/12/2026' },
      creditor: { name: 'Matériaux Delta' },
      debtor: { name: 'Boulangerie Rivaud' },
      case: { reference: 'LGR-2026-00001' },
      payment: { method: 'Chèque', receivedOn: '04/12/2026', amount: '400.00 €' },
      lines: [
        { label: 'Intérêts de retard', amount: '12.00 €' },
        { label: 'Principal', amount: '388.00 €' },
      ],
    });
    atCharte(html);
    expect(html).toContain(FOOT);
    expect(html).toContain('<div class="totals"><div class="grand"><span>Montant payé</span><span>400.00 €</span>');
    expect(text(html)).toContain(
      'Quittance Reçu de paiement N° de quittance Q-2026-00012 Émise le 05/12/2026 Dossier LGR-2026-00001 Reçu le 04/12/2026 Moyen de paiement Chèque Pour le compte de Matériaux Delta Reçu de Boulangerie Rivaud Nous accusons réception du paiement de Boulangerie Rivaud au titre du dossier LGR-2026-00001 : Affectation du paiement Montant Intérêts de retard 12.00 € Principal 388.00 € Montant payé 400.00 € Cette quittance vaut reçu du montant indiqué. Elle ne vaut pas solde de tout compte tant qu’un montant reste dû. Paiement par chèque ou par virement uniquement.',
    );
  });

  it('names the creditor and the debtor with their address and their SIREN on a receipt, a plan and its certificate (30/12/2026)', () => {
    const parties = {
      creditor: { name: 'Matériaux Delta', address: '1 rue du Port, 69003 Lyon', siren: '732 829 007' },
      debtor: { name: 'Jean Rivaud', address: '12 rue des Forges, 21000 Dijon', siren: '' },
    };
    const common = { firm: FIRM, ...parties, case: { reference: 'LGR-2026-00001' } };
    const proposed = {
      ...common,
      date: '05/12/2026',
      plan: { total: '300.00 €', count: 1, transfer: false },
      installments: [{ number: '1/1', dueOn: '05/01/2027', amount: '300.00 €' }],
      payment: { holder: '', iban: '', bic: '', chequePayee: 'LEGAREC', chequeAddress: '10 rue de la Paix, 75002 Paris' },
    };
    const signature = {
      signer: 'Jean Rivaud',
      signedAt: '05/12/2026 à 10:12',
      signedAtUtc: '2026-12-05T09:12:00.000Z',
      channelLabel: 'par SMS',
      destination: '•• 78',
      ip: '192.0.2.1',
      userAgent: 'Firefox',
      consentText: 'J’accepte',
      consentVersion: '01/12/2026',
      documentSha256: 'a'.repeat(64),
      certificate: 'b'.repeat(64),
      seal: 'c'.repeat(64),
    };
    const receiptData = {
      ...common,
      receipt: { number: 'Q-1', date: '05/12/2026' },
      payment: { method: 'Chèque', receivedOn: '04/12/2026', amount: '1.00 €' },
      lines: [],
    };
    const named = (first: string, second: string) =>
      `${first} Matériaux Delta 1 rue du Port, 69003 Lyon SIREN 732 829 007 ${second} Jean Rivaud 12 rue des Forges, 21000 Dijon `;
    expect(text(receipt(receiptData))).toContain(`${named('Pour le compte de', 'Reçu de')}Nous accusons`);
    expect(text(plan(proposed))).toContain(`${named('Créancier', 'Débiteur')}Proposé à`);
    expect(text(signedPlan({ ...proposed, signature })).split(named('Créancier', 'Débiteur'))).toHaveLength(3);
  });

  it('prints a payment plan with its installments, its total and the means of payment in a box', () => {
    const page = (transfer: boolean) =>
      plan({
        firm: FIRM,
        creditor: { name: 'Matériaux Delta' },
        debtor: { name: 'Boulangerie Rivaud' },
        case: { reference: 'LGR-2026-00001' },
        date: '05/12/2026',
        plan: { total: '600.00 €', count: 2, transfer },
        installments: [
          { number: '1/2', dueOn: '05/01/2027', amount: '300.00 €' },
          { number: '2/2', dueOn: '05/02/2027', amount: '300.00 €' },
        ],
        payment: {
          holder: 'LEGAREC – compte dédié',
          iban: 'FR76 3000 6000 0112 3456 7890 189',
          bic: 'AGRIFRPP',
          chequePayee: 'LEGAREC',
          chequeAddress: '10 rue de la Paix, 75002 Paris',
        },
      });
    atCharte(page(true));
    expect(text(page(true))).toContain(
      'Échéancier de paiement Recouvrement amiable Dossier LGR-2026-00001 Date 05/12/2026 Total 600.00 € Créancier Matériaux Delta Débiteur Boulangerie Rivaud Proposé à Boulangerie Rivaud : 600.00 € en 2 mensualités. N° Échéance Montant 1/2 05/01/2027 300.00 € 2/2 05/02/2027 300.00 € Total 600.00 € Moyen de paiement Par virement à l’ordre de LEGAREC – compte dédié : IBAN FR76 3000 6000 0112 3456 7890 189 · BIC AGRIFRPP. Indiquez la référence LGR-2026-00001 dans le libellé. Par chèque à l’ordre de LEGAREC, envoyé à 10 rue de la Paix, 75002 Paris. Indiquez la référence LGR-2026-00001 au dos du chèque. Cet échéancier prend effet lorsque vous le signez dans votre espace de paiement, avec un code reçu par SMS ou par e-mail : la date de votre signature et l’empreinte de ce document sont conservées. Les relances sont suspendues tant que les mensualités sont réglées. Paiement par chèque ou par virement uniquement.',
    );
    expect(text(page(false))).toContain(
      'Moyen de paiement Par chèque à l’ordre de LEGAREC, envoyé à 10 rue de la Paix, 75002 Paris. Indiquez la référence LGR-2026-00001 au dos du chèque. Par virement à l’ordre de LEGAREC – compte dédié : IBAN',
    );
    expect(page(false)).toMatch(/<div class="box"><p><strong>Par chèque/u);
  });

  it('prints a signed plan, then its certificate of signature on a page of its own, every value escaped', () => {
    const html = signedPlan({
      firm: FIRM,
      creditor: { name: 'Matériaux Delta' },
      debtor: { name: 'Boulangerie Rivaud' },
      case: { reference: 'LGR-2026-00001' },
      date: '04/12/2026',
      plan: { total: '300.00 €', count: 1, transfer: false },
      installments: [{ number: '1/1', dueOn: '05/01/2027', amount: '300.00 €' }],
      payment: { holder: 'LEGAREC', iban: '', bic: '', chequePayee: 'LEGAREC', chequeAddress: '10 rue de la Paix, 75002 Paris' },
      signature: {
        signer: 'Jean Rivaud',
        signedAt: '05/12/2026 à 10:12',
        signedAtUtc: '2026-12-05T09:12:00.000Z',
        channelLabel: 'par SMS',
        destination: '06 •• •• •• 12',
        ip: '203.0.113.4',
        userAgent: '<script>alert(1)</script>',
        consentText: 'J’accepte l’échéancier',
        consentVersion: '01/12/2026',
        documentSha256: 'ab',
        certificate: 'cd',
        seal: 'ef',
      },
    });
    atCharte(html);
    expect(html).toMatch(/<section class="certificate"><header class="doc-head">.+?<h1 class="kind">Certificat de signature<small>/u);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    // The other means of payment, its values still missing, is left out.
    expect(text(html)).not.toContain('Par virement à l’ordre');
    expect(text(html)).toContain(
      'Cet échéancier a été signé dans votre espace de paiement le 05/12/2026 à 10:12, avec un code reçu par SMS : le certificat de signature suit.',
    );
    expect(text(html)).toContain(
      'Signataire (nom saisi) Jean Rivaud Date et heure (Paris) 05/12/2026 à 10:12 Date et heure (UTC) 2026-12-05T09:12:00.000Z Code à usage unique reçu par SMS au 06 •• •• •• 12 Adresse IP 203.0.113.4',
    );
  });

  it('prints the account statement of a case, its balance closed by its total', () => {
    const html = caseStatement({
      firm: FIRM,
      case: { reference: 'LGR-2026-00001' },
      debtor: { name: 'Boulangerie Rivaud' },
      creditor: { name: 'Matériaux Delta' },
      today: '05/12/2026',
      invoices: [{ number: 'F-1', dueOn: '01/10/2026', principal: '500.00 €', left: '100.00 €' }],
      payments: [],
      owed: { principal: '100.00 €', interest: '2.10 €', fees: '40.00 €', showInterest: true, showFees: false, total: '102.10 €' },
    });
    atCharte(html);
    expect(text(html)).toContain(
      'Relevé de compte Recouvrement amiable Dossier LGR-2026-00001 Arrêté au 05/12/2026 Créancier Matériaux Delta Débiteur Boulangerie Rivaud Factures Facture Échéance Montant Reste dû F-1 01/10/2026 500.00 € 100.00 € Paiements reçus Aucun paiement reçu à ce jour. Solde Principal restant dû 100.00 € Intérêts de retard 2.10 € Total restant dû au 05/12/2026 102.10 € Les intérêts courent jusqu’au paiement complet. Paiement par chèque ou par virement uniquement. Un chèque revenu impayé ne compte pas dans les paiements reçus.',
    );
  });

  it('prints the monthly report and the statement of a remittance of a creditor, the value of each key figure first', () => {
    const firm = { ...FIRM, siren: '732829007' };
    const report = statement(statementView(print, firm, '2026-12-05'));
    atCharte(report);
    expect(report).toMatch(/<tr class="sum"><td colSpan="6">Total encaissé<\/td><td class="num">400\.00\s€<\/td>/u);
    expect(text(report)).toContain(
      'Rapport mensuel Novembre 2026 Créancier Matériaux Delta SAS Période du 01/11/2026 au 30/11/2026 Établi le 05/12/2026 400.00 € Encaissé sur la période 361.60 € Reversé sur la période 1 Dossiers suivis Dossiers Dossier Votre référence Débiteur Statut Ouvert le Confié Recouvré LGR-2026-00001 F-1 Boulangerie Rivaud Échéancier 02/11/2026 800.00 € 400.00 € Encaissements',
    );
    expect(text(report)).toContain(
      'Relevé établi par LEGAREC pour le compte de Matériaux Delta SAS. Les sommes encaissées sont reversées sur votre compte, commission retenue avec la TVA. Paiements des débiteurs par chèque ou par virement uniquement.',
    );
    expect(text(report)).not.toContain('Notes du cabinet');
    // The notes written for the creditor (21/12/2026), before the payments; never in the statement of a remittance.
    const notes = [{ on: '2026-11-20', reference: 'LGR-2026-00001', text: 'Virement annoncé.\nSolde en deux fois <b>.' }];
    const noted = statement(statementView(print, firm, '2026-12-05', null, null, notes));
    expect(noted).toContain('&lt;b&gt;');
    expect(text(noted)).toContain(
      'Notes du cabinet 20/11/2026 · LGR-2026-00001 · Boulangerie Rivaud Virement annoncé. Solde en deux fois &lt;b&gt;. Encaissements',
    );
    const remittance: RemittancePrint = {
      on: '2026-11-15',
      paid: true,
      invoice: 'FA-2026-0007',
      payments: 1,
      collected: 40_000,
      feeNet: 3_200,
      feeVat: 640,
      feeGross: 3_840,
      credits: 0,
      net: 36_160,
      lines: [
        {
          kind: 'PAYMENT',
          on: '2026-11-04',
          reference: 'LGR-2026-00001',
          externalReference: 'F-1',
          debtor: 'Boulangerie Rivaud',
          method: 'CHEQUE',
          amount: 40_000,
          feeNet: 3_200,
          feeVat: 640,
        },
      ],
    };
    const ofRemittance = text(statement(statementView(print, firm, '2026-12-05', remittance, null, notes)));
    expect(ofRemittance).toContain(
      'Relevé de reversement Fonds recouvrés Créancier Matériaux Delta SAS Reversement du 15/11/2026 État Versé le 15/11/2026 Facture de commission n° FA-2026-0007 Établi le 05/12/2026 400.00 € Encaissé (1 encaissement) 38.40 € Commission TTC 361.60 € Net reversé Détail du reversement',
    );
    expect(ofRemittance).not.toContain('Notes du cabinet');
    expect(ofRemittance).toMatch(/Net reversé 361\.60 € Période du 01\/11\/2026 au 30\/11\/2026 /u);
  });

  it('prints the RIB of the dedicated account and the reference to give, in a box', () => {
    const html = rib(
      ribView({ ...FIRM, ...LEGAL, bank: 'Banque Exemple', holder: 'LEGAREC – compte dédié', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' }),
    );
    atCharte(html);
    expect(html).toContain('<div class="box"><p><strong>Référence à indiquer (obligatoire)</strong>');
    expect(text(html)).toContain(
      'RIB Relevé d’identité bancaire Titulaire du compte LEGAREC – compte dédié Banque Banque Exemple IBAN FR76 3000 6000 0112 3456 7890 189 BIC AGRIFRPP Référence à indiquer (obligatoire) : la référence de votre dossier, imprimée sur votre courrier (LGR-…), dans le libellé du virement. Sans elle, votre paiement ne peut pas être rattaché à votre dossier.',
    );
    // Its RCS says its SIREN: once is enough.
    expect(html).toContain("content: 'LEGAREC · SAS au capital de 10 000 \\20ac  · RCS Paris 732 829 007 · 10 rue de la Paix");
    expect(html).not.toContain('SIREN');
    // Without them, the account and the name of the firm still leave.
    const alone = { ...FIRM, address: '', phone: '', email: '', siren: '', legalForm: '', rcs: '', bank: '' };
    const bare = rib(ribView({ ...alone, holder: 'LEGAREC', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' }));
    expect(bare).toContain("content: 'LEGAREC · www.legarec.fr'");
    expect(text(bare)).toContain('Titulaire du compte LEGAREC IBAN');
  });

  it('leaves a value between brackets where the API finds it: the PDF is refused', () => {
    const html = rib(
      ribView({ ...FIRM, ...LEGAL, bank: '', siren: '[SIREN]', rcs: '', holder: 'LEGAREC', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' }),
    );
    expect(PLACEHOLDER.test(html.replace(/<[^>]+>/gu, ' '))).toBe(true);
  });
});
