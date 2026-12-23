import {
  companyName,
  formatCents,
  formatExact,
  formatDate,
  formatTime,
  insolvencyHeadline,
  PORTAL_PLAN_STATE_LABELS,
  PORTAL_STATUS_LABELS,
  portalCases,
  portalStatus,
  todayInParis,
  type PortalCase,
  type PortalStatus,
} from '@legarec/contracts';
import { saveFile } from '@legarec/platform';
import { Alerte, Badge, Bouton, EtatListe, Identifiant, Tableau, usePages, type Tone } from '@legarec/ui';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import css from '../app/Portal.module.css';
import { useApi, useDownload, usePartner } from '../app/data';

const TONES: Record<PortalStatus, Tone> = {
  NEW: 'neutral',
  REMINDING: 'info',
  PLAN: 'warning',
  ON_HOLD: 'violet',
  LITIGATION: 'danger',
  SETTLED: 'success',
  LOST: 'neutral',
};
const cell = (text: string) => `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
const toCsv = (items: PortalCase[]) =>
  [
    ['Débiteur', 'Référence', 'Confié', 'Recouvré', 'Statut'],
    ...items.map((item) => [item.debtor, item.reference, formatCents(item.entrusted), formatCents(item.recovered), PORTAL_STATUS_LABELS[item.status]]),
  ]
    .map((row) => row.map(cell).join(';'))
    .join('\r\n');

const PLAN_TONES: Record<NonNullable<PortalCase['plan']>['state'], Tone> = {
  WAITING_CREDITOR: 'warning',
  WAITING_DEBTOR: 'info',
  ON_TRACK: 'success',
  DEFAULT: 'danger',
  DONE: 'neutral',
};
const INSTALLMENT_STATES = { PAID: 'Payée', MISSED: 'Impayée', UPCOMING: 'À venir' } as const;

/** The payment plan of the case (17/12/2026): its state and each installment, read only; the firm acts on it. */
export function CasePlan({ plan }: { plan: NonNullable<PortalCase['plan']> }) {
  const paid = plan.installments.filter((item) => item.state === 'PAID').length;
  return (
    <section aria-labelledby="echeancier-titre">
      <h2 id="echeancier-titre">Échéancier</h2>
      <p className={css.hint}>
        <Badge label={PORTAL_PLAN_STATE_LABELS[plan.state]} tone={PLAN_TONES[plan.state]} /> {formatCents(plan.total)} en {plan.installments.length} mensualités
        · {plan.method === 'CHEQUE' ? 'chèque' : 'virement'} · {paid} payée{paid > 1 ? 's' : ''}
      </p>
      <Tableau
        caption="Échéances du plan"
        hideCaption
        tight
        rows={plan.installments}
        rowId={(row) => String(row.number)}
        columns={[
          { key: 'number', label: 'N°', value: (row) => ({ text: `${row.number}/${plan.installments.length}` }) },
          { key: 'date', label: 'Échéance', value: (row) => ({ text: formatDate(row.date) }) },
          { key: 'amount', label: 'Montant', align: 'right', value: (row) => ({ text: formatExact(row.amount) }) },
          { key: 'state', label: 'État', value: (row) => ({ text: INSTALLMENT_STATES[row.state] }) },
        ]}
      />
    </section>
  );
}

/**
 * The payment plan its debtor signed online (question 450): when, to the minute in Paris, and by whom, with the signed PDF
 * once the firm wrote it and shared it.
 */
export function SignedPlan({ signedPlan }: { signedPlan: NonNullable<PortalCase['signedPlan']> }) {
  const save = useDownload();
  return (
    <section aria-labelledby="echeancier-signe-titre">
      <h2 id="echeancier-signe-titre">Échéancier signé</h2>
      <p className={css.hint}>
        Signé en ligne le {formatDate(signedPlan.signedAt)} à {formatTime(signedPlan.signedAt)} par {signedPlan.signer}.
      </p>
      {signedPlan.document ? (
        <Bouton variant="link" size="sm" label="Télécharger l’échéancier signé" onPress={() => void save(`/portal/documents/${signedPlan.document}/file`)} />
      ) : (
        <p className={css.hint}>L’échéancier signé sera bientôt disponible dans Relevés et rapports.</p>
      )}
    </section>
  );
}

/**
 * The collective procedure of the debtor (question 346), in cautious words: what the BODACC published, the two months to
 * declare a claim born before the judgment, and that the firm suspends its reminders and comes back to the creditor.
 */
export function InsolvencyNotice({ insolvency, today = todayInParis() }: { insolvency: NonNullable<PortalCase['insolvency']>; today?: string }) {
  const said = `${insolvencyHeadline(insolvency)} (BODACC du ${formatDate(insolvency.publishedOn)}).`;
  const deadline = insolvency.claimDeadline;
  const declare = !deadline
    ? ''
    : deadline < today
      ? ` Le délai de deux mois pour déclarer une créance née avant le jugement a expiré le ${formatDate(deadline)}.`
      : ` Une créance née avant le jugement se déclare en principe au mandataire judiciaire dans les deux mois de la publication, soit avant le ${formatDate(deadline)}.`;
  return (
    <Alerte
      tone="danger"
      title="Le débiteur fait l’objet d’une procédure collective"
      text={`${said}${declare} Le cabinet suspend ses relances et revient vers vous pour la suite ; pour toute décision, rapprochez-vous de votre conseil.`}
    />
  );
}

export function CasesPage() {
  const user = usePartner();
  const { data, error, refetch } = useApi(portalCases, '/portal/cases');
  const [params, setParams] = useSearchParams();
  const parsed = portalStatus.safeParse(params.get('statut'));
  const filter = parsed.success ? parsed.data : null;
  const [selected, setSelected] = useState<string | null>(null);
  const items = data?.items.filter((item) => !filter || item.status === filter) ?? [];
  const pages = usePages(items, 'dossiers', 'Pagination des dossiers');
  const current = pages.shown.find((item) => item.id === selected) ?? pages.shown[0];
  const pick = (next: Record<string, string>) => {
    pages.restart();
    setParams(next);
  };
  const all = Object.values(data?.counts ?? {}).reduce((sum, count) => sum + count, 0);
  return (
    <>
      <div className={css.heading}>
        <div>
          <h1>Mes dossiers</h1>
          <p>Vous ne voyez que les dossiers de {companyName(user.creditor.name)}.</p>
        </div>
        <Bouton
          variant="secondary"
          label="Exporter (CSV)"
          disabled={items.length === 0}
          onPress={() => saveFile(new Blob(['﻿', toCsv(items)], { type: 'text/csv;charset=utf-8' }), 'dossiers.csv')}
        />
      </div>
      {!data ? (
        <div className={css.panel}>
          <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
        </div>
      ) : (
        <>
          <div role="group" aria-label="Filtrer par statut" className={css.chips}>
            <button type="button" aria-pressed={!filter} onClick={() => pick({})}>
              Tous <span>{all}</span>
            </button>
            {portalStatus.options.map((status) => (
              <button key={status} type="button" aria-pressed={filter === status} onClick={() => pick({ statut: status })}>
                {PORTAL_STATUS_LABELS[status]} <span>{data.counts[status] ?? 0}</span>
              </button>
            ))}
          </div>
          {!current ? (
            <div className={css.panel}>
              <EtatListe kind="noresult" actionLabel="Voir tous les dossiers" onAction={() => pick({})} />
            </div>
          ) : (
            <div className={css.split}>
              <section aria-label="Liste des dossiers" className={css.panel} data-flush>
                <Tableau
                  caption="Liste des dossiers"
                  opens="debtor"
                  hideCaption
                  narrowCards
                  bordered={false}
                  rows={pages.shown}
                  rowId={(row) => row.id}
                  activeRowId={current.id}
                  columns={[
                    {
                      key: 'debtor',
                      label: 'Débiteur',
                      render: (row) => (
                        <button type="button" className={css.pick} aria-pressed={row.id === current.id} onClick={() => setSelected(row.id)}>
                          {row.debtor}
                          <small>
                            Réf. client <Identifiant value={row.externalReference} />
                          </small>
                        </button>
                      ),
                    },
                    { key: 'entrusted', label: 'Confié', align: 'right', render: (row) => formatCents(row.entrusted, { decimals: 'never' }) },
                    { key: 'recovered', label: 'Recouvré', align: 'right', render: (row) => formatCents(row.recovered, { decimals: 'never' }) },
                    { key: 'status', label: 'Statut', render: (row) => <Badge label={PORTAL_STATUS_LABELS[row.status]} tone={TONES[row.status]} /> },
                    { key: 'last', label: 'Dernière action', render: (row) => row.last },
                  ]}
                />
                {pages.bar}
              </section>
              <aside aria-label="Détail du dossier" className={css.panel}>
                <div>
                  <h2>{current.debtor}</h2>
                  <span className={css.hint}>
                    {current.reference} · {current.invoices}
                  </span>
                </div>
                {current.insolvency && <InsolvencyNotice insolvency={current.insolvency} />}
                <dl className={css.facts}>
                  <div>
                    <dt>Confié</dt>
                    <dd>{formatExact(current.entrusted)}</dd>
                  </div>
                  <div>
                    <dt>Recouvré</dt>
                    <dd>{formatExact(current.recovered)}</dd>
                  </div>
                </dl>
                {current.plan && <CasePlan plan={current.plan} />}
                {current.signedPlan && <SignedPlan signedPlan={current.signedPlan} />}
                <h2>Actions menées</h2>
                <ol className={css.steps}>
                  {current.steps.map((step, index) => (
                    <li key={index}>
                      {step.title}
                      {step.note && <p className={css.note}>{step.note}</p>}
                      <small>{step.date}</small>
                    </li>
                  ))}
                </ol>
                <Bouton
                  variant="secondary"
                  label="Nous écrire à propos de ce dossier"
                  href={`mailto:recouvrement@legarec.fr?subject=${encodeURIComponent(`Dossier ${current.reference}`)}`}
                />
              </aside>
            </div>
          )}
        </>
      )}
    </>
  );
}
