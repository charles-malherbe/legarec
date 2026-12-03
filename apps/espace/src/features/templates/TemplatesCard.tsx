import { CUSTOM_TEMPLATE_CHANNELS, CUSTOM_TEMPLATE_KINDS, templateCreated, templatesData } from '@legarec/contracts';
import { Alerte, Badge, Bouton, Carte, Champ, EtatListe, Onglets, useConfirm, useToast, type Tone } from '@legarec/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import css from '../settings/Settings.module.css';

const TONES: Record<string, Tone> = {
  'E-mail': 'info',
  SMS: 'teal',
  Courrier: 'warning',
  LRAR: 'danger',
  Facture: 'violet',
  Devis: 'marine',
  Contrat: 'marine',
};
const TABS = [
  ['all', 'Tous'],
  ['COLLECTION', 'Recouvrement'],
  ['BILLING', 'Facturation'],
] as const;

export function TemplatesCard() {
  const user = useCurrentUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, error, refetch } = useApi(templatesData, '/templates');
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('all');
  const [adding, setAdding] = useState(false);
  // Who imports a file adds and removes a template too: the Director and the manager (the API checks it again).
  const edits = user.role === 'DIRECTOR' || user.role === 'COLLECTION_MANAGER';
  if (!data)
    return (
      <div className={layout.card}>
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </div>
    );
  const items = data.items.filter((item) => tab === 'all' || item.category === tab);
  const remove = (item: (typeof data.items)[number]) =>
    confirm({
      tone: 'danger',
      title: `Supprimer le modèle « ${item.name} » ?`,
      body: 'Il disparaît de la liste et ne peut plus être utilisé. Ses versions restent conservées dans l’historique ; une version en attente de validation est annulée.',
      confirmLabel: 'Supprimer le modèle',
      details: [
        { k: 'Modèle', v: item.name },
        { k: 'Canal', v: item.channel },
      ],
      onConfirm: async () => {
        await change(`/templates/${item.id}`, { method: 'DELETE' });
        toast({ message: 'Modèle supprimé.' });
      },
    });
  // A template of billing, hidden or shown again at once (03/12/2026): reversible, so a message with « Annuler ».
  const toggle = async (item: (typeof data.items)[number], hide: boolean) => {
    const path = (to: boolean) => `/templates/${item.id}/${to ? 'hide' : 'show'}`;
    try {
      await change(path(hide), { method: 'POST' });
      toast({
        message: hide ? `« ${item.name} » est masqué : il n’est plus proposé dans Facturation.` : `« ${item.name} » est de nouveau proposé dans Facturation.`,
        undo: () => void change(path(!hide), { method: 'POST' }),
      });
    } catch {
      toast({ message: 'Le modèle a changé entre-temps : rechargez la page, puis réessayez.', tone: 'danger' });
    }
  };
  return (
    <Carte
      title="Modèles de documents"
      description="Courriers, LRAR, e-mails et SMS de recouvrement, factures, devis et contrats du cabinet. Chaque modification est validée par le Directeur avant d’être utilisée."
      padding="none"
      actionLabel={edits ? (adding ? 'Fermer' : '+ Ajouter un modèle') : undefined}
      onAction={() => setAdding(!adding)}
    >
      {adding && <AddTemplateForm onDone={() => setAdding(false)} />}
      <div className={css.pad}>
        <Onglets label="Catégorie de modèles" items={TABS.map(([id, label]) => ({ label, selected: id === tab, pick: () => setTab(id) }))} />
      </div>
      <ul className={layout.list}>
        {items.map((item) => (
          <li key={item.id} data-hidden={item.hidden || undefined}>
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
            <Bouton variant="secondary" size="sm" label="Ouvrir" ariaLabel={`Ouvrir : ${item.name}`} href={`/parametres/modeles/${item.id}`} />
            {edits && item.hideable && (
              <Bouton
                variant="secondary"
                size="sm"
                icon={item.hidden ? 'eye' : 'eye-off'}
                label={item.hidden ? 'Réafficher' : 'Masquer'}
                ariaLabel={`${item.hidden ? 'Réafficher' : 'Masquer'} : ${item.name}`}
                onPress={() => void toggle(item, !item.hidden)}
              />
            )}
            {edits && item.custom && (
              <Bouton variant="danger-outline" size="sm" icon="trash" label="Supprimer" ariaLabel={`Supprimer : ${item.name}`} onPress={() => remove(item)} />
            )}
          </li>
        ))}
      </ul>
    </Carte>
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
