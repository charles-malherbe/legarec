import { caseLabel, companyName, emailCaseMatches, emailText, searchHit, type EmailCaseMatch, type EmailThread } from '@legarec/contracts';
import { Bouton, Case, ChampChoix, TexteIdentifiants, useConfirm, useDebouncedValue, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { api } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import css from './Emails.module.css';

/** Why a case is offered: what the message writes, or its sender. */
const reasons = (item: EmailCaseMatch): string =>
  [
    item.invoices.length === 1 ? `facture ${item.invoices[0]}` : item.invoices.length > 1 ? `factures ${item.invoices.join(', ')}` : null,
    item.byReference ? 'référence du dossier' : null,
    item.bySiren ? 'SIREN' : null,
    item.byAddress ? 'adresse connue du dossier' : null,
  ]
    .filter(Boolean)
    .join(', ');

/**
 * An e-mail that arrived without a case (30/12/2026): the cases it may concern, each with its reason, or any other one searched.
 * Nothing is linked without a confirmation. Not offered for a message of a creditor, of a colleague or of a mail server.
 */
export function LinkToCase({ mail }: { mail: EmailThread }) {
  const offered = mail.source === 'EMAIL' && !mail.caseId && !mail.creditorId && mail.canAct !== false;
  const found = useApi(emailCaseMatches, `/emails/${mail.id}/cases`, { enabled: offered });
  if (!offered || !found.data?.linkable) return null;
  return <Choices mail={mail} items={found.data.items} />;
}

function Choices({ mail, items }: { mail: EmailThread; items: EmailCaseMatch[] }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [addContact, setAddContact] = useState(true);
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query, 200);
  const { data = [], isFetching } = useQuery({
    queryKey: ['link', search],
    queryFn: () => api(z.array(searchHit), '/search', { method: 'POST', body: { query: search } }),
    enabled: search.length > 1,
  });
  const debtors = query.length > 1 ? data.filter((hit) => hit.kind === 'DEBTOR') : [];
  const link = (caseId: string, debtor: string, sub: string) =>
    confirm({
      title: `Rattacher cet e-mail à ${companyName(debtor)} ?`,
      body: `La conversation rejoint les échanges du dossier et ses collaborateurs pourront la lire. ${
        addContact
          ? 'L’adresse est ajoutée aux contacts du débiteur : ses prochains e-mails rejoindront ce dossier.'
          : 'L’adresse n’est pas ajoutée aux contacts du débiteur.'
      }`,
      confirmLabel: 'Rattacher',
      details: [
        { k: 'Expéditeur', v: emailText(mail.email) },
        { k: 'Dossier', v: `${companyName(debtor)} · ${sub}` },
      ],
      onConfirm: async () => {
        await change(`/emails/${mail.id}/link`, { body: { caseId, addContact } });
        toast({ message: `E-mail rattaché à ${companyName(debtor)}.` });
      },
    });
  return (
    <section aria-label="Rattacher à un dossier" className={`${layout.stack} ${css.linkCard}`}>
      {items.length > 0 && (
        <>
          <span className={layout.hint}>{items.length > 1 ? 'Dossiers possibles, d’après le message' : 'Dossier possible, d’après le message'}</span>
          <ul className={css.linkList}>
            {items.map((item) => (
              <li key={item.caseId}>
                <span className={`${layout.text} ${layout.grow}`}>
                  <strong className={layout.strong}>{companyName(item.debtor)}</strong>
                  <span className={layout.hint}>
                    <TexteIdentifiants text={`${caseLabel(item.siret, item.reference)} · ${companyName(item.creditor)}`} />
                  </span>
                  <span className={layout.hint}>
                    Trouvé par : <TexteIdentifiants text={reasons(item)} />
                  </span>
                </span>
                <Bouton
                  variant="secondary"
                  size="sm"
                  label="Rattacher"
                  ariaLabel={`Rattacher à ${companyName(item.debtor)}`}
                  haspopup="dialog"
                  onPress={() => void link(item.caseId, item.debtor, caseLabel(item.siret, item.reference))}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      <ChampChoix
        label={items.length > 0 ? 'Rattacher à un autre dossier' : 'Rattacher à un dossier'}
        value=""
        options={debtors.map((hit) => ({ value: hit.id, label: companyName(hit.title), hint: hit.sub }))}
        placeholder="Débiteur, SIRET, référence…"
        help="Vérifiez l’identité de l’expéditeur avant de rattacher."
        emptyText={query.length > 1 ? 'Aucun dossier.' : 'Saisissez au moins deux caractères.'}
        loading={query.length > 1 && (search !== query || isFetching)}
        onSearch={setQuery}
        onChange={(id) => {
          const hit = debtors.find((item) => item.id === id);
          if (hit) void link(hit.id.replace('d:', ''), hit.title, hit.sub);
        }}
      />
      <Case checked={addContact} label="Ajouter l’adresse aux contacts du débiteur" onToggle={setAddContact} />
    </section>
  );
}
