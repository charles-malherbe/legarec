import type { ReactElement } from 'react';
import type { CharteAssets } from './Charte';
import { Band, FirmDocument, firmIdentity, KeyFigures, Totals, type FirmLine } from './parts';

/** « Relevé de reversement » (lot P): what the remittance itself holds; `credits` and `clawbacks` empty when nil. */
export interface RemittanceData {
  on: string;
  state: string;
  invoice: string;
  payments: string;
  collected: string;
  feeNet: string;
  feeVat: string;
  feeGross: string;
  credits: string;
  clawbacks: string;
  net: string;
  lines: { on: string; reference: string; externalReference: string; debtor: string; nature: string; amount: string; feeNet: string; feeVat: string }[];
}

/** What the statement of a creditor prints: its monthly report, or the statement of a remittance, then the period. */
export interface StatementData {
  firm: FirmLine;
  creditor: { name: string; legalName: string };
  period: { from: string; to: string };
  today: string;
  remittance: RemittanceData | null;
  /** « Rapport mensuel – novembre 2026 » for a whole calendar month (lot P). */
  report: string | null;
  /** The written report of the month (question 313), its parts with paragraphs only. */
  written: { parts: { title: string; paragraphs: string[] }[]; note: string } | null;
  totals: { received: string; remitted: string; cases: string };
  cases: { reference: string; externalReference: string; debtor: string; status: string; openedOn: string; confided: string; recovered: string }[];
  payments: { on: string; reference: string; externalReference: string; debtor: string; method: string; state: string; amount: string }[];
  /** The notes of the firm written for the creditor during the period (21/12/2026); no title without any. */
  notes: { on: string; reference: string; debtor: string; paragraphs: string[] }[];
  remittances: { on: string; count: string; collected: string; fee: string; net: string }[];
}

const CSS = `
  /* The reference of the creditor keeps the width of a usual one (« FAC-2026-1000 »): names wrap first. */
  .lines td.ext { min-width: 26mm; }
  /* The written report of the month (question 313): each part kept whole with its title. */
  .written { break-inside: avoid; }
  .written p { margin: 0 0 1.6mm; }
  .note { margin: 0 0 3mm; break-inside: avoid; }
  .note p { margin: 0 0 1mm; }
`;

const titleOf = (data: StatementData) =>
  data.remittance ? `Relevé de reversement du ${data.remittance.on}` : data.report || `Relevé du ${data.period.from} au ${data.period.to}`;

/** What the document is, its precision and its references: a remittance, a monthly report, or a period. */
function headOf(data: StatementData): { kind: string; subtitle: string; band: (readonly [string, string])[] } {
  const { remittance, period } = data;
  const creditor = ['Créancier', data.creditor.legalName] as const;
  const made = ['Établi le', data.today] as const;
  if (remittance)
    return {
      kind: 'Relevé de reversement',
      subtitle: 'Fonds recouvrés',
      band: [
        creditor,
        ['Reversement du', remittance.on],
        ['État', remittance.state],
        ['Facture de commission', remittance.invoice && `n° ${remittance.invoice}`],
        made,
      ],
    };
  const span = ['Période', `du ${period.from} au ${period.to}`] as const;
  if (!data.report) return { kind: 'Relevé', subtitle: 'Encaissements et reversements', band: [creditor, span, made] };
  // « Rapport mensuel – novembre 2026 »: its kind, then its month.
  const [kind = data.report, month = ''] = data.report.split(' – ');
  return { kind, subtitle: `${month.charAt(0).toUpperCase()}${month.slice(1)}`, band: [creditor, span, made] };
}

