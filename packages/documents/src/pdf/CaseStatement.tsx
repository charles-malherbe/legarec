import type { ReactElement } from 'react';
import type { CharteAssets } from './Charte';
import { IssuerHead, NUMBERED_PAGES, PdfPage, Title, type FirmLine } from './parts';

/** What the account statement of a case prints, every value already written as the firm reads it. */
export interface CaseStatementData {
  firm: FirmLine;
  case: { reference: string };
  debtor: { name: string };
  creditor: { name: string };
  today: string;
  invoices: { number: string; dueOn: string; principal: string; left: string }[];
  payments: { on: string; method: string; state: string; amount: string }[];
  owed: { principal: string; interest: string; fees: string; showInterest: boolean; showFees: boolean; total: string };
}

const CSS = `${NUMBERED_PAGES}
  .lines { margin: 0 0 2mm; }
`;

/**
 * Account statement of a case, joined to a message (question 240), at the charte of the cabinet's models (06/12/2026), its
 * texts unchanged: the logo and the firm, the title, the invoices, the payments received, the balance and its total, then
 * the legal line. Pages after the first are numbered.
 */
export function CaseStatement({ data, assets }: { data: CaseStatementData; assets: CharteAssets }): ReactElement {
  return (
    <PdfPage title={`Relevé de compte ${data.case.reference}`} assets={assets} css={CSS}>
      <IssuerHead firm={data.firm} assets={assets} />
      <Title>Relevé de compte</Title>
      <p>
        Dossier <span className="ref">{data.case.reference}</span> · <strong>{data.debtor.name}</strong>, pour le compte de{' '}
        <strong>{data.creditor.name}</strong>.
        <br />
        Arrêté au {data.today}.
      </p>

      <StatementTables data={data} />
    </PdfPage>
  );
}

/** The invoices, the payments received and the balance, then their legal line: in the statement as in the file of a creditor. */
export function StatementTables({ data }: { data: Pick<CaseStatementData, 'invoices' | 'payments' | 'owed' | 'today'> }): ReactElement {
  return (
    <>
      <h2>Factures</h2>
      <table className="lines">
        <thead>
          <tr>
            <th>Facture</th>
            <th>Échéance</th>
            <th className="num">Montant</th>
            <th className="num">Reste dû</th>
          </tr>
        </thead>
        <tbody>
          {data.invoices.map((invoice, index) => (
            <tr key={index}>
              <td className="ref">{invoice.number}</td>
              <td>{invoice.dueOn}</td>
              <td className="num">{invoice.principal}</td>
              <td className="num">{invoice.left}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Paiements reçus</h2>
      {data.payments.length ? (
        <table className="lines">
          <thead>
            <tr>
              <th>Reçu le</th>
              <th>Moyen</th>
              <th>État</th>
              <th className="num">Montant</th>
            </tr>
          </thead>
          <tbody>
            {data.payments.map((payment, index) => (
              <tr key={index}>
                <td>{payment.on}</td>
                <td>{payment.method}</td>
                <td>{payment.state}</td>
                <td className="num">{payment.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">Aucun paiement reçu à ce jour.</p>
      )}

      <h2>Solde</h2>
      <table className="lines">
        <tbody>
          <tr>
            <td>Principal restant dû</td>
            <td className="num">{data.owed.principal}</td>
          </tr>
          {data.owed.showInterest ? (
            <tr>
              <td>Intérêts de retard</td>
              <td className="num">{data.owed.interest}</td>
            </tr>
          ) : null}
          {data.owed.showFees ? (
            <tr>
              <td>Indemnités forfaitaires pour frais de recouvrement</td>
              <td className="num">{data.owed.fees}</td>
            </tr>
          ) : null}
          <tr className="total">
            <td colSpan={2}>
              <div className="sum">
                <span>Total restant dû au {data.today}</span>
                <span>{data.owed.total}</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <p className="small foot">
        Les intérêts courent jusqu’au paiement complet. Paiement par chèque ou par virement uniquement. Un chèque revenu impayé ne compte pas dans les paiements
        reçus.
      </p>
    </>
  );
}
