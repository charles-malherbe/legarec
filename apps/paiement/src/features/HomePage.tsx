import { PAYMENT_METHOD_LABELS, companyName, formatCents, formatDate, fullName, todayInParis, invoiceReferenceText } from '@legarec/contracts';
import { Badge, Bouton, Carte, Chiffre, ElementListe, Identifiant, LienTelephone, ListeElements, NonLus, Progression, TicketMontants } from '@legarec/ui';
import css from '../app/Debtor.module.css';
import { useDebtor } from '../app/data';
import { useDownload } from '../app/download';
import { Voir } from '../app/Voir';
import { useCase } from '../app/Space';

const euros = (value: number) => formatCents(value, { decimals: 'always' });

export function HomePage() {
  const item = useCase();
  const save = useDownload();
  const debtor = useDebtor();
  const total = item.principal + item.interest + item.indemnity;
  const plan = item.plan;
  const paidCount = plan?.installments.filter((row) => row.status === 'PAID').length ?? 0;
  const late = plan?.installments.filter((row) => row.status === 'LATE').length ?? 0;
  // The three latest, newest first: the full list stays on the plan page.
  const payments = [...item.payments].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  return (
    <div className={css.columns}>
      <div className={css.stack}>
        <section aria-labelledby="solde-titre" className={css.panel}>
          <div className={css.balance}>
            <div>
              <h2 id="solde-titre">Solde restant à régler</h2>
              <strong>
                <Chiffre value={euros(item.balance)} />
              </strong>
            </div>
            <Badge label={item.statusLabel} tone={item.statusTone} />
          </div>
          <Progression value={(item.paid / Math.max(1, total)) * 100} tone="success" label="Part du montant total réglée" />
          {/* What the bar says, in words (20/12/2026). */}
          <span className={css.hint}>
            {Math.floor((item.paid / Math.max(1, total)) * 100)} % réglé · {euros(item.paid)} sur {euros(total)}
          </span>
          <TicketMontants
            hideCaption
            caption="Détail du solde"
            lines={[
              { label: `Principal (${item.invoices.length} facture${item.invoices.length > 1 ? 's' : ''})`, value: euros(item.principal) },
              ...(item.interest > 0 ? [{ label: 'Intérêts de retard', value: euros(item.interest), sign: '+' as const }] : []),
              ...(item.indemnity > 0
                ? [{ label: `Indemnité forfaitaire (${item.invoices.length} × 40 €)`, value: euros(item.indemnity), sign: '+' as const }]
                : []),
              { label: 'Déjà payé', value: euros(item.paid), sign: '−' },
              { label: 'Solde', value: euros(item.balance), sign: '=', total: true },
            ]}
          />
          <div className={css.inline}>
            <Bouton label="Voir les moyens de paiement" href="/espace/payer" />
            <Bouton variant="secondary" label="Faire une demande" href="/espace/demandes" />
          </div>
        </section>
        <section aria-labelledby="msg-titre" className={css.panel}>
          <div className={css.balance}>
            <h2 id="msg-titre">Dernier message du cabinet</h2>
            {/* The same pill as on the tab « Messages » and in the espace (28/12/2026). */}
            <NonLus count={item.unread} label={item.unread > 1 ? 'non lus' : 'non lu'} />
          </div>
          {item.lastMessage ? (
            <>
              <p>{item.lastMessage.text}</p>
              <span className={css.hint}>
                {item.lastMessage.who} · {item.lastMessage.when}
              </span>
            </>
          ) : (
            <p>Aucun message pour le moment.</p>
          )}
          <div>
            <Bouton variant="secondary" size="sm" label="Ouvrir les messages" href="/espace/messages" />
          </div>
        </section>
        {debtor.cases.length > 1 && (
          <Carte region padding="none" title="Vos dossiers">
            <ListeElements dense>
              {debtor.cases.map((entry) => (
                <ElementListe
                  key={entry.id}
                  title={entry.reference}
                  description={companyName(entry.creditor)}
                  actions={
                    <>
                      {euros(entry.balance)}
                      <Badge label={entry.statusLabel} tone={entry.statusTone} />
                    </>
                  }
                />
              ))}
            </ListeElements>
          </Carte>
        )}
      </div>
      <aside className={css.stack}>
        <section aria-labelledby="next-titre" className={css.panel}>
          <h2 id="next-titre">Prochaine échéance</h2>
          {item.next ? (
            <>
              <strong>{euros(item.next.amount)}</strong>
              {/* A date already passed is said as such (20/12/2026), not as a deadline still to come. */}
              {item.next.date.slice(0, 10) < todayInParis() ? (
                <>
                  <Badge label="Échéance dépassée" tone="danger" layout={{ alignSelf: 'flex-start' }} />
                  <span className={css.hint}>à régler depuis le {formatDate(item.next.date)}</span>
                </>
              ) : (
                <span className={css.hint}>à régler avant le {formatDate(item.next.date)}</span>
              )}
            </>
          ) : (
            <p>Aucune échéance prévue.</p>
          )}
          {plan && (
            <>
              <span className={css.hint}>
                {plan.acceptedOn === null
                  ? 'Un échéancier vous est proposé : lisez-le et signez-le en ligne.'
                  : `Échéancier : ${paidCount} échéance${paidCount > 1 ? 's' : ''} réglée${paidCount > 1 ? 's' : ''} sur ${plan.installments.length}${late > 0 ? `, ${late} en retard` : ''}.`}
              </span>
              <div>
                <Bouton
                  variant="secondary"
                  size="sm"
                  label={plan.acceptedOn === null ? 'Voir l’échéancier proposé' : 'Voir l’échéancier'}
                  href="/espace/echeancier"
                />
              </div>
            </>
          )}
        </section>
        {payments.length > 0 && (
          <Carte region padding="none" title="Derniers paiements reçus">
            <ListeElements dense>
              {payments.map((payment) => (
                <ElementListe
                  key={payment.id}
                  title={euros(payment.amount)}
                  description={`${PAYMENT_METHOD_LABELS[payment.method]} reçu le ${formatDate(payment.date)}`}
                  actions={
                    payment.receiptFile &&
                    payment.receiptId && (
                      <Voir
                        path={`/debtor/cases/${item.id}/receipts/${payment.receiptId}/file`}
                        label={`la quittance du paiement du ${formatDate(payment.date)}`}
                      >
                        <Bouton
                          variant="link"
                          size="sm"
                          label="Quittance"
                          ariaLabel={`Télécharger la quittance du paiement du ${formatDate(payment.date)}`}
                          onPress={() => void save(`/debtor/cases/${item.id}/receipts/${payment.receiptId}/file`)}
                        />
                      </Voir>
                    )
                  }
                />
              ))}
            </ListeElements>
          </Carte>
        )}
        <Carte region padding="none" title="Factures concernées">
          <ListeElements dense>
            {item.invoices.map((invoice) => (
              <ElementListe
                key={invoice.id}
                // Its number and its amount first, then one line each for the due date and the reference (28/12/2026).
                title={
                  <>
                    <Identifiant value={invoice.number} /> · <span className={css.whole}>{formatCents(invoice.amount)}</span>
                  </>
                }
                description={[
                  <>Échue le {formatDate(invoice.dueOn)}</>,
                  <span className={css.whole}>
                    Réf. facture <Identifiant value={invoiceReferenceText(invoice.reference)} />
                  </span>,
                ]}
                actions={
                  <Bouton
                    variant="link"
                    size="sm"
                    label="Télécharger"
                    ariaLabel={`Télécharger la facture ${invoice.number}`}
                    onPress={() =>
                      void save(
                        `/debtor/cases/${item.id}/invoices/${invoice.id}/file`,
                        'La copie de cette facture n’est pas encore disponible. Demandez-la dans vos messages.',
                      )
                    }
                  />
                }
              />
            ))}
          </ListeElements>
        </Carte>
        <section aria-labelledby="aide-titre" className={css.panel}>
          <h2 id="aide-titre">Votre interlocuteur</h2>
          <span>{fullName(item.officer)}</span>
          {item.contact.phone && <LienTelephone number={item.contact.phone} />}
          {item.contact.hours && <span className={css.hint}>{item.contact.hours}</span>}
        </section>
      </aside>
    </div>
  );
}
