import type { ReactElement } from 'react';
import type { CharteAssets } from './Charte';
import { IssuerHead, NUMBERED_PAGES, PdfPage, Title, type FirmLine } from './parts';

/** What a receipt prints, every value already written as the firm reads it. */
export interface ReceiptData {
  firm: FirmLine;
  receipt: { number: string; date: string };
  creditor: { name: string };
  debtor: { name: string };
  case: { reference: string };
  payment: { method: string; receivedOn: string; amount: string };
  lines: { label: string; amount: string }[];
}

const CSS = `${NUMBERED_PAGES}
  .lines { margin: 4mm 0; }
`;

/**
 * Receipt of a payment, at the charte of the cabinet's models (06/12/2026), its texts unchanged: the logo and the firm, the
 * title, the payment and how it was allocated, the amount paid as the total of an invoice, then the legal line.
 */
export function Receipt({ data, assets }: { data: ReceiptData; assets: CharteAssets }): ReactElement {
  return (
    <PdfPage title={`Quittance ${data.receipt.number}`} assets={assets} css={CSS}>
      <IssuerHead firm={data.firm} assets={assets} />
      <Title>Quittance n° {data.receipt.number}</Title>
      <p>
        Émise le {data.receipt.date} pour le compte de <strong>{data.creditor.name}</strong>.
      </p>
      <p>
        Nous accusons réception du paiement de <strong>{data.debtor.name}</strong> au titre du dossier <span className="ref">{data.case.reference}</span> :
      </p>
      <table className="lines">
        <tbody>
          <tr>
            <th>Moyen de paiement</th>
            <td className="num">{data.payment.method}</td>
          </tr>
          <tr>
            <th>Reçu le</th>
            <td className="num">{data.payment.receivedOn}</td>
          </tr>
          {data.lines.map((line, index) => (
            <tr key={index}>
              <td>{line.label}</td>
              <td className="num">{line.amount}</td>
            </tr>
          ))}
          <tr className="total">
            <td colSpan={2}>
              <div className="sum">
                <span>Montant payé</span>
                <span>{data.payment.amount}</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <p className="small foot">
        Cette quittance vaut reçu du montant indiqué. Elle ne vaut pas solde de tout compte tant qu’un montant reste dû. Paiement par chèque ou par virement
        uniquement.
      </p>
    </PdfPage>
  );
}
