import type { ReactElement } from 'react';
import { StatementTables, type CaseStatementData } from './CaseStatement';
import type { CharteAssets } from './Charte';
import { IssuerHead, NUMBERED_PAGES, PdfPage, Title } from './parts';

/** What the file of a case handed to its creditor prints, every value already written as the firm reads it. */
export interface CreditorFileData extends CaseStatementData {
  /** The payment plan as the creditor reads it in its space; null without any. */
  plan: { state: string; total: string; method: string; installments: { number: string; dueOn: string; amount: string; state: string }[] } | null;
  /** « Actions menées »: the lines of the history the creditor already sees, the oldest first. */
  steps: { on: string; title: string }[];
  /** The internal comments chosen one by one (question 485), without their author; empty by default. */
  comments: { on: string; about: string; text: string }[];
}

const CSS = `${NUMBERED_PAGES}
  .lines { margin: 0 0 2mm; }
  .comment { margin: 0 0 3mm; }
  .comment p { margin: 0.6mm 0 0; white-space: pre-line; overflow-wrap: anywhere; }
`;

/**
 * « Dossier remis au créancier » (question 485, 18/12/2026): the account of the case, its plan, what was done, and the
 * comments of the firm when some were chosen; without any, nothing says that there are.
 */
export function CreditorFile({ data, assets }: { data: CreditorFileData; assets: CharteAssets }): ReactElement {
  return (
    <PdfPage title={`Dossier ${data.case.reference}`} assets={assets} css={CSS}>
      <IssuerHead firm={data.firm} assets={assets} />
      <Title>Dossier {data.case.reference}</Title>
      <p>
        Débiteur : <strong>{data.debtor.name}</strong>.
        <br />
        Établi le {data.today} pour <strong>{data.creditor.name}</strong>.
      </p>
      <StatementTables data={data} />
      {data.plan ? (
        <>
          <h2>Échéancier</h2>
          <p>
            {data.plan.state} · {data.plan.total} en {data.plan.installments.length} mensualités, par {data.plan.method}.
          </p>
          <table className="lines">
            <thead>
              <tr>
                <th>N°</th>
                <th>Échéance</th>
                <th>État</th>
                <th className="num">Montant</th>
              </tr>
            </thead>
            <tbody>
              {data.plan.installments.map((item) => (
                <tr key={item.number}>
                  <td>{item.number}</td>
                  <td>{item.dueOn}</td>
                  <td>{item.state}</td>
                  <td className="num">{item.amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
      {data.steps.length > 0 ? (
        <>
          <h2>Actions menées</h2>
          <table className="lines">
            <thead>
              <tr>
                <th>Date</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {data.steps.map((step, index) => (
                <tr key={index}>
                  <td>{step.on}</td>
                  <td>{step.title}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
      {data.comments.length > 0 ? (
        <>
          <h2>Commentaires du cabinet</h2>
          {data.comments.map((comment, index) => (
            <div className="comment" key={index}>
              <strong>{comment.about}</strong> · {comment.on}
              <p>{comment.text}</p>
            </div>
          ))}
        </>
      ) : null}
    </PdfPage>
  );
}
