import type { ReactElement } from 'react';
import type { CharteAssets } from './Charte';
import { Band, CaseParties, FirmDocument, firmIdentity, Totals, type FirmLine } from './parts';

/** What a receipt prints, every value already written as the firm reads it. */
export interface ReceiptData {
  firm: FirmLine;
  receipt: { number: string; date: string };
  creditor: { name: string; siren?: string | undefined };
  debtor: { name: string; siren?: string | undefined };
  case: { reference: string };
  payment: { method: string; receivedOn: string; amount: string };
  lines: { label: string; amount: string }[];
}

/**
 * Receipt of a payment, laid out as the cabinet's model (29/12/2026): its references, on whose behalf and from whom, how the
 * payment was allocated, the amount paid, then the legal line.
 */
export function Receipt({ data, assets }: { data: ReceiptData; assets: CharteAssets }): ReactElement {
  return (
    <FirmDocument title={`Quittance ${data.receipt.number}`} identity={firmIdentity(data.firm)} kind="Quittance" subtitle="Reçu de paiement" assets={assets}>
      <Band
        items={[
          ['N° de quittance', data.receipt.number],
          ['Émise le', data.receipt.date],
          ['Dossier', data.case.reference],
          ['Reçu le', data.payment.receivedOn],
          ['Moyen de paiement', data.payment.method],
        ]}
      />
      <CaseParties
        titles={['Pour le compte de', 'Reçu de']}
        creditor={data.creditor.name}
        debtor={data.debtor.name}
        sirens={{ creditor: data.creditor.siren, debtor: data.debtor.siren }}
      />
      <p>
        Nous accusons réception du paiement de {data.debtor.name} au titre du dossier <span className="ref">{data.case.reference}</span> :
      </p>
      <table className="lines">
        <thead>
          <tr>
            <th>Affectation du paiement</th>
            <th className="num">Montant</th>
          </tr>
        </thead>
        <tbody>
          {data.lines.map((line, index) => (
            <tr key={index}>
              <td>{line.label}</td>
              <td className="num">{line.amount}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="together">
        <Totals label="Montant payé" total={data.payment.amount} />
        <p className="small mention">
          Cette quittance vaut reçu du montant indiqué. Elle ne vaut pas solde de tout compte tant qu’un montant reste dû. Paiement par chèque ou par virement
          uniquement.
        </p>
      </div>
    </FirmDocument>
  );
}
