import type { ReactElement, ReactNode } from 'react';
import type { CharteAssets } from './Charte';
import { Band, DocHead, CaseParties, FirmDocument, firmIdentity, Totals, type FirmLine } from './parts';

/** What a payment plan prints, every value already written as the firm reads it. */
export interface PaymentPlanData {
  firm: FirmLine;
  creditor: { name: string; siren?: string | undefined };
  debtor: { name: string; siren?: string | undefined };
  case: { reference: string };
  /** The day the plan was written. */
  date: string;
  plan: { total: string; count: number; transfer: boolean };
  installments: { number: string; dueOn: string; amount: string }[];
  /** Both means of payment (model of 29/12/2026), the one of the plan first; the other left out while a value is missing. */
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

const SIGNED_CSS = `
  @page certificate { margin-top: 9mm; }
  .certificate { page: certificate; break-before: page; }
  .sheet td:first-child { width: 58mm; }
  .hash { font-size: 7.6pt; overflow-wrap: anywhere; }
`;

/** The two means of payment: the one of the plan first. */
function Means({ data }: { data: PaymentPlanData }): ReactElement {
  const { payment, plan } = data;
  const reference = <span className="ref">{data.case.reference}</span>;
  const transfer = payment.holder && payment.iban && payment.bic && (
    <p key="transfer">
      <strong>Par virement</strong> à l’ordre de {payment.holder} : IBAN <span className="ref">{payment.iban}</span> · BIC {payment.bic}. Indiquez la référence{' '}
      {reference} dans le libellé.
    </p>
  );
  const cheque = payment.chequePayee && payment.chequeAddress && (
    <p key="cheque">
      <strong>Par chèque</strong> à l’ordre de {payment.chequePayee}, envoyé à {payment.chequeAddress}. Indiquez la référence {reference} au dos du chèque.
    </p>
  );
  return <div className="box">{plan.transfer ? [transfer, cheque] : [cheque, transfer]}</div>;
}

/** The plan as it is proposed: its references, the parties, the installments and their total, the means of payment, then `mention`. */
function PlanBody({ data, mention }: { data: PaymentPlanData; mention: ReactNode }): ReactElement {
  return (
    <>
      <Band
        items={[
          ['Dossier', data.case.reference],
          ['Date', data.date],
          ['Total', data.plan.total],
        ]}
      />
      <CaseParties creditor={data.creditor.name} debtor={data.debtor.name} sirens={{ creditor: data.creditor.siren, debtor: data.debtor.siren }} />
      <p>
        Proposé à <strong>{data.debtor.name}</strong> : {data.plan.total} en {data.plan.count} mensualité{data.plan.count > 1 ? 's' : ''}.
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
        </tbody>
      </table>
      <Totals label="Total" total={data.plan.total} />
      <h2>Moyen de paiement</h2>
      <div className="together">
        <Means data={data} />
        <p className="small mention">{mention}</p>
      </div>
    </>
  );
}

/**
 * Payment plan proposed to a debtor (question 76), laid out as the cabinet's model (29/12/2026): its
 * references, the parties, the installments and their total, the means of payment in a box, then the legal line.
 */
export function PaymentPlan({ data, assets }: { data: PaymentPlanData; assets: CharteAssets }): ReactElement {
  return (
    <FirmDocument
      title={`Échéancier ${data.case.reference}`}
      identity={firmIdentity(data.firm, 'email')}
      kind="Échéancier de paiement"
      subtitle="Recouvrement amiable"
      assets={assets}
      letterLike
    >
      <PlanBody
        data={data}
        mention="Cet échéancier prend effet lorsque vous le signez dans votre espace de paiement, avec un code reçu par SMS ou par e-mail : la date de votre signature et l’empreinte de ce document sont conservées. Les relances sont suspendues tant que les mensualités sont réglées. Paiement par chèque ou par virement uniquement."
      />
    </FirmDocument>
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
    <FirmDocument
      title={`Échéancier signé ${data.case.reference}`}
      identity={firmIdentity(data.firm, 'email')}
      kind="Échéancier de paiement"
      subtitle="Signé par le débiteur"
      assets={assets}
      css={SIGNED_CSS}
      letterLike
    >
      <PlanBody
        data={data}
        mention={
          <>
            Cet échéancier a été signé dans votre espace de paiement le {signature.signedAt}, avec un code reçu {signature.channelLabel} : le certificat de
            signature suit. Les relances sont suspendues tant que les mensualités sont réglées. Paiement par chèque ou par virement uniquement.
          </>
        }
      />
      <section className="certificate">
        <DocHead assets={assets} kind="Certificat de signature" subtitle="Échéancier signé en ligne" />
        <Band
          items={[
            ['Dossier', data.case.reference],
            ['Signé le', signature.signedAt],
            ['Signataire', signature.signer],
          ]}
        />
        <CaseParties creditor={data.creditor.name} debtor={data.debtor.name} sirens={{ creditor: data.creditor.siren, debtor: data.debtor.siren }} />
        <p>
          Échéancier du dossier <span className="ref">{data.case.reference}</span>, pour le compte de <strong>{data.creditor.name}</strong>, signé
          électroniquement par son débiteur dans l’espace de paiement de {data.firm.name}.
        </p>
        <table className="lines sheet">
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
    </FirmDocument>
  );
}
