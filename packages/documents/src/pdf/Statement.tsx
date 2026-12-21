import type { ReactElement } from 'react';
import type { CharteAssets } from './Charte';
import { IssuerHead, NUMBERED_PAGES, PdfPage, Title, type FirmLine } from './parts';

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

const CSS = `${NUMBERED_PAGES}
  .figures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; margin: 3mm 0 2mm; break-inside: avoid; }
  .figures div { padding: 3mm 2.6mm; background: var(--panel); border: 0.26mm solid var(--line); border-radius: 2.5mm; text-align: center; }
  .figures strong { display: block; font-size: 13pt; line-height: 1.25; color: var(--navy); white-space: nowrap; }
  .figures .label { margin: 0.8mm 0 0; }
  .lines { margin: 0 0 2mm; font-size: 8.5pt; }
  .lines th, .lines td { padding-left: 1.8mm; padding-right: 1.8mm; }
  .lines + .lines { margin-top: 4mm; }
  /* The reference of the creditor keeps the width of a usual one (« FAC-2026-1000 »): names wrap first. */
  .lines td.ext { min-width: 28mm; }
  /* The written report of the month (question 313): each part kept whole with its title. */
  .written { break-inside: avoid; }
  .written p { margin: 0 0 1.6mm; }
  .note { margin: 0 0 3mm; padding-left: 3mm; border-left: 0.6mm solid var(--line); }
  .note p { margin: 0 0 1mm; }
`;

const titleOf = (data: StatementData) =>
  data.remittance ? `Relevé de reversement du ${data.remittance.on}` : data.report || `Relevé du ${data.period.from} au ${data.period.to}`;

/** The remittance first: its figures, its lines and its sum, then the period it belongs to. */
function RemittancePart({ data, remittance }: { data: StatementData; remittance: RemittanceData }): ReactElement {
  return (
    <>
      <Title>Relevé de reversement du {remittance.on}</Title>
      <p>
        Établi le {data.today} pour <strong>{data.creditor.legalName}</strong>. {remittance.state}.
        {remittance.invoice ? (
          <>
            {' '}
            Facture de commission n° <span className="ref">{remittance.invoice}</span>.
          </>
        ) : null}
      </p>
      <div className="figures">
        <div>
          <strong>{remittance.collected}</strong>
          <span className="label">Encaissé ({remittance.payments} encaissements)</span>
        </div>
        <div>
          <strong>{remittance.feeGross}</strong>
          <span className="label">Commission TTC</span>
        </div>
        <div>
          <strong>{remittance.net}</strong>
          <span className="label">Net reversé</span>
        </div>
      </div>

      <h2>Détail du reversement</h2>
      {remittance.lines.length ? (
        <table className="lines">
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
      <table className="lines">
        <tbody>
          <tr>
            <td>Encaissé</td>
            <td className="num">{remittance.collected}</td>
          </tr>
          <tr>
            <td>Commission HT</td>
            <td className="num">− {remittance.feeNet}</td>
          </tr>
          <tr>
            <td>TVA sur la commission</td>
            <td className="num">− {remittance.feeVat}</td>
          </tr>
          {remittance.credits ? (
            <tr>
              <td>Avoirs rendus</td>
              <td className="num">+ {remittance.credits}</td>
            </tr>
          ) : null}
          {remittance.clawbacks ? (
            <tr>
              <td>Reprises (chèques impayés après un reversement)</td>
              <td className="num">− {remittance.clawbacks}</td>
            </tr>
          ) : null}
          <tr className="total">
            <td colSpan={2}>
              <div className="sum">
                <span>Net reversé</span>
                <span>{remittance.net}</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      <h2>
        Période du {data.period.from} au {data.period.to}
      </h2>
    </>
  );
}

/**
 * Statement of a creditor, its monthly report (« Rapport mensuel – novembre 2026 ») or the statement of a remittance, at
 * the charte of the cabinet's models (06/12/2026), its texts unchanged: the logo and the firm, the title, the key figures
 * (the value first), then the tables, in a smaller text to hold their columns, and the legal line. Pages after the first
 * are numbered, and the head of a table comes again on each page.
 */
export function Statement({ data, assets }: { data: StatementData; assets: CharteAssets }): ReactElement {
  return (
    <PdfPage title={titleOf(data)} assets={assets} css={CSS}>
      <IssuerHead firm={data.firm} assets={assets} />
      {data.remittance ? (
        <RemittancePart data={data} remittance={data.remittance} />
      ) : data.report ? (
        <>
          <Title>{data.report}</Title>
          <p>
            Du {data.period.from} au {data.period.to}. Établi le {data.today} pour <strong>{data.creditor.legalName}</strong>.
          </p>
        </>
      ) : (
        <>
          <Title>
            Relevé du {data.period.from} au {data.period.to}
          </Title>
          <p>
            Établi le {data.today} pour <strong>{data.creditor.legalName}</strong>.
          </p>
        </>
      )}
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
      <div className="figures">
        <div>
          <strong>{data.totals.received}</strong>
          <span className="label">Encaissé sur la période</span>
        </div>
        <div>
          <strong>{data.totals.remitted}</strong>
          <span className="label">Reversé sur la période</span>
        </div>
        <div>
          <strong>{data.totals.cases}</strong>
          <span className="label">Dossiers suivis</span>
        </div>
      </div>

      <h2>Dossiers</h2>
      {data.cases.length ? (
        <table className="lines">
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
        <table className="lines">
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
            <tr className="total">
              <td colSpan={7}>
                <div className="sum">
                  <span>Total encaissé</span>
                  <span>{data.totals.received}</span>
                </div>
              </td>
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

      <p className="small foot">
        Relevé établi par {data.firm.name} pour le compte de {data.creditor.legalName}. Les sommes encaissées sont reversées sur votre compte, commission
        retenue avec la TVA. Paiements des débiteurs par chèque ou par virement uniquement.
      </p>
    </PdfPage>
  );
}
