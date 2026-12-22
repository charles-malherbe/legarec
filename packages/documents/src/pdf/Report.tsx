import { Fragment, type ReactElement } from 'react';
import type { CharteAssets } from './Charte';
import { DocHead, NUMBERED_PAGES, PdfPage } from './parts';

/** What a report of Rapports prints (question 272): the figures of the screen for one period, as the charte writes them. */
export interface ReportData {
  kicker: string;
  /** The return address under the logo (« LEGAREC · 42 rue … »), from Paramètres › Cabinet; none, the logo alone. */
  sender?: string;
  /** Under it, the legal form and the RCS of the firm once typed. */
  identity?: string;
  title: string;
  span: string;
  scope: string;
  madeOn: string;
  /** `change`: against the previous period at the same day; `width`: the bar of a share. */
  kpis: { label: string; value: string; delta: string; tone: string; change: string | null; width: number | null }[];
  comment: { paragraphs: string[]; note: string } | null;
  bars: { label: string; entrusted: string; recovered: string; rate: string; entrustedWidth: number; recoveredWidth: number }[];
  barsTotal: { entrusted: string; recovered: string; rate: string } | null;
  outcomes: { label: string; value: string; width: number }[];
  promisesKept: string | null;
  teamTitle: string;
  team: { name: string; cases: string; calls: string; promises: string; reminders: string; recovered: string; kept: string; rate: string }[];
  teamTotal: { cases: string; calls: string; promises: string; reminders: string; recovered: string } | null;
  /** The parts of the report's template, in its order (17/12/2026); the standard report prints the first five. */
  parts: ReportPart[];
  /** Question 471: the aged balance of the dashboard, the plans that run, each key figure against the previous period. */
  aging: { label: string; amount: string; share: string; width: number }[];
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

const CSS = `${NUMBERED_PAGES}
  .meta td:first-child, .meta td:last-child { white-space: nowrap; }
  body { counter-reset: part; }
  h2::before { counter-increment: part; content: counter(part) '. '; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(40mm, 1fr)); gap: 3mm; margin: 0 0 2mm; break-inside: avoid; }
  .kpi { padding: 1.8mm 2mm; background: var(--panel); border: 0.26mm solid var(--line); border-radius: 2.5mm; text-align: center; }
  .kpi b { display: block; font-size: 13pt; line-height: 1.2; color: var(--navy); white-space: nowrap; }
  .kpi .label { margin: 0.8mm 0 0; }
  .kpi .delta { display: block; font-size: 7.5pt; line-height: 1.35; color: var(--slate); }
  .box .small { margin-top: 1.6mm; }
  /* A part stays whole with its title, as the tables before the charte. */
  .part { break-inside: avoid; }
  /* Never alone on a page: the last part goes with it. */
  .foot { margin-top: 3mm; padding-top: 1.6mm; font-size: 7pt; line-height: 1.35; break-before: avoid; break-inside: avoid; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.6mm 6mm; }
  .foot span { white-space: nowrap; }
  /* The amounts drawn as bars (11/12/2026): entrusted in slate, recovered in navy, against the largest of the period. */
  .kpi .change { display: block; margin-top: 0.6mm; font-size: 7.5pt; line-height: 1.35; font-weight: 700; color: var(--navy); }
  .kpi .bar { margin: 1.2mm auto 0; width: 80%; }
  /* The rows of amounts and of the team are close, so that a year holds on one page with its team (22/12/2026). */
  .part .lines td { padding-top: 0.55mm; padding-bottom: 0.55mm; line-height: 1.35; }
  .part .lines th { padding-top: 1.3mm; padding-bottom: 1.3mm; }
  .part h2 { margin: 3mm 0 1.5mm; }
  .part h2::after { margin-top: 1mm; }
  .legend { display: flex; flex-wrap: wrap; gap: 0.8mm 6mm; margin: 0; padding: 0; list-style: none; font-size: 8pt; }
  .legend i, .graph i.dot { display: inline-block; width: 2.2mm; height: 2.2mm; margin-right: 1.4mm; border-radius: 0.6mm; background: var(--navy); }
  .legend i.s1, .graph i.dot.entrusted { background: var(--slate); }
  .legend i.s2 { background: #B9C5D6; }
  .legend i.s3 { background: var(--gold); }
  .legend i.s4 { background: var(--ink); }
  .graph i.dot + span { margin-right: 3mm; }
  /* The outcomes as one bar cut in shares, its legend under it. */
  .shares { display: flex; gap: 0.5mm; height: 4mm; margin: 1mm 0 2mm; border-radius: 1mm; overflow: hidden; }
  .shares i { display: block; height: 100%; background: var(--navy); }
  .shares i.s1 { background: var(--slate); }
  .shares i.s2 { background: #B9C5D6; }
  .shares i.s3 { background: var(--gold); }
  .shares i.s4 { background: var(--ink); }
  .bar { display: block; height: 1.4mm; margin-top: 0.6mm; border-radius: 0.8mm; background: var(--line); }
  .bar i { display: block; height: 100%; border-radius: 0.8mm; background: var(--navy); }
  .bar.entrusted i { background: var(--slate); }
  .graph { width: 34%; }
  tr.total td { font-weight: 700; border-top: 0.35mm solid var(--navy); }
  .empty { margin: 0; color: var(--slate); }
`;

/**
 * Report of Rapports (question 272), laid out as the cabinet's model of report (06/12/2026): the logo and the kind of the
 * report, the band of its period, its scope and its day, the key figures (the value first), then its parts, numbered by the
 * page (« 1. Commentaire de la période »). Titles in Poppins Bold, as every PDF. Pages after the first are numbered.
 */
export function Report({ data, assets }: { data: ReportData; assets: CharteAssets }): ReactElement {
  const shown = parts(data);
  return (
    <PdfPage title={data.title} assets={assets} css={CSS}>
      <DocHead
        assets={assets}
        kind={data.kicker}
        subtitle={data.title}
        {...(data.sender ? { sender: data.sender } : {})}
        {...(data.identity ? { identity: data.identity } : {})}
      />
      <table className="meta">
        <tbody>
          <tr>
            <td>
              <span className="label">Période</span>
              <span className="value">{data.span}</span>
            </td>
            <td>
              <span className="label">Périmètre</span>
              <span className="value">{data.scope}</span>
            </td>
            <td>
              <span className="label">Édité le</span>
              <span className="value">{data.madeOn}</span>
            </td>
          </tr>
        </tbody>
      </table>
      {data.parts.map((part) => (
        <Fragment key={part}>{shown[part]}</Fragment>
      ))}
      <div className="small foot">
        <span>LEGAREC · Cabinet de recouvrement · Document interne au cabinet</span>
        {data.kpis.some((kpi) => kpi.change) ? <span>Évolutions : face à la période précédente, arrêtée à la même date.</span> : null}
        <span>Appels : fiches d’appel enregistrées. Dossiers et taux : à ce jour. Promesses tenues : 30 derniers jours.</span>
      </div>
    </PdfPage>
  );
}

/** Each part of the report, as its template orders them. */
function parts(data: ReportData): Record<ReportPart, ReactElement | null> {
  return {
    KEY_FIGURES: (
      <>
        <div className="kpis">
          {data.kpis.map((kpi, index) => (
            <div className="kpi" key={index}>
              <b>{kpi.value}</b>
              <span className="label">{kpi.label}</span>
              <span className={`delta ${kpi.tone}`}>{kpi.delta}</span>
              {kpi.change ? <span className="change">{kpi.change}</span> : null}
              {kpi.width === null ? null : (
                <span className="bar">
                  <i style={{ width: `${kpi.width}%` }}></i>
                </span>
              )}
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
                  <th className="graph">
                    <i className="dot entrusted"></i>
                    <span>Confié</span>
                    <i className="dot"></i>
                    <span>Recouvré</span>
                  </th>
                  <th className="num">Confié</th>
                  <th className="num">Recouvré</th>
                  <th className="num">Taux</th>
                </tr>
              </thead>
              <tbody>
                {data.bars.map((bar, index) => (
                  <tr key={index}>
                    <td>{bar.label}</td>
                    <td className="graph">
                      <span className="bar entrusted">
                        <i style={{ width: `${bar.entrustedWidth}%` }}></i>
                      </span>
                      <span className="bar">
                        <i style={{ width: `${bar.recoveredWidth}%` }}></i>
                      </span>
                    </td>
                    <td className="num">{bar.entrusted}</td>
                    <td className="num">{bar.recovered}</td>
                    <td className="num">{bar.rate}</td>
                  </tr>
                ))}
                {data.barsTotal ? (
                  <tr className="total">
                    <td>Total</td>
                    <td></td>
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
            <>
              <div className="shares">
                {data.outcomes.map((outcome, index) =>
                  outcome.width > 0 ? <i key={index} className={`s${index}`} style={{ flexGrow: outcome.width }}></i> : null,
                )}
              </div>
              <ul className="legend">
                {data.outcomes.map((outcome, index) => (
                  <li key={index}>
                    <i className={`s${index}`}></i>
                    {outcome.label} <b>{outcome.value}</b>
                  </li>
                ))}
              </ul>
            </>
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
          <table className="lines">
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
                <tr className="total">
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
                    <th className="graph">Part du reste dû</th>
                    <th className="num">Reste dû</th>
                    <th className="num">Part</th>
                  </tr>
                </thead>
                <tbody>
                  {data.aging.map((item, index) => (
                    <tr key={index}>
                      <td>{item.label}</td>
                      <td className="graph">
                        <span className="bar">
                          <i style={{ width: `${item.width}%` }}></i>
                        </span>
                      </td>
                      <td className="num">{item.amount}</td>
                      <td className="num">{item.share}</td>
                    </tr>
                  ))}
                  <tr className="total">
                    <td>Total</td>
                    <td></td>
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
              <table className="lines">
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
                      <td className="num">{row.current}</td>
                      <td className="num">{row.previous}</td>
                      <td className="num">{row.difference}</td>
                      <td className="num">{row.change}</td>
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
