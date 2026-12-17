import type { ReactElement, ReactNode } from 'react';
import type { CharteAssets } from './Charte';
import { IssuerHead, NUMBERED_PAGES, PdfPage, Title, type FirmLine } from './parts';

/** What a payment plan prints, every value already written as the firm reads it. */
export interface PaymentPlanData {
  firm: FirmLine;
  creditor: { name: string };
  debtor: { name: string };
  case: { reference: string };
  plan: { total: string; count: number; transfer: boolean };
  installments: { number: string; dueOn: string; amount: string }[];
  payment: { holder: string; iban: string; bic: string; chequePayee: string; chequeAddress: string };
}

/** The facts of a signature (question 449), as its certificate prints them. */
export interface PlanSignatureFacts {
  signer: string;
  signedAt: string;
  signedAtUtc: string;
  channelLabel: string;
  destination: string;
  ip: string;
  userAgent: string;
  consentText: string;
  consentVersion: string;
  documentSha256: string;
  certificate: string;
  seal: string;
}

export interface SignedPlanData extends PaymentPlanData {
  signature: PlanSignatureFacts;
}

const CSS = `${NUMBERED_PAGES}
  .lines { margin: 4mm 0; }
`;
const SIGNED_CSS = `${NUMBERED_PAGES}
  .lines { margin: 4mm 0; }
  .certificate { break-before: page; }
  .facts td:first-child { width: 42%; color: #5D7087; }
  .hash { font-family: monospace; font-size: 7.5pt; word-break: break-all; }
`;

/** The plan as it is proposed: the firm, the title, the installments and their total, the means of payment, then `foot`. */
function PlanBody({ data, assets, foot }: { data: PaymentPlanData; assets: CharteAssets; foot: ReactNode }): ReactElement {
  return (
    <>
      <IssuerHead firm={data.firm} assets={assets} />
      <Title>Échéancier de paiement</Title>
      <p>
        Dossier <span className="ref">{data.case.reference}</span>, pour le compte de <strong>{data.creditor.name}</strong>.
      </p>
      <p>
        Proposé à <strong>{data.debtor.name}</strong> : {data.plan.total} en {data.plan.count} mensualités.
      </p>
      <table className="lines">
        <thead>
          <tr>
            <th>N°</th>
            <th>Échéance</th>
            <th className="num">Montant</th>
          </tr>
        </thead>
        <tbody>
          {data.installments.map((row, index) => (
            <tr key={index}>
              <td>{row.number}</td>
              <td>{row.dueOn}</td>
              <td className="num">{row.amount}</td>
            </tr>
          ))}
          <tr className="total">
            <td colSpan={3}>
              <div className="sum">
                <span>Total</span>
                <span>{data.plan.total}</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <h2>Moyen de paiement</h2>
      <div className="box">
        {data.plan.transfer ? (
          <p>
            Par virement à l’ordre de {data.payment.holder}
            <br />
            IBAN {data.payment.iban} · BIC {data.payment.bic}
            <br />
            Indiquez la référence <span className="ref">{data.case.reference}</span> dans le libellé.
          </p>
        ) : (
          <p>
            Par chèque à l’ordre de {data.payment.chequePayee}, envoyé à {data.payment.chequeAddress}.
            <br />
            Indiquez la référence <span className="ref">{data.case.reference}</span> au dos du chèque.
          </p>
        )}
      </div>
      {foot}
    </>
  );
}

/**
 * Payment plan proposed to a debtor (question 76), at the charte of the cabinet's models (06/12/2026), its texts unchanged:
 * the logo and the firm, the title, the installments and their total, the means of payment in a box, then the legal line.
 */
export function PaymentPlan({ data, assets }: { data: PaymentPlanData; assets: CharteAssets }): ReactElement {
  return (
    <PdfPage title={`Échéancier ${data.case.reference}`} assets={assets} css={CSS}>
      <PlanBody
        data={data}
        assets={assets}
        foot={
          <p className="small foot">
            Cet échéancier prend effet lorsque vous le signez dans votre espace de paiement, avec un code reçu par SMS ou par e-mail : la date de votre
            signature et l’empreinte de ce document sont conservées. Les relances sont suspendues tant que les mensualités sont réglées. Paiement par chèque ou
            par virement uniquement.
          </p>
        }
      />
    </PdfPage>
  );
}

/**
 * Payment plan signed by its debtor (question 449): the plan as it was proposed, then, on a page of its own, its
 * « Certificat de signature »: who, when, from where, by which code, what was ticked, the fingerprint of the PDF read and
 * the seal of these facts.
 */
export function SignedPlan({ data, assets }: { data: SignedPlanData; assets: CharteAssets }): ReactElement {
  const { signature } = data;
  return (
    <PdfPage title={`Échéancier signé ${data.case.reference}`} assets={assets} css={SIGNED_CSS}>
      <PlanBody
        data={data}
        assets={assets}
        foot={
          <p className="small foot">
            Cet échéancier a été signé dans votre espace de paiement le {signature.signedAt}, avec un code reçu {signature.channelLabel} : le certificat de
            signature suit. Les relances sont suspendues tant que les mensualités sont réglées. Paiement par chèque ou par virement uniquement.
          </p>
        }
      />
      <section className="certificate">
        <Title>Certificat de signature</Title>
        <p>
          Échéancier du dossier <span className="ref">{data.case.reference}</span>, pour le compte de <strong>{data.creditor.name}</strong>, signé
          électroniquement par son débiteur dans l’espace de paiement de {data.firm.name}.
        </p>
        <table className="lines facts">
          <tbody>
            <tr>
              <td>Signataire (nom saisi)</td>
              <td>
                <strong>{signature.signer}</strong>
              </td>
            </tr>
            <tr>
              <td>Date et heure (Paris)</td>
              <td>{signature.signedAt}</td>
            </tr>
            <tr>
              <td>Date et heure (UTC)</td>
              <td>{signature.signedAtUtc}</td>
            </tr>
            <tr>
              <td>Code à usage unique</td>
              <td>
                reçu {signature.channelLabel} au {signature.destination}
              </td>
            </tr>
            <tr>
              <td>Adresse IP</td>
              <td>{signature.ip}</td>
            </tr>
            <tr>
              <td>Navigateur</td>
              <td className="small">{signature.userAgent}</td>
            </tr>
            <tr>
              <td>Engagement coché</td>
              <td>
                « {signature.consentText} » (version du {signature.consentVersion})
              </td>
            </tr>
            <tr>
              <td>Empreinte SHA-256 de l’échéancier lu</td>
              <td className="hash">{signature.documentSha256}</td>
            </tr>
            <tr>
              <td>Empreinte du certificat</td>
              <td className="hash">{signature.certificate}</td>
            </tr>
            <tr>
              <td>Sceau du cabinet</td>
              <td className="hash">{signature.seal}</td>
            </tr>
          </tbody>
        </table>
        <p className="small">
          Signature électronique simple (article 1367 du Code civil) : le signataire a été identifié par un code à usage unique envoyé à une coordonnée connue
          du dossier, puis a saisi son nom et coché l’engagement ci-dessus. L’échéancier lu est celui dont l’empreinte figure ci-dessus ; ces informations sont
          conservées et scellées par le cabinet, qui peut en vérifier l’intégrité à tout moment.
        </p>
      </section>
    </PdfPage>
  );
}
