import { Fragment, type ReactElement } from 'react';
import type { CharteAssets } from './Charte';
import { Band, FirmDocument } from './parts';

/** What a report of Rapports prints (question 272): the figures of the screen for one period, as the charte writes them. */
export interface ReportData {
  /** The firm at the foot of each page (« LEGAREC · 42 rue … »), from Paramètres › Cabinet. */
  identity?: string;
  title: string;
  span: string;
  scope: string;
  madeOn: string;
  /** `change`: against the previous period at the same day. */
  kpis: { label: string; value: string; delta: string; change: string | null }[];
  comment: { paragraphs: string[]; note: string } | null;
  bars: { label: string; entrusted: string; recovered: string; rate: string }[];
  barsTotal: { entrusted: string; recovered: string; rate: string } | null;
  outcomes: { label: string; value: string }[];
  promisesKept: string | null;
  teamTitle: string;
  team: { name: string; cases: string; calls: string; promises: string; reminders: string; recovered: string; kept: string; rate: string }[];
  teamTotal: { cases: string; calls: string; promises: string; reminders: string; recovered: string } | null;
  /** The parts of the report's template, in its order (17/12/2026); the standard report prints the first five. */
  parts: ReportPart[];
  /** Question 471: the aged balance of the dashboard, the plans that run, each key figure against the previous period. */
  aging: { label: string; amount: string; share: string }[];
  agingAny: boolean;
  agingTotal: string;
  periodText: string;
  plans: { debtor: string; reference: string; total: string; installments: string; next: string; late: string }[];
  plansMore: number;
  comparison: { label: string; current: string; previous: string; difference: string; change: string }[];
  comparisonSpan: string;
}

/** A part of a report, as the sections of a report template name it. */
export type ReportPart = 'KEY_FIGURES' | 'COMMENT' | 'AMOUNTS' | 'OUTCOMES' | 'TEAM' | 'AGED_BALANCE' | 'PAYMENT_PLANS' | 'COMPARISON';

const CSS = `
  body { counter-reset: part; }
  h2::before { counter-increment: part; content: counter(part) '. '; }
  /* A part stays whole with its title. */
  .part { break-inside: avoid; }
  .part .lines + .small { margin: 2mm 0 0; }
  .box .small { margin-top: 1.6mm; }
  .narrow { width: 96mm; }
  .empty { margin: 0; }
  .mention { break-before: avoid; break-inside: avoid; }
`;

/** Poppins has no minus sign (U+2212): an en dash, as the model of the cabinet. */
const dashed = (text: string) => text.replaceAll('−', '–');

/**
 * Report of Rapports (question 272), laid out as the cabinet's model (29/12/2026): the band of its name, its period, its scope
 * and its day, the key figures (the value first), then its parts, numbered in the order they are printed. The bars of the
 * screen are told by their figures.
 */
export function Report({ data, assets }: { data: ReportData; assets: CharteAssets }): ReactElement {
  const shown = parts(data);
  return (
    <FirmDocument title={data.title} identity={data.identity ?? ''} kind="Rapport d’activité" subtitle="Document interne au cabinet" assets={assets} css={CSS}>
      <Band
        items={[
          ['Rapport', data.title],
          ['Période', data.span],
          ['Périmètre', data.scope],
          ['Édité le', data.madeOn],
        ]}
      />
      {data.parts.map((part) => (
        <Fragment key={part}>{shown[part]}</Fragment>
      ))}
      <p className="small mention">
        {data.kpis.some((kpi) => kpi.change) ? 'Évolutions : face à la période précédente, arrêtée à la même date. ' : ''}
        Appels : fiches d’appel enregistrées. Dossiers et taux : à ce jour. Promesses tenues : 30 derniers jours.
      </p>
    </FirmDocument>
  );
}

