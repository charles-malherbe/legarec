import type { ReactElement } from 'react';
import type { CharteAssets } from './Charte';
import { Band, CaseParties, FirmDocument, firmIdentity, Totals, type FirmLine } from './parts';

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

/**
 * Account statement of a case, joined to a message (question 240), laid out as the cabinet's model (29/12/2026): its
 * references, the parties, the invoices, the payments received, the balance and its total, then the legal line.
 */
export function CaseStatement({ data, assets }: { data: CaseStatementData; assets: CharteAssets }): ReactElement {
  return (
    <FirmDocument
      title={`Relevé de compte ${data.case.reference}`}
      identity={firmIdentity(data.firm)}
      kind="Relevé de compte"
      subtitle="Recouvrement amiable"
      assets={assets}
    >
      <Band
        items={[
          ['Dossier', data.case.reference],
          ['Arrêté au', data.today],
        ]}
      />
      <CaseParties creditor={data.creditor.name} debtor={data.debtor.name} />
      <StatementTables data={data} />
    </FirmDocument>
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
      <div className="together">
        <Totals
          wide
          lines={[
            ['Principal restant dû', data.owed.principal],
            ...(data.owed.showInterest ? [['Intérêts de retard', data.owed.interest] as const] : []),
            ...(data.owed.showFees ? [['Indemnités forfaitaires pour frais de recouvrement', data.owed.fees] as const] : []),
          ]}
          label={`Total restant dû au ${data.today}`}
          total={data.owed.total}
        />
        <p className="small mention">
          Les intérêts courent jusqu’au paiement complet. Paiement par chèque ou par virement uniquement. Un chèque revenu impayé ne compte pas dans les
          paiements reçus.
        </p>
      </div>
    </>
  );
}