/** The remittance first: its figures, its lines and its sum, then the period it belongs to. */
function RemittancePart({ data, remittance }: { data: StatementData; remittance: RemittanceData }): ReactElement {
  return (
    <>
      <KeyFigures
        items={[
          [remittance.collected, `Encaissé (${remittance.payments} encaissement${remittance.payments === '1' ? '' : 's'})`],
          [remittance.feeGross, 'Commission TTC'],
          [remittance.net, 'Net reversé'],
        ]}
      />

      <h2>Détail du reversement</h2>
      {remittance.lines.length ? (
        <table className="lines dense">
          <thead>
            <tr>
              <th>Date</th>
              <th>Dossier</th>
              <th>Votre référence</th>
              <th>Débiteur</th>
              <th>Nature</th>
              <th className="num">Montant</th>
              <th className="num">Commission HT</th>
              <th className="num">TVA</th>
            </tr>
          </thead>
          <tbody>
            {remittance.lines.map((line, index) => (
              <tr key={index}>
                <td>{line.on}</td>
                <td className="ref">{line.reference}</td>
                <td className="ext">{line.externalReference}</td>
                <td>{line.debtor}</td>
                <td>{line.nature}</td>
                <td className="num">{line.amount}</td>
                <td className="num">{line.feeNet}</td>
                <td className="num">{line.feeVat}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">Aucune ligne dans ce reversement.</p>
      )}
      {/* The amounts taken off follow an en dash: Poppins has no minus sign (U+2212). */}
      <Totals
        wide
        lines={[
          ['Encaissé', remittance.collected],
          ['Commission HT', `–\u00a0${remittance.feeNet}`],
          ['TVA sur la commission', `–\u00a0${remittance.feeVat}`],
          ...(remittance.credits ? [['Avoirs rendus', `+\u00a0${remittance.credits}`] as const] : []),
          ...(remittance.clawbacks ? [['Reprises (chèques impayés après un reversement)', `–\u00a0${remittance.clawbacks}`] as const] : []),
        ]}
        label="Net reversé"
        total={remittance.net}
      />

      <h2>
        Période du {data.period.from} au {data.period.to}
      </h2>
    </>
  );
}

/**
 * Statement of a creditor, its monthly report (« Rapport mensuel – novembre 2026 ») or the statement of a remittance, laid out
 * as the cabinet's models (29/12/2026): its references, the key figures (the value first), then the tables, in a smaller text
 * to hold their columns, and the legal line. The head of a table comes again on each page.
 */
export function Statement({ data, assets }: { data: StatementData; assets: CharteAssets }): ReactElement {
  const head = headOf(data);
  return (
    <FirmDocument title={titleOf(data)} identity={firmIdentity(data.firm)} kind={head.kind} subtitle={head.subtitle} assets={assets} css={CSS}>
      <Band items={head.band} />
      {data.remittance && <RemittancePart data={data} remittance={data.remittance} />}
      {data.written ? (
        <>
          {data.written.parts.map((part, index) => (
            <section className="written" key={index}>
              <h2>{part.title}</h2>
              {part.paragraphs.map((paragraph, at) => (
                <p key={at}>{paragraph}</p>
              ))}
            </section>
          ))}
          <p className="small">{data.written.note}</p>
        </>
      ) : null}
      <KeyFigures
        items={[
          [data.totals.received, 'Encaissé sur la période'],
          [data.totals.remitted, 'Reversé sur la période'],
          [data.totals.cases, 'Dossiers suivis'],
        ]}
      />

      <h2>Dossiers</h2>
      {data.cases.length ? (
        <table className="lines dense">
          <thead>
            <tr>
              <th>Dossier</th>
              <th>Votre référence</th>
              <th>Débiteur</th>
              <th>Statut</th>
              <th>Ouvert le</th>
              <th className="num">Confié</th>
              <th className="num">Recouvré</th>
            </tr>
          </thead>
          <tbody>
            {data.cases.map((item, index) => (
              <tr key={index}>
                <td className="ref">{item.reference}</td>
                <td className="ext">{item.externalReference}</td>
                <td>{item.debtor}</td>
                <td>{item.status}</td>
                <td>{item.openedOn}</td>
                <td className="num">{item.confided}</td>
                <td className="num">{item.recovered}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">Aucun dossier ouvert pendant la période.</p>
      )}

      {data.notes.length ? (
        <>
          <h2>Notes du cabinet</h2>
          {data.notes.map((note, index) => (
            <div className="note" key={index}>
              <p>
                <strong>{note.on}</strong> · <span className="ref">{note.reference}</span>
                {note.debtor ? ` · ${note.debtor}` : ''}
              </p>
              {note.paragraphs.map((paragraph, at) => (
                <p key={at}>{paragraph}</p>
              ))}
            </div>
          ))}
        </>
      ) : null}

      <h2>Encaissements</h2>
      {data.payments.length ? (
        <table className="lines dense">
          <thead>
            <tr>
              <th>Date</th>
              <th>Dossier</th>
              <th>Votre référence</th>
              <th>Débiteur</th>
              <th>Mode</th>
              <th>État</th>
              <th className="num">Montant</th>
            </tr>
          </thead>
          <tbody>
            {data.payments.map((item, index) => (
              <tr key={index}>
                <td>{item.on}</td>
                <td className="ref">{item.reference}</td>
                <td className="ext">{item.externalReference}</td>
                <td>{item.debtor}</td>
                <td>{item.method}</td>
                <td>{item.state}</td>
                <td className="num">{item.amount}</td>
              </tr>
            ))}
            <tr className="sum">
              <td colSpan={6}>Total encaissé</td>
              <td className="num">{data.totals.received}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <p className="empty">Aucun encaissement pendant la période.</p>
      )}

      <h2>Reversements</h2>
      {data.remittances.length ? (
        <table className="lines">
          <thead>
            <tr>
              <th>Date</th>
              <th className="num">Encaissements</th>
              <th className="num">Encaissé</th>
              <th className="num">Commission TTC</th>
              <th className="num">Net reversé</th>
            </tr>
          </thead>
          <tbody>
            {data.remittances.map((item, index) => (
              <tr key={index}>
                <td>{item.on}</td>
                <td className="num">{item.count}</td>
                <td className="num">{item.collected}</td>
                <td className="num">{item.fee}</td>
                <td className="num">{item.net}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">Aucun reversement pendant la période.</p>
      )}

      <p className="small mention">
        Relevé établi par {data.firm.name} pour le compte de {data.creditor.legalName}. Les sommes encaissées sont reversées sur votre compte, commission
        retenue avec la TVA. Paiements des débiteurs par chèque ou par virement uniquement.
      </p>
    </FirmDocument>
  );
}
