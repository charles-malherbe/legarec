import { companyName, formatCents, formatDate, fullName, todayInParis, invoiceReferenceText } from '@legarec/contracts';
import { Badge, Bouton, Chiffre, Identifiant, LienTelephone, Progression } from '@legarec/ui';
import css from '../app/Debtor.module.css';
import { useDebtor } from '../app/data';
import { useDownload } from '../app/download';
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
          <dl className={css.lines}>
            <div>
              <dt>
                Principal ({item.invoices.length} facture{item.invoices.length > 1 ? 's' : ''})
              </dt>
              <dd>{euros(item.principal)}</dd>
            </div>
            {item.interest > 0 && (
              <div>
                <dt>Intérêts de retard</dt>
                <dd>{euros(item.interest)}</dd>
              </div>
            )}
            {item.indemnity > 0 && (
              <div>
                <dt>Indemnité forfaitaire ({item.invoices.length} × 40 €)</dt>
                <dd>{euros(item.indemnity)}</dd>
              </div>
            )}
            <div>
              <dt>Déjà payé</dt>
              <dd>− {euros(item.paid)}</dd>
            </div>
            <div data-total>
              <dt>Solde</dt>
              <dd>{euros(item.balance)}</dd>
            </div>
          </dl>
          <div className={css.inline}>
            <Bouton label="Voir les moyens de paiement" href="/espace/payer" />
            <Bouton variant="secondary" label="Faire une demande" href="/espace/demandes" />
          </div>
        </section>
        <section aria-labelledby="msg-titre" className={css.panel}>
          <div className={css.balance}>
            <h2 id="msg-titre">Dernier message du cabinet</h2>
            {item.unread > 0 && <Badge label={`${item.unread} non lu${item.unread > 1 ? 's' : ''}`} tone="info" />}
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
          <section aria-labelledby="dossiers-titre" className={css.panel}>
            <h2 id="dossiers-titre">Vos dossiers</h2>
            <ul className={css.list}>
              {debtor.cases.map((entry) => (
                <li key={entry.id}>
                  <span className={css.text}>
                    {entry.reference}
                    <small>{companyName(entry.creditor)}</small>
                  </span>
                  <span className={css.inline}>
                    {euros(entry.balance)}
                    <Badge label={entry.statusLabel} tone={entry.statusTone} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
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
          <section aria-labelledby="paiements-titre" className={css.panel}>
            <h2 id="paiements-titre">Derniers paiements reçus</h2>
            <ul className={css.list}>
              {payments.map((payment) => (
                <li key={payment.id}>
                  <span className={css.text}>
                    {euros(payment.amount)}
                    <small>
                      {payment.method === 'TRANSFER' ? 'Virement' : 'Chèque'} reçu le {formatDate(payment.date)}
                    </small>
                  </span>
                  {payment.receiptFile && payment.receiptId && (
                    <Bouton
                      variant="link"
                      size="sm"
                      label="Quittance"
                      ariaLabel={`Télécharger la quittance du paiement du ${formatDate(payment.date)}`}
                      onPress={() => void save(`/debtor/cases/${item.id}/receipts/${payment.receiptId}/file`)}
                    />
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        <section aria-labelledby="fact-titre" className={css.panel}>
          <h2 id="fact-titre">Factures concernées</h2>
          <ul className={css.list}>
            {item.invoices.map((invoice) => (
              <li key={invoice.id}>
                <span className={css.text}>
                  <Identifiant value={invoice.number} />
                  <small>
                    Réf. facture <Identifiant value={invoiceReferenceText(invoice.reference)} /> · Échue le {formatDate(invoice.dueOn)} ·{' '}
                    {formatCents(invoice.amount)}
                  </small>
                </span>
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
              </li>
            ))}
          </ul>
        </section>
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
