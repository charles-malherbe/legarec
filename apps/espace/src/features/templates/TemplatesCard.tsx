import {
  administersOffice,
  CUSTOM_TEMPLATE_CHANNELS,
  CUSTOM_TEMPLATE_KINDS,
  templateCreated,
  templateDetail,
  templatesData,
  directs,
} from '@legarec/contracts';
import { Alerte, Badge, Bouton, Carte, Champ, EtatListe, FenetreModale, Onglets, useConfirm, usePages, useToast, type Tone } from '@legarec/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { z } from 'zod';
import { ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { useTabParam } from '../../app/tabs';
import layout from '@legarec/ui/layout.module.css';
import css from '../settings/Settings.module.css';
import { TemplateReadOnly } from './TemplatePage';
import templates from './Templates.module.css';
import { TransactionalEmails } from './TransactionalEmails';

const TONES: Record<string, Tone> = {
  'E-mail': 'info',
  SMS: 'teal',
  Courrier: 'warning',
  LRAR: 'danger',
  Facture: 'violet',
  Devis: 'marine',
  Contrat: 'marine',
};
/** The kinds of templates first, then « Masqués », a state rather than a kind, last (14/12/2026, user's request). */
const TABS = [
  ['all', 'Tous'],
  ['COLLECTION', 'Recouvrement'],
  ['BILLING', 'Facturation'],
  ['TRANSACTIONAL', 'E-mails transactionnels'],
  ['HIDDEN', 'Masqués'],
] as const;
type Tab = (typeof TABS)[number][0];
/** In the address (`?onglet=`), as every tab of a page: a link may open « E-mails transactionnels » (13/12/2026). */
const SLUGS: Record<Tab, string> = {
  all: 'tous',
  COLLECTION: 'recouvrement',
  BILLING: 'facturation',
  HIDDEN: 'masques',
  TRANSACTIONAL: 'e-mails-transactionnels',
};
type Item = z.infer<typeof templatesData>['items'][number];
/** Refused: most likely hidden or shown again by someone else meanwhile. */
const REFUSED = 'Le modèle a changé entre-temps : rechargez la page, puis réessayez.';

export function TemplatesCard() {
  const user = useCurrentUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, error, refetch } = useApi(templatesData, '/templates');
  const [tab, setTab] = useTabParam(SLUGS, 'all');
  // The e-mails Legarec sends on its own, read only (13/12/2026): no template is added there.
  const transactional = tab === 'TRANSACTIONAL';
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  // Who imports a file adds a template: the Director and the manager (the API checks it again).
  const edits = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  // Hiding and removing take the rights of the validation of templates (05/12/2026): the Director or the administrative
  // delegate. Those the firm added alone are removed (13/12/2026); those of the catalogue are hidden (question 290).
  const validates = administersOffice(user);
  // By pages, as Débiteurs (11/12/2026); a new tab starts on its first page.
  const pages = usePages(
    (data?.items ?? []).filter((item) => tab === 'all' || (tab === 'HIDDEN' ? item.hidden : item.category === tab)),
    'modèles',
    'Pagination des modèles',
    tab,
  );
  if (!data)
    return (
      <div className={layout.card}>
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </div>
    );
  const items = data.items.filter((item) => tab === 'all' || (tab === 'HIDDEN' ? item.hidden : item.category === tab));
  // Hidden or shown again at once: reversible, so a message with « Annuler » (03/12 and 05/12/2026).
  const toggle = async (item: Item, hide: boolean) => {
    const path = (to: boolean) => `/templates/${item.id}/${to ? 'hide' : 'show'}`;
    try {
      await change(path(hide), { method: 'POST' });
      toast({
        message: hide
          ? `« ${item.name} » est masqué : il n’est plus proposé à l’envoi ni à la génération.${item.whileHidden ? ` ${item.whileHidden}` : ''}`
          : `« ${item.name} » est de nouveau proposé à l’envoi et à la génération.`,
        undo: () => void change(path(!hide), { method: 'POST' }),
      });
    } catch {
      toast({ message: REFUSED, tone: 'danger' });
    }
  };
  // A template the firm added, removed for good from the list (13/12/2026): asked first, with what is kept.
  const remove = (item: Item) =>
    confirm({
      tone: 'danger',
      title: `Supprimer le modèle « ${item.name} » ?`,
      body: 'Il disparaît de la liste et ne peut plus être réaffiché : pour le mettre de côté, masquez-le plutôt. Ses versions, l’historique et les documents déjà générés restent intacts ; une version en attente de validation est annulée.',
      confirmLabel: 'Supprimer le modèle',
      details: [
        { k: 'Modèle', v: item.name },
        { k: 'Canal', v: item.channel },
        { k: 'Catégorie', v: item.category === 'BILLING' ? 'Facturation' : 'Recouvrement' },
        { k: 'Documents déjà générés', v: 'Conservés' },
      ],
      onConfirm: async () => {
        try {
          await change(`/templates/${item.id}`, { method: 'DELETE' });
          toast({ message: 'Modèle supprimé.' });
        } catch {
          toast({ message: REFUSED, tone: 'danger' });
        }
      },
    });
  return (
    <Carte
      title="Modèles de documents"
      description="Courriers, LRAR, e-mails et SMS de recouvrement, factures, devis et contrats du cabinet. Chaque modification est validée par le Directeur avant d’être utilisée."
      padding="none"
      actionLabel={edits && !transactional ? (adding ? 'Fermer' : '+ Ajouter un modèle') : undefined}
      onAction={() => setAdding(!adding)}
    >
      {adding && !transactional && <AddTemplateForm onDone={() => setAdding(false)} />}
      <div className={css.pad}>
        <Onglets label="Catégorie de modèles" items={TABS.map(([id, label]) => ({ label, selected: id === tab, pick: () => setTab(id) }))} />
      </div>
      {transactional ? (
        <TransactionalEmails onReminders={() => setTab('COLLECTION')} />
      ) : items.length === 0 ? (
        <EtatListe kind="empty" title="Aucun modèle masqué" text="Un modèle masqué reste ici, avec ses versions, jusqu’à ce qu’il soit réaffiché." />
      ) : (
        <ul className={layout.list}>
          {pages.shown.map((item) => (
            <li key={item.id} data-hidden={item.hidden || undefined} className={templates.row}>
              <Badge label={item.channel} tone={TONES[item.channel] ?? 'neutral'} />
              <span className={`${layout.text} ${layout.grow}`}>
                <span className={layout.inline}>
                  <span className={layout.strong}>{item.name}</span>
                  {item.hidden && <Badge label="Masqué" tone="neutral" />}
                </span>
                <span className={layout.hint}>
                  Modifié le {item.date} · utilisé {item.uses.toLocaleString('fr-FR')} fois ce mois
                </span>
              </span>
              <span className={layout.inline}>
                <Bouton variant="secondary" size="sm" icon="eye" label="Afficher" ariaLabel={`Afficher : ${item.name}`} onPress={() => setShown(item.id)} />
                <Bouton
                  variant="secondary"
                  size="sm"
                  icon="edit"
                  label={edits || validates ? 'Modifier' : 'Ouvrir'}
                  ariaLabel={`${edits || validates ? 'Modifier' : 'Ouvrir'} : ${item.name}`}
                  href={`/parametres/modeles/${item.id}`}
                />
                {validates && (
                  <Bouton
                    variant="secondary"
                    size="sm"
                    icon={item.hidden ? 'eye' : 'eye-off'}
                    label={item.hidden ? 'Réafficher' : 'Masquer'}
                    ariaLabel={`${item.hidden ? 'Réafficher' : 'Masquer'} : ${item.name}`}
                    onPress={() => void toggle(item, !item.hidden)}
                  />
                )}
                {validates && item.custom && (
                  <Bouton
                    variant="danger-outline"
                    size="sm"
                    icon="trash"
                    label="Supprimer"
                    ariaLabel={`Supprimer : ${item.name}`}
                    onPress={() => remove(item)}
                  />
                )}
              </span>
              <FenetreModale
                open={shown === item.id}
                title={`Aperçu : ${item.name}`}
                size={item.channel === 'SMS' ? 'compact' : 'page'}
                onClose={() => setShown(null)}
              >
                <Apercu id={item.id} />
              </FenetreModale>
            </li>
          ))}
        </ul>
      )}
      {!transactional && pages.bar}
    </Carte>
  );
}

