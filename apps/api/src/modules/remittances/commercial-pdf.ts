import { COMMERCIAL_SUBJECTS, formatCents, formatSiren } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';

/** What `app.commercial_print` reads of an issued quote or contract (question 300): amounts in cents, days as `2026-12-05`. */
export interface CommercialPrint {
  id: string;
  kind: 'QUOTE' | 'CONTRACT';
  templateId: string;
  number: string;
  issuedOn: string;
  validUntil: string | null;
  net: number | null;
  vat: number | null;
  gross: number | null;
  snapshot: {
    firm: Record<string, string>;
    client: {
      name: string;
      legalName: string;
      address: string | null;
      postalCode?: string | null;
      city?: string | null;
      siren: string | null;
      vatNumber?: string | null;
      signer: string | null;
      prospect?: boolean;
    };
  };
  terms: { id: string; label: string; value: string }[];
  decision: 'ACCEPTED' | 'REFUSED' | 'SIGNED' | null;
  decidedOn: string | null;
  creditorId: string | null;
  lines: { label: string; net: number; vat: number; gross: number }[];
}

/** An issued quote or contract, for whoever reads the billing; null for anything else (an invoice, a credit note, nothing). */
export const readCommercialPrint = async (tx: Transaction, id: string): Promise<CommercialPrint | null> => {
  const [row] = await tx.$queryRaw<{ data: CommercialPrint | null }[]>`SELECT app.commercial_print(${id}::uuid) AS data`;
  return row?.data ?? null;
};

/** The name of its file: its number only, never anyone's name. */
export const commercialFileName = (print: Pick<CommercialPrint, 'kind' | 'number'>) => `${print.kind === 'QUOTE' ? 'devis' : 'contrat'}-${print.number}.pdf`;

const day = (value: string) => value.slice(0, 10).split('-').reverse().join('/');
const money = (cents: number) => formatCents(cents, { decimals: 'always' });

/**
 * The data of the template `commercial.hbs`: the firm and the client as they were at the issuance, the form and the RCS
 * of the firm as they are (`current`). No electronic signature (question 299): the client dates and signs the paper.
 */
export function commercialView(print: CommercialPrint, current: Record<string, string>) {
  const quote = print.kind === 'QUOTE';
  const firm = { ...current, ...print.snapshot.firm };
  const client = print.snapshot.client;
  const term = (id: string) => print.terms.find((item) => item.id === id)?.value ?? '';
  const subject = COMMERCIAL_SUBJECTS[print.templateId] ?? '';
  const identity = `${firm.name}, ${current.legalForm}. ${firm.rcs}`;
  const notes: string[] = [];
  if (print.decision === 'ACCEPTED' && print.decidedOn) notes.push(`Devis accepté le ${day(print.decidedOn)}.`);
  if (print.decision === 'REFUSED' && print.decidedOn) notes.push(`Devis refusé le ${day(print.decidedOn)}.`);
  if (print.decision === 'SIGNED' && print.decidedOn) notes.push(`Contrat signé le ${day(print.decidedOn)}.`);
  return {
    quote,
    firm: { ...firm, siren: formatSiren(firm.siren ?? '') },
    document: {
      title: quote ? 'Devis' : 'Contrat',
      number: print.number,
      issuedOn: day(print.issuedOn),
      validUntil: print.validUntil ? day(print.validUntil) : '',
    },
    client: {
      legalName: client.legalName || client.name,
      address: [client.address, [client.postalCode, client.city].filter(Boolean).join(' ')].filter((line): line is string => Boolean(line)),
      siren: client.siren ? formatSiren(client.siren) : '',
      vatNumber: client.vatNumber ?? '',
      signer: client.signer ?? '',
    },
    subject: quote ? subject : `${subject} entre ${firm.name} et ${client.legalName || client.name}`,
    lines: print.lines.map((line) => ({ label: line.label, net: money(line.net), vat: money(line.vat), gross: money(line.gross) })),
    totals: quote ? { net: money(print.net ?? 0), vat: money(print.vat ?? 0), gross: money(print.gross ?? 0) } : null,
    // The articles of the preview of Facturation, with the terms as typed.
    articles: quote
      ? []
      : [
          ['Objet', 'Le créancier confie au cabinet le recouvrement amiable de ses factures impayées, transmises par import ou depuis son espace en ligne.'],
          ['Rémunération', `Commission de ${term('rate')} sur les sommes effectivement encaissées, et frais d’ouverture de ${term('fee')} par dossier.`],
          ['Reversements', 'Les sommes encaissées sont reversées chaque mois, déduction faite de la commission, avec un relevé détaillé.'],
          ['Échéanciers', `Le cabinet peut accorder un échéancier ${term('plan')} ; au-delà, l’accord écrit du créancier est requis.`],
          ['Durée', `À compter du ${term('start')}, pour ${term('term')}, résiliable avec un préavis de ${term('notice')}.`],
          [
            'Données personnelles',
            'Le cabinet traite les données des dossiers en sous-traitant du créancier (article 28 du RGPD), et en responsable du traitement pour sa comptabilité, sa sécurité, son personnel et sa téléphonie.',
          ],
        ].map(([title, text]) => ({ title, text })),
    notes,
    // The conditions of the quote or the contract, then the identity of the firm.
    terms: quote
      ? `Devis valable 30 jours, jusqu’au ${print.validUntil ? day(print.validUntil) : ''}. Bon pour accord : retour du devis daté et signé. Les frais de procédure réels sont refacturés sur justificatif.`
      : 'Le cabinet agit au nom et pour le compte du créancier, dans le respect des articles R124-1 et suivants du Code des procédures civiles d’exécution. Les fonds encaissés sont reversés sur un compte dédié.',
    identity,
  };
}
