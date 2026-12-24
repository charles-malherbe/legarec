import { ADDABLE_TEMPLATE_KINDS, CUSTOM_TEMPLATE_CHANNELS, templateCreated, type AddableTemplateKind } from '@legarec/contracts';
import { Alerte, Bouton, Champ, ChoixCartes, useToast, type ChoixCarte } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';

/** What each kind is for, its icon, and a name as an example. */
const KINDS: Record<AddableTemplateKind, { hint: string; icon: NonNullable<ChoixCarte['icon']>; example: string }> = {
  LETTER: { hint: 'Lettre simple', icon: 'file', example: 'Relance après appel' },
  REGISTERED_LETTER: { hint: 'Lettre recommandée', icon: 'lrar', example: 'Dernier avis avant procédure' },
  EMAIL: { hint: 'Message au débiteur', icon: 'mail', example: 'Relance après appel' },
  SMS: { hint: 'Message court', icon: 'sms', example: 'Rappel de rendez-vous' },
};
const OPTIONS: ChoixCarte[] = ADDABLE_TEMPLATE_KINDS.map((value) => ({
  value,
  label: CUSTOM_TEMPLATE_CHANNELS[value],
  hint: KINDS[value].hint,
  icon: KINDS[value].icon,
}));
const isKind = (value: string): value is AddableTemplateKind => value in KINDS;

/**
 * « Ajouter un modèle » (24/12/2026, in a window): what it writes, then its name. A template of recovery starts from a text in
 * brackets, which never leaves, and is validated before being used. Facturation has one template for each of its documents.
 */
export function AddTemplateForm({ onDone }: { onDone: () => void }) {
  const change = useChange();
  const toast = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<AddableTemplateKind>('LETTER');
  const [taken, setTaken] = useState(false);
  const [pending, setPending] = useState(false);
  const valid = name.trim().length >= 2 && name.trim().length <= 80;
  const submit = async () => {
    setTaken(false);
    setPending(true);
    try {
      const { id } = await change('/templates', { body: { name: name.trim(), kind }, schema: templateCreated });
      toast({ message: 'Modèle ajouté : écrivez son texte, puis soumettez-le à validation.' });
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
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !pending) void submit();
      }}
    >
      <ChoixCartes label="Type de modèle" layout="grid" value={kind} options={OPTIONS} onChange={(next) => isKind(next) && setKind(next)} />
      <Champ
        label="Nom du modèle"
        required
        value={name}
        maxLength={80}
        placeholder={KINDS[kind].example}
        error={taken ? 'Un modèle porte déjà ce nom.' : undefined}
        onChange={(value) => {
          setName(value);
          setTaken(false);
        }}
      />
      <Alerte tone="info" title="Texte à écrire">
        Le modèle commence par un texte entre crochets, qui ne part jamais. Écrivez le vôtre sur sa page, puis soumettez-le à la validation du Directeur.
      </Alerte>
      <div className={layout.end}>
        <Bouton variant="secondary" label="Annuler" onPress={onDone} />
        <Bouton type="submit" label="Ajouter le modèle" disabled={!valid || pending} />
      </div>
    </form>
  );
}