/** Each part of the report, as its template orders them. */
function parts(data: ReportData): Record<ReportPart, ReactElement | null> {
  return {
    KEY_FIGURES: (
      <>
        <div className="key-figures">
          {data.kpis.map((kpi, index) => (
            <div className="figure" key={index}>
              <b>{kpi.value}</b>
              <span>{kpi.label}</span>
              <span>{dashed(kpi.delta)}</span>
              {kpi.change ? <span className="change">{dashed(kpi.change)}</span> : null}
            </div>
          ))}
        </div>
      </>
    ),
    COMMENT: (
      <>
        {data.comment ? (
          <section className="part">
            <h2>Commentaire de la période</h2>
            <div className="box">
              {data.comment.paragraphs.map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
              <p className="small">{data.comment.note}</p>
            </div>
          </section>
        ) : null}
      </>
    ),
    AMOUNTS: (
      <>
        <section className="part">
          <h2>Créances confiées et montants recouvrés</h2>
          {data.bars.length ? (
            <table className="lines">
              <thead>
                <tr>
                  <th>Période</th>
                  <th className="num">Confié</th>
                  <th className="num">Recouvré</th>
                  <th className="num">Taux</th>
                </tr>
              </thead>
              <tbody>
                {data.bars.map((bar, index) => (
                  <tr key={index}>
                    <td>{bar.label}</td>
                    <td className="num">{bar.entrusted}</td>
                    <td className="num">{bar.recovered}</td>
                    <td className="num">{bar.rate}</td>
                  </tr>
                ))}
                {data.barsTotal ? (
                  <tr className="sum">
                    <td>Total</td>
                    <td className="num">{data.barsTotal.entrusted}</td>
                    <td className="num">{data.barsTotal.recovered}</td>
                    <td className="num">{data.barsTotal.rate}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          ) : (
            <p className="empty">Aucune créance confiée ni aucun paiement sur la période.</p>
          )}
        </section>
      </>
    ),
    OUTCOMES: (
      <>
        <section className="part">
          <h2>Issue des dossiers clos</h2>
          {data.outcomes.length ? (
            <table className="lines narrow">
              <thead>
                <tr>
                  <th>Issue</th>
                  <th className="num">Part</th>
                </tr>
              </thead>
              <tbody>
                {data.outcomes.map((outcome, index) => (
                  <tr key={index}>
                    <td>{outcome.label}</td>
                    <td className="num">{outcome.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="empty">Aucun dossier clos sur ce périmètre.</p>
          )}
          {data.promisesKept ? (
            <p className="small">
              Promesses de paiement tenues (30 derniers jours) : <b>{data.promisesKept}</b>
            </p>
          ) : null}
        </section>
      </>
    ),
    TEAM: (
      <>
        <section className="part">
          <h2>{data.teamTitle}</h2>
          <table className="lines dense">
            <thead>
              <tr>
                <th>Gestionnaire</th>
                <th className="num">Dossiers</th>
                <th className="num">Appels</th>
                <th className="num">Promesses</th>
                <th className="num">Tenues</th>
                <th className="num">Relances</th>
                <th className="num">Recouvré</th>
                <th className="num">Taux</th>
              </tr>
            </thead>
            <tbody>
              {data.team.map((member, index) => (
                <tr key={index}>
                  <td>{member.name}</td>
                  <td className="num">{member.cases}</td>
                  <td className="num">{member.calls}</td>
                  <td className="num">{member.promises}</td>
                  <td className="num">{member.kept}</td>
                  <td className="num">{member.reminders}</td>
                  <td className="num">{member.recovered}</td>
                  <td className="num">{member.rate}</td>
                </tr>
              ))}
              {data.teamTotal ? (
                <tr className="sum">
                  <td>Équipe</td>
                  <td className="num">{data.teamTotal.cases}</td>
                  <td className="num">{data.teamTotal.calls}</td>
                  <td className="num">{data.teamTotal.promises}</td>
                  <td className="num">{data.promisesKept ?? '—'}</td>
                  <td className="num">{data.teamTotal.reminders}</td>
                  <td className="num">{data.teamTotal.recovered}</td>
                  <td></td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </section>
      </>
    ),
    AGED_BALANCE: (
      <>
        <section className="part">
          <h2>Balance âgée</h2>
          {data.agingAny ? (
            <>
              <table className="lines">
                <thead>
                  <tr>
                    <th>Ancienneté</th>
                    <th className="num">Reste dû</th>
                    <th className="num">Part</th>
                  </tr>
                </thead>
                <tbody>
                  {data.aging.map((item, index) => (
                    <tr key={index}>
                      <td>{item.label}</td>
                      <td className="num">{item.amount}</td>
                      <td className="num">{item.share}</td>
                    </tr>
                  ))}
                  <tr className="sum">
                    <td>Total</td>
                    <td className="num">{data.agingTotal}</td>
                    <td></td>
                  </tr>
                </tbody>
              </table>
              <p className="small">Reste dû des dossiers en cours à ce jour, selon l’échéance de la plus ancienne facture impayée, comme le tableau de bord.</p>
            </>
          ) : (
            <p className="empty">Aucun reste dû sur un dossier en cours.</p>
          )}
        </section>
      </>
    ),
    PAYMENT_PLANS: (
      <>
        <section className="part">
          <h2>Dossiers en échéancier</h2>
          {data.plans.length ? (
            <>
              <table className="lines dense">
                <thead>
                  <tr>
                    <th>Débiteur</th>
                    <th>Dossier</th>
                    <th className="num">Montant</th>
                    <th className="num">Échéances payées</th>
                    <th className="num">Prochaine échéance</th>
                    <th>Suivi</th>
                  </tr>
                </thead>
                <tbody>
                  {data.plans.map((plan, index) => (
                    <tr key={index}>
                      <td>{plan.debtor}</td>
                      <td>{plan.reference}</td>
                      <td className="num">{plan.total}</td>
                      <td className="num">{plan.installments}</td>
                      <td className="num">{plan.next}</td>
                      <td>{plan.late}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.plansMore ? <p className="small">Et {data.plansMore} autres échéanciers, dans l’export Excel.</p> : null}
            </>
          ) : (
            <p className="empty">Aucun échéancier en cours.</p>
          )}
        </section>
      </>
    ),
    COMPARISON: (
      <>
        <section className="part">
          <h2>Comparaison avec la période précédente</h2>
          {data.comparison.length ? (
            <>
              <table className="lines">
                <thead>
                  <tr>
                    <th>Indicateur</th>
                    <th className="num">{data.periodText}</th>
                    <th className="num">Période précédente</th>
                    <th className="num">Écart</th>
                    <th className="num">Évolution</th>
                  </tr>
                </thead>
                <tbody>
                  {data.comparison.map((row, index) => (
                    <tr key={index}>
                      <td>{row.label}</td>
                      <td className="num">{dashed(row.current)}</td>
                      <td className="num">{dashed(row.previous)}</td>
                      <td className="num">{dashed(row.difference)}</td>
                      <td className="num">{dashed(row.change)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="small">{data.comparisonSpan}.</p>
            </>
          ) : (
            <p className="empty">Aucun chiffre à comparer.</p>
          )}
        </section>
      </>
    ),
  };
}
