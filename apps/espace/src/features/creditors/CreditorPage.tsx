import {
  canAccessBilling,
  companyName,
  creditorDetail,
  creditorPath,
  formatCents,
  formatExact,
  formatDate,
  fullName,
  monthlyReports,
  sirenText,
  todayInParis,
  type CaseStatus,
  type InvoiceState,
  directs,
} from '@legarec/contracts';
import {
  Badge,
  Bouton,
  Carte,
  Chiffre,
  EtatListe,
  Icone,
  Identifiant,
  LienTelephone,
  Onglets,
  Tableau,
  TexteIdentifiants,
  usePages,
  type Tone,
} from '@legarec/ui';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useCreditorScope } from '../../app/creditorScope';
import { EmailLink } from '../../app/EmailLink';
import { useKnownAddress } from '../../app/address';
import { useApi } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { useTabParam } from '../../app/tabs';
import { useStatementPdf } from '../billing/billingPdf';
import { CreditorCompanyCard } from '../companies/CompanyFacts';
import { invoiceStateOf } from '../cases/invoiceStates';
import { AgreementCard } from './AgreementCard';
import { MandateCard } from './MandateTerms';
import layout from '@legarec/ui/layout.module.css';
import { STATUS_TONE } from '../dashboard/DashboardPage';
import css from './Creditors.module.css';

/** The status of each invoice (17/12/2026), in the words and colours of the case page. */
const INVOICE = (state: InvoiceState): { label: string; tone: Tone } => invoiceStateOf(state);
const TABS = [
  ['portfolio', 'Portefeuille'],
  ['payouts', 'Reversements'],
  ['activity', 'Activité'],
  ['mandate', 'Convention et contacts'],
] as const;
/** The sections in the address: `/creanciers/<SIREN>?onglet=convention`. */
const SLUGS: Record<(typeof TABS)[number][0], string> = { portfolio: 'portefeuille', payouts: 'reversements', activity: 'activite', mandate: 'convention' };
const dotTone = (status: CaseStatus | null) => (status ? STATUS_TONE[status] : undefined);

