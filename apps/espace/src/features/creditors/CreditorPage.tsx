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
  type CreditorDetail,
  directs,
  caseLabel,
} from '@legarec/contracts';
import {
  AffichageCompact,
  LigneChiffres,
  Badge,
  Bouton,
  Carte,
  Chiffre,
  EtatListe,
  Identifiant,
  LienTelephone,
  Onglets,
  Tableau,
  TexteIdentifiants,
  usePages,
  ElementListe,
  Faits,
  ListeElements,
  useStatistiques,
} from '@legarec/ui';
import { use } from 'react';
import { Link, useParams } from 'react-router';
import { useCreditorScope } from '../../app/creditorScope';
import { EmailLink } from '../../app/EmailLink';
import { useKnownAddress } from '../../app/address';
import { useApi } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { useTabParam } from '../../app/tabs';
import { useStatementPdf } from '../billing/billingPdf';
import { CreditorCompanyCard } from '../companies/CompanyFacts';
import { InvoicesBubble } from '../cases/InvoicesBubble';
import { AgreementCard } from './AgreementCard';
import { MandateCard } from './MandateTerms';
import layout from '@legarec/ui/layout.module.css';
import { STATUS_TONE } from '../dashboard/DashboardPage';
import css from './Creditors.module.css';

/** A person « Marie DUBREUIL », a company never all in capitals. */
const debtorName = (row: Pick<CreditorDetail['portfolio'][number], 'name' | 'identifier'>) =>
  row.identifier === 'Particulier' ? fullName(row.name) : companyName(row.name);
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
  const compact = use(AffichageCompact);
  const statistics = useStatistiques();
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const [tab, setTab] = useTabParam(SLUGS, 'portfolio');
  const scope = useCreditorScope();
  const report = useStatementPdf();
  const { data, isPending, error, refetch } = useApi(creditorDetail, `/creditors/${id}`);
  useKnownAddress(id, data && creditorPath(data), { path: (key) => `/creditors/${key}`, data });
  const debtors = usePages(data?.portfolio ?? [], 'débiteurs', 'Pagination des débiteurs', id);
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
          <Faits items={data.payouts.slice(0, 3).map((item) => [formatDate(item.date), formatExact(item.net)])} />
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
        <div className={layout.recordHead}>
          <span aria-hidden className={layout.initials} data-size="lg" data-dark>
            {data.initials}
          </span>
          <h1>{companyName(data.name)}</h1>
          <p className={layout.recordSub}>
            <Badge label={data.statusLabel} tone={data.status === 'ACTIVE' ? 'success' : 'warning'} />
            {data.company?.active === false && <Badge label="Entreprise cessée" tone="danger" />}
            {data.siren && (
              <span className={`${layout.piece} ${layout.num}`}>
                SIREN <Identifiant value={sirenText(data.siren)} />
              </span>
            )}
          </p>
          <div className={layout.recordActions}>
            <Bouton {...statistics.action} labelled variant="secondary" />
            {directs(user.role) && (
              <Bouton variant="secondary" icon="upload" iconOnly labelled label="Importer" href={`/debiteurs/import?creancier=${data.id}`} />
            )}
            {/* The monthly report of the last whole month, as the portal serves it (question 274): those who read the billing. */}
            {canAccessBilling(user) && (
              <Bouton
                variant="secondary"
                icon="file"
                phoneIcon
                label="Rapport créancier"
                ariaLabel={`Rapport créancier de ${lastMonth.name.replace('Rapport mensuel – ', '')} (PDF)`}
                loading={report.pending === data.id}
                onPress={() => void report.fetchStatement(data.id, data.id, { from: lastMonth.from, to: lastMonth.to })}
              />
            )}
            {canChange && <Bouton variant="secondary" icon="edit" iconOnly labelled label="Modifier" href={`/creanciers/${creditorPath(data)}/modifier`} />}
            {canChange && <Bouton label="Ajouter un débiteur" href={`/debiteurs/nouveau?creancier=${data.id}`} />}
          </div>
          <dl className={layout.recordFacts}>
            {[
              ['Activité', data.sector],
              ['Mandat signé le', formatDate(data.mandateSince)],
              ['Gestionnaire', data.ownerName && fullName(data.ownerName)],
            ].map(
              ([label, value]) =>
                value && (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ),
            )}
          </dl>
        </div>
        {statistics.shown && (
          <LigneChiffres label="Chiffres du créancier" cards>
            <dl className={layout.figures}>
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
          </LigneChiffres>
        )}
        <Onglets
          variant="underline"
          label="Sections du créancier"
          items={TABS.map(([key, label]) => ({ label, selected: key === tab, pick: () => setTab(key) }))}
        />
      </section>
      <div className={compact ? layout.file : undefined} data-panes={compact ? 'any' : undefined}>
        <div className={compact ? layout.filePanes : layout.columns}>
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
                  description="Cliquez sur les factures d’un débiteur pour les voir"
                  padding="none"
                  footer={
                    <>
                      {data.portfolio.length} débiteurs affichés sur {data.totalDebtors} ·{' '}
                      <Link to="/debiteurs" className={layout.link} onClick={() => scope.setId(data.id)}>
                        Voir tous les débiteurs de ce créancier →
                      </Link>
                    </>
                  }
                >
                  {/* The list of Débiteurs (21/12/2026): sorted by a click, the invoices in the same bubble. */}
                  <Tableau
                    caption="Débiteurs et factures"
                    opens="name"
                    hideCaption
                    tight
                    bordered={false}
                    narrowCards="medium"
                    rows={debtors.shown}
                    rowId={(row) => row.id}
                    rowLabel={debtorName}
                    columns={[
                      {
                        key: 'name',
                        label: 'Débiteur',
                        sortValue: (row) => row.name,
                        render: (row) => (
                          <span className={layout.text}>
                            <Link to={`/debiteurs/${row.id}`} className={layout.strong}>
                              {debtorName(row)}
                            </Link>
                            {/* The name, then the SIRET, what the creditor knows the company by (06/12/2026); the number of the case
                              for a person, or while the SIRET is missing (26/12/2026). */}
                            <span className={layout.hint}>
                              <TexteIdentifiants text={caseLabel(row.identifier, row.reference)} />
                              {row.identifier && caseLabel(row.identifier, '') === '' && ` · ${row.identifier}`}
                            </span>
                          </span>
                        ),
                      },
                      {
                        key: 'invoices',
                        label: 'Factures',
                        sortValue: (row) => row.invoices.length,
                        render: (row) => (
                          <InvoicesBubble
                            caseId={row.id}
                            name={debtorName(row)}
                            label={`${row.invoices.length} facture${row.invoices.length > 1 ? 's' : ''}`}
                            creditorRefs={Object.fromEntries(row.invoices.map((invoice) => [invoice.number, invoice.externalRef]))}
                          />
                        ),
                      },
                      {
                        key: 'amount',
                        label: 'Montant dû',
                        align: 'right',
                        sortValue: (row) => row.amount,
                        value: (row) => ({ text: formatCents(row.amount, { decimals: 'never' }), strong: true }),
                      },
                      {
                        key: 'late',
                        label: 'Retard',
                        align: 'right',
                        sortValue: (row) => row.daysLate,
                        render: (row) => (
                          <span className={row.status === 'OVERDUE' || row.status === 'FORMAL_NOTICE' ? layout.danger : undefined}>
                            {row.daysLate > 0 ? `${row.daysLate} j` : '—'}
                          </span>
                        ),
                      },
                      { key: 'status', label: 'Statut', render: (row) => <Badge label={row.statusLabel} tone={STATUS_TONE[row.status]} /> },
                    ]}
                  />
                  {debtors.bar}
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
                      narrowCards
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
                  {data.activity.length === 0 ? (
                    <EtatListe kind="empty" title="Aucune activité pour le moment" text="Les étapes des dossiers de ce créancier apparaîtront ici." />
                  ) : (
                    <ListeElements>
                      {data.activity.map((item) => (
                        <ElementListe
                          key={item.id}
                          media={<span aria-hidden className={layout.dot} data-tone={dotTone(item.status)} />}
                          title={
                            <>
                              <strong>{companyName(item.who)}</strong> · {item.what}
                            </>
                          }
                          actions={item.when}
                        />
                      ))}
                    </ListeElements>
                  )}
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
                  <Faits items={data.mandateTerms.map((term) => [term.label, term.value])} />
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
      </div>
    </>
  );
}