/**
 * « Afficher »: the template in read only, with the merge fields of an example, never a real case, in a window over the list
 * (18/12/2026): a letter, a registered letter, an invoice, a quote or a contract as an A4 page; an e-mail or an SMS as it leaves.
 */
function Apercu({ id }: { id: string }) {
  const { data, error, refetch } = useApi(templateDetail, `/templates/${encodeURIComponent(id)}`);
  return (
    <section aria-label="Aperçu en lecture seule" className={`${layout.stack} ${templates.apercu}`}>
      {data ? (
        <>
          <span className={layout.hint}>Lecture seule, avec les valeurs d’exemple de « {data.samples[0]?.label ?? 'l’aperçu'} ».</span>
          {data.whileHidden && <span className={layout.hint}>{data.whileHidden}</span>}
          <TemplateReadOnly item={data} />
        </>
      ) : (
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      )}
    </section>
  );
}

/** A letter, an e-mail or an SMS of recovery; its text comes from a file imported on its page, then validated. */
function AddTemplateForm({ onDone }: { onDone: () => void }) {
  const change = useChange();
  const toast = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<(typeof CUSTOM_TEMPLATE_KINDS)[number]>('LETTER');
  const [taken, setTaken] = useState(false);
  const [pending, setPending] = useState(false);
  const valid = name.trim().length >= 2 && name.trim().length <= 80;
  const submit = async () => {
    setTaken(false);
    setPending(true);
    try {
      const { id } = await change('/templates', { body: { name: name.trim(), kind }, schema: templateCreated });
      toast({ message: 'Modèle ajouté : importez son texte, puis soumettez-le à validation.' });
      onDone();
      void navigate(`/parametres/modeles/${id}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setTaken(true);
      else toast({ message: 'Le modèle n’a pas pu être ajouté. Réessayez.', tone: 'danger' });
    } finally {
      setPending(false);
    }
  };
  return (
    <form
      className={layout.stack}
      style={{ padding: 'var(--sp-4) var(--sp-5)', borderBottom: '1px solid var(--border)' }}
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !pending) void submit();
      }}
    >
      <div className={layout.form}>
        <Champ
          label="Nom du modèle"
          required
          value={name}
          maxLength={80}
          placeholder="Relance après appel"
          error={taken ? 'Un modèle porte déjà ce nom.' : undefined}
          onChange={(value) => {
            setName(value);
            setTaken(false);
          }}
        />
        <Champ
          label="Canal"
          type="select"
          value={kind}
          options={CUSTOM_TEMPLATE_KINDS.map((value) => ({ value, label: CUSTOM_TEMPLATE_CHANNELS[value] }))}
          onChange={(value) => setKind(value as (typeof CUSTOM_TEMPLATE_KINDS)[number])}
        />
      </div>
      <Alerte tone="info" title="Texte à importer">
        Le modèle commence par un texte entre crochets, qui ne part jamais. Importez ensuite son fichier sur sa page, puis soumettez-le à la validation du
        Directeur.
      </Alerte>
      <div className={layout.inline}>
        <Bouton type="submit" label="Ajouter le modèle" disabled={!valid || pending} />
        <Bouton variant="secondary" label="Annuler" onPress={onDone} />
      </div>
    </form>
  );
}