export function CreditorPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const [tab, setTab] = useTabParam(SLUGS, 'portfolio');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const scope = useCreditorScope();
  const report = useStatementPdf();
  const { data, isPending, error, refetch } = useApi(creditorDetail, `/creditors/${id}`);
  useKnownAddress(id, data && creditorPath(data), { path: (key) => `/creditors/${key}`, data });
  const payouts = usePages(data?.payouts ?? [], 'reversements', 'Pagination des reversements', id);
  if (isPending)
    return (
      <div className={layout.card}>
        <EtatListe kind="loading" />
      </div>
    );
  if (error || !data)
    return (
      <div className={layout.card}>
        <EtatListe kind="error" onAction={() => void refetch()} />
      </div>
    );
  const canChange = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  const isOpen = (debtor: string, index: number) => open[debtor] ?? index === 0;
  const allOpen = data.portfolio.every((debtor, index) => isOpen(debtor.id, index));
  const year = todayInParis().slice(0, 4);
  const lastMonth = monthlyReports(todayInParis(), 1, null)[0]!;
  const amicableFee = data.mandateTerms.find((term) => term.label === 'Honoraires amiable')?.value;
  const hasPayouts = data.payouts.length > 0 || data.nextPayout.net > 0;
  const { contact } = data;
  const hasContact = !!(contact.name || contact.phone || contact.email);
  // Beside the debtors (Portefeuille) and beside the terms of the mandate (Convention et contacts).
  const payoutsCard = (
    <Carte title="Reversements au créancier">
      {hasPayouts ? (
        <div className={layout.stack}>
          <div className={layout.text}>
            <span className={layout.muted}>Prochain reversement · {formatDate(data.nextPayout.date)}</span>
            <strong className={layout.num}>{formatExact(data.nextPayout.net)}</strong>
            <span className={layout.hint}>
              {formatExact(data.nextPayout.gross)} encaissés − {formatExact(data.nextPayout.fee)} d&apos;honoraires
            </span>
          </div>
          <dl className={layout.facts}>
            {data.payouts.slice(0, 3).map((item) => (
              <div key={item.id}>
                <dt>{formatDate(item.date)}</dt>
                <dd>{formatExact(item.net)}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <p className={layout.muted}>Aucun reversement pour le moment.</p>
      )}
    </Carte>
  );
  const contactCard = (
    <Carte
      title="Interlocuteur créancier"
      actionLabel={!hasContact && canChange ? 'Ajouter' : undefined}
      actionHref={!hasContact && canChange ? `/creanciers/${creditorPath(data)}/modifier` : undefined}
    >
      {/* A long address goes to the next line rather than leave the card (390 px, Mode malvoyant). */}
      <div className={`${layout.stack} ${css.contact}`}>
        {hasContact ? (
          <>
            {(contact.name || contact.title) && (
              <div className={layout.text}>
                {contact.name && <strong>{fullName(contact.name)}</strong>}
                {contact.title && <span className={layout.muted}>{contact.title}</span>}
              </div>
            )}
            {contact.phone && <LienTelephone number={contact.phone} className={layout.link} />}
            {contact.email && <EmailLink address={contact.email} className={layout.link} />}
          </>
        ) : (
          <p className={layout.muted}>Aucun interlocuteur enregistré.</p>
        )}
        <Badge
          label={`Accès espace créancier : ${contact.portalEnabled ? 'activé' : 'non activé'}`}
          tone={contact.portalEnabled ? 'success' : 'neutral'}
          layout={{ alignSelf: 'flex-start' }}
        />
      </div>
    </Carte>
  );
  return (
    <>
      <section aria-label="Créancier" className={layout.record}>
        <div className={layout.fiche}>
          <span aria-hidden className={layout.initials} data-size="lg" data-dark>
            {data.initials}
          </span>
          <div className={`${layout.text} ${css.identity}`}>
            <span className={layout.inline}>
              <h1 className={layout.ficheTitle}>{companyName(data.name)}</h1>
              <Badge label={data.statusLabel} tone={data.status === 'ACTIVE' ? 'success' : 'warning'} />
              {data.company?.active === false && <Badge label="Entreprise cessée" tone="danger" />}
            </span>
            <p className={layout.body}>
              {[data.sector, `Mandat signé le ${formatDate(data.mandateSince)}`, data.ownerName && `Gestionnaire : ${fullName(data.ownerName)}`]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className={`${layout.muted} ${layout.num}`}>
              {data.siren && (
                <>
                  SIREN <Identifiant value={sirenText(data.siren)} />
                </>
              )}
            </p>
          </div>
          <div className={layout.inline}>
            {directs(user.role) && (
              <Bouton variant="secondary" icon="upload" label="Importer des factures (CSV)" href={`/debiteurs/import?creancier=${data.id}`} />
            )}
            {/* The monthly report of the last whole month, as the portal serves it (question 274): those who read the billing. */}
            {canAccessBilling(user) && (
              <Bouton
                variant="secondary"
                label="Rapport créancier"
                ariaLabel={`Rapport créancier de ${lastMonth.name.replace('Rapport mensuel – ', '')} (PDF)`}
                loading={report.pending === data.id}
                onPress={() => void report.fetchStatement(data.id, data.id, { from: lastMonth.from, to: lastMonth.to })}
              />
            )}
            {canChange && <Bouton variant="secondary" label="Modifier" href={`/creanciers/${creditorPath(data)}/modifier`} />}
            {canChange && <Bouton label="+ Ajouter un débiteur" href={`/debiteurs/nouveau?creancier=${data.id}`} />}
          </div>
        </div>
        <dl className={`${layout.figures} ${layout.framed}`}>
          {(
            [
              ['Débiteurs', data.debtors],
              ['Factures impayées', data.invoices],
              ['Encours confié', formatCents(data.outstanding, { decimals: 'never' })],
              [`Recouvré en ${year}`, formatCents(data.recovered, { decimals: 'never' })],
              ['Taux de recouvrement', `${data.rate} %`],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <Chiffre value={String(value)} />
              </dd>
            </div>
          ))}
        </dl>
        <Onglets
          variant="underline"
          label="Sections du créancier"
          items={TABS.map(([key, label]) => ({ label, selected: key === tab, pick: () => setTab(key) }))}
        />
      </section>
      <div className={layout.columns}>
        {tab !== 'mandate' && (
          <div className={layout.wide}>
            {tab === 'portfolio' && data.portfolio.length === 0 && (
              <Carte title="Débiteurs et factures" padding="none">
                <EtatListe
                  kind="empty"
                  title="Aucun dossier en cours"
                  text={
                    canChange ? 'Ajoutez un débiteur pour confier un premier dossier à ce créancier.' : 'Aucun dossier de ce créancier ne vous est attribué.'
                  }
                />
              </Carte>
            )}
            {tab === 'portfolio' && data.portfolio.length > 0 && (
              <Carte
                title="Débiteurs et factures"
                description="Dépliez un débiteur pour voir ses factures impayées"
                padding="none"
                actionLabel={allOpen ? 'Tout replier' : 'Tout déplier'}
                onAction={() => setOpen(Object.fromEntries(data.portfolio.map((debtor) => [debtor.id, !allOpen])))}
                footer={
                  <>
                    {data.portfolio.length} débiteurs affichés sur {data.totalDebtors} ·{' '}
                    <Link to="/debiteurs" className={layout.link} onClick={() => scope.setId(data.id)}>
                      Voir tous les débiteurs de ce créancier →
                    </Link>
                  </>
                }
              >
                <div className={css.scroll}>
                  <div className={css.inner}>
                    <div className={css.row} data-head>
                      <span>Débiteur</span>
                      <span>Factures</span>
                      <span className={css.right}>Montant dû</span>
                      <span className={css.right}>Retard max.</span>
                      <span>Statut</span>
                    </div>
                    {data.portfolio.map((debtor, index) => {
                      const expanded = isOpen(debtor.id, index);
                      return (
                        <div key={debtor.id} className={css.debtor}>
                          <div className={css.row}>
                            <button
                              type="button"
                              className={css.toggle}
                              aria-expanded={expanded}
                              aria-label={`Afficher les factures de ${companyName(debtor.name)}`}
                              onClick={() => setOpen({ ...open, [debtor.id]: !expanded })}
                            >
                              <Icone icon={expanded ? 'chevron-down' : 'chevron-right'} size={16} />
                            </button>
                            <span className={`${layout.text} ${css.name}`}>
                              <Link to={`/debiteurs/${debtor.id}`} className={layout.strong}>
                                {companyName(debtor.name)}
                              </Link>
                              {/* Three lines (14/12/2026): the name, our reference, then the SIRET, what the creditor knows the
                                  company by (06/12/2026). */}
                              <span className={layout.hint}>{debtor.reference}</span>
                              {debtor.identifier && (
                                <span className={layout.hint}>
                                  <TexteIdentifiants text={debtor.identifier} />
                                </span>
                              )}
                            </span>
                            <span className={css.count}>
                              {debtor.invoices.length} facture{debtor.invoices.length > 1 ? 's' : ''}
                            </span>
                            <strong className={`${css.right} ${css.amount}`}>{formatCents(debtor.amount, { decimals: 'never' })}</strong>
                            <span className={`${css.right} ${css.late}`} data-label="Retard max.">
                              {debtor.daysLate} j
                            </span>
                            <span className={css.status}>
                              <Badge label={debtor.statusLabel} tone={STATUS_TONE[debtor.status]} />
                            </span>
                          </div>
                          {expanded && (
                            <div className={css.sub}>
                              <Tableau
                                caption={`Factures de ${companyName(debtor.name)}`}
                                hideCaption
                                dense
                                narrowCards="medium"
                                rows={debtor.invoices}
                                rowId={(row) => row.number}
                                columns={[
                                  { key: 'number', label: 'N° facture', value: (row) => ({ text: row.number, strong: true, identifier: true }) },
                                  { key: 'ref', label: 'Réf. créancier', value: (row) => ({ text: row.externalRef, identifier: true }) },
                                  { key: 'due', label: 'Échéance', value: (row) => formatDate(row.due) },
                                  { key: 'total', label: 'Montant TTC', align: 'right', value: (row) => formatCents(row.total, { decimals: 'never' }) },
                                  {
                                    key: 'left',
                                    label: 'Reste dû',
                                    align: 'right',
                                    value: (row) => ({ text: formatCents(row.left, { decimals: 'never' }), strong: true }),
                                  },
                                  {
                                    key: 'state',
                                    label: 'État',
                                    type: 'badge',
                                    value: (row) => ({ text: INVOICE(row.state).label, tone: INVOICE(row.state).tone }),
                                  },
                                ]}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </Carte>
            )}
            {tab === 'payouts' && (
              <Carte
                title="Reversements"
                description={amicableFee ? `Honoraires amiable retenus : ${amicableFee}` : undefined}
                badge={data.nextPayout.net > 0 ? `Prochain : ${formatExact(data.nextPayout.net)}` : undefined}
                badgeTone="marine"
                padding="none"
              >
                {data.payouts.length === 0 ? (
                  <EtatListe
                    kind="empty"
                    title="Aucun reversement pour le moment"
                    text="Les reversements validés dans Facturation › Reversements apparaîtront ici, avec leur relevé."
                  />
                ) : (
                  <Tableau
                    caption="Reversements"
                    hideCaption
                    bordered={false}
                    rows={payouts.shown}
                    rowId={(row) => row.id}
                    columns={[
                      { key: 'date', label: 'Date', value: (row) => ({ text: formatDate(row.date), sub: `${row.collections} encaissements` }) },
                      { key: 'gross', label: 'Encaissé', align: 'right', value: (row) => formatExact(row.gross) },
                      { key: 'fee', label: 'Commission', align: 'right', value: (row) => `− ${formatExact(row.fee)}` },
                      { key: 'net', label: 'Net reversé', align: 'right', value: (row) => ({ text: formatExact(row.net), strong: true }) },
                      {
                        key: 'pdf',
                        label: 'Relevé',
                        render: (row) => (
                          <Link to="/documents" className={layout.link} aria-label={`PDF du relevé du ${formatDate(row.date)}`}>
                            PDF
                          </Link>
                        ),
                      },
                    ]}
                  />
                )}
                {payouts.bar}
              </Carte>
            )}
            {tab === 'activity' && (
              <Carte title="Activité sur le portefeuille" padding="none">
                {data.activity.length === 0 && (
                  <EtatListe kind="empty" title="Aucune activité pour le moment" text="Les étapes des dossiers de ce créancier apparaîtront ici." />
                )}
                <ul className={layout.list} hidden={data.activity.length === 0}>
                  {data.activity.map((item) => (
                    <li key={item.id}>
                      <span aria-hidden className={layout.dot} data-tone={dotTone(item.status)} />
                      <span className={layout.grow}>
                        <strong>{companyName(item.who)}</strong> · {item.what}
                      </span>
                      <span className={layout.hint}>{item.when}</span>
                    </li>
                  ))}
                </ul>
              </Carte>
            )}
          </div>
        )}
        {tab === 'portfolio' && (
          <aside className={layout.aside} aria-label="Mandat et contact">
            <Carte title="Convention de mandat">
              {data.mandateTerms.length === 0 ? (
                <p className={layout.muted}>Aucun mandat en vigueur.</p>
              ) : (
                <dl className={layout.facts}>
                  {data.mandateTerms.map((term) => (
                    <div key={term.label}>
                      <dt>{term.label}</dt>
                      <dd>{term.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </Carte>
            {payoutsCard}
            {contactCard}
          </aside>
        )}
        {/* « Convention et contacts » (13/12/2026): the terms of the mandate in the wide column, grouped by theme; the
            signed agreement, the remittances and the contact beside them, or under them when the page is narrow. */}
        {tab === 'mandate' && (
          <>
            <div className={css.mandate}>
              <MandateCard mandate={data.mandate} nextOn={data.nextMandateOn} />
            </div>
            <div className={css.mandateSide}>
              <AgreementCard creditorId={data.id} creditorName={companyName(data.name)} canChange={canChange} />
              {payoutsCard}
              {contactCard}
              <CreditorCompanyCard company={data.company} />
            </div>
          </>
        )}
      </div>
    </>
  );
}
