import { companyName, formatDate, UNCERTAIN_SETTLE_DAYS, uncertainSendings, type UncertainSendings as Items, caseLabel } from '@legarec/contracts';
import { ListeElements, ElementListe, AffichageCompact, Avis, Bouton, Carte, useConfirm, useToast, TexteIdentifiants } from '@legarec/ui';
import { use } from 'react';
import { Link } from 'react-router';
import { useApi, useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import css from './Reminders.module.css';

type Item = Items['items'][number];
const LETTERS = { FRIENDLY: 'relance amiable', FIRM: 'relance ferme', FORMAL_NOTICE: 'mise en demeure' } as const;
const stepOf = (item: Item) =>
  item.channel === 'REGISTERED_LETTER'
    ? `Courrier recommandé, ${item.letter ? LETTERS[item.letter] : 'courrier'}`
    : item.level === null
      ? 'Rappel d’échéance'
      : `Relance par e-mail, niveau ${item.level}`;
const providerOf = (item: Item) => (item.channel === 'REGISTERED_LETTER' ? 'MySendingBox' : 'Resend');

/**
 * E-mails remis à Resend et recommandés remis à MySendingBox sans réponse claire, depuis 48 heures : le Responsable du
 * recouvrement, ou le Directeur sur ses dossiers, note s'ils sont partis. Rien ne s'affiche quand il n'y en a pas. Un
 * courrier noté parti ne vaut jamais premier courrier : le numéro et l'accès du débiteur demandent la réponse du prestataire.
 */
export function UncertainSendings() {
  const { data } = useApi(uncertainSendings, '/sendings/uncertain');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const compact = use(AffichageCompact);
  if (!data || data.items.length === 0) return null;
  const settle = (item: Item, sent: boolean) =>
    confirm({
      title: sent ? 'Noter cet envoi comme parti ?' : 'Noter cet envoi comme non parti ?',
      tone: sent ? 'primary' : 'danger',
      body:
        item.channel === 'REGISTERED_LETTER'
          ? sent
            ? 'À faire si MySendingBox montre le courrier comme posté. Il compte alors comme parti le jour de la demande, pour le plafond, mais ne vaut pas premier courrier.'
            : 'À faire si MySendingBox n’a aucune trace du courrier. Il ne compte plus comme parti ; un nouveau courrier pourra être demandé.'
          : sent
            ? 'À faire si Resend montre le message comme envoyé. Il compte alors comme parti le jour de la demande, pour le plafond et la relance suivante.'
            : 'À faire si Resend n’a aucune trace du message. Il ne compte plus comme parti ; une nouvelle relance pourra être demandée.',
      confirmLabel: sent ? 'Noter comme parti' : 'Noter comme non parti',
      details: [
        { k: 'Débiteur', v: companyName(item.debtor) },
        { k: 'Dossier', v: caseLabel(item.siret, item.reference) },
        { k: 'Envoi', v: stepOf(item) },
        { k: 'Prestataire', v: providerOf(item) },
        { k: 'Demandé le', v: formatDate(item.askedAt.slice(0, 10)) },
      ],
      onConfirm: async () => {
        await change(`/sendings/${item.id}/settlement`, { method: 'PUT', body: { outcome: sent ? 'SENT' : 'NOT_SENT' } });
        toast({ message: sent ? `Envoi à ${companyName(item.debtor)} noté comme parti.` : `Envoi à ${companyName(item.debtor)} noté comme non parti.` });
      },
    });
  const title = `${data.items.length} envoi${data.items.length > 1 ? 's' : ''} incertain${data.items.length > 1 ? 's' : ''}`;
  const why = `Remis à Resend ou à MySendingBox sans réponse claire, et sans nouvelle depuis 48 heures. Vérifiez chez le prestataire, puis notez ce qui s’est passé. Sans décision, un e-mail est noté parti ${UNCERTAIN_SETTLE_DAYS} jours après la demande.`;
  const list = (
    <ListeElements>
      {data.items.map((item) => (
        <ElementListe
          key={item.id}
          title={
            <Link to={`/debiteurs/${item.caseId}`} className={layout.strong}>
              {companyName(item.debtor)}
            </Link>
          }
          description={
            <TexteIdentifiants text={`${caseLabel(item.siret, item.reference)} · ${stepOf(item)} · demandé le ${formatDate(item.askedAt.slice(0, 10))}`} />
          }
          actions={
            <>
              <Bouton
                variant="secondary"
                size="sm"
                label="Partie"
                ariaLabel={`Partie : ${companyName(item.debtor)}, ${stepOf(item)}`}
                onPress={() => settle(item, true)}
              />
              <Bouton
                variant="secondary"
                size="sm"
                label="Non partie"
                ariaLabel={`Non partie : ${companyName(item.debtor)}, ${stepOf(item)}`}
                onPress={() => settle(item, false)}
              />
            </>
          }
        />
      ))}
    </ListeElements>
  );
  if (compact)
    return (
      <Avis title={title} text="Sans nouvelle depuis 48 heures" actionLabel="Vérifier">
        <p className={css.why}>{why}</p>
        {list}
      </Avis>
    );
  return (
    <Carte title={title} description={why} padding="none">
      {list}
    </Carte>
  );
}
