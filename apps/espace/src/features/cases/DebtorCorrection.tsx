import { caseLabel, companyName, DEBTOR_KIND_LABELS, debtorCorrection, debtorDetails, siretText, type CaseDetail } from '@legarec/contracts';
import { Bouton, Champ, ChampAdresse, FenetreModale, FicheSirene, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useId, useRef, useState } from 'react';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';
import { focusFirstError, useUnsaved } from '../../shared/unsaved';
import css from './DebtorCorrection.module.css';

type Kind = keyof typeof DEBTOR_KIND_LABELS;
type Details = NonNullable<CaseDetail['correctable']>['details'];

const DETAIL_LABELS: Record<keyof Details, string> = {
  siret: 'SIRET',
  address: 'Adresse',
  postalCode: 'Code postal',
  city: 'Ville',
  contactName: 'Interlocuteur',
  contactTitle: 'Fonction',
};

/**
 * « Modifier le débiteur » (06/12/2026), for the Director and the Collection manager, from a case they act on. The name and
 * the kind change in all the cases of the debtor, for all the creditors (question 138); the SIRET, the address and the person
 * to speak to are those of this case: two groups since 30/12/2026, in a window over the case. Confirmed first, with what
 * changes. A debtor with a SIREN is never an individual.
 */
export function DebtorCorrection({ data, onClose }: { data: CaseDetail; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const known = data.correctable!;
  const [name, setName] = useState(known.name);
  const [kind, setKind] = useState<Kind>(known.kind);
  const [details, setDetails] = useState<Details>({ ...known.details, siret: siretText(known.details.siret) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const bare = (value: string) => value.replace(/\s/gu, '');
  const dirty =
    name.trim() !== known.name ||
    kind !== known.kind ||
    (Object.keys(DETAIL_LABELS) as (keyof Details)[]).some((key) =>
      key === 'siret' ? kind !== 'INDIVIDUAL' && bare(details.siret) !== bare(known.details.siret) : details[key].trim() !== known.details[key],
    );
  const leave = useUnsaved(dirty);
  const kinds = (Object.keys(DEBTOR_KIND_LABELS) as Kind[]).filter((option) => !known.hasSiren || option !== 'INDIVIDUAL');
  const individual = kind === 'INDIVIDUAL';
  const set = (key: keyof Details) => (value: string) => setDetails((current) => ({ ...current, [key]: value }));

  const submit = () => {
    const identity = debtorCorrection.safeParse({ kind, name, seen: known.name });
    const place = debtorDetails.safeParse({ ...details, siret: individual ? '' : details.siret });
    const found = [...(identity.success ? [] : identity.error.issues), ...(place.success ? [] : place.error.issues)];
    // A company is known by its SIRET (06/12/2026).
    const missing = !individual && place.success && place.data.siret === '' ? { siret: 'Indiquez le SIRET (14 chiffres).' } : ({} as Record<string, string>);
    if (found.length || Object.keys(missing).length || !identity.success || !place.success) {
      setErrors({ ...Object.fromEntries(found.map((issue) => [String(issue.path[0]), issue.message])), ...missing });
      return focusFirstError(form);
    }
    setErrors({});
    const renamed = identity.data.name !== known.name || identity.data.kind !== known.kind;
    const moved = (Object.keys(DETAIL_LABELS) as (keyof Details)[]).filter(
      (key) => (key === 'siret' ? place.data.siret.replace(/\s/gu, '') : place.data[key].trim()) !== known.details[key],
    );
    if (!renamed && moved.length === 0) return onClose();
    confirm({
      title: 'Modifier le débiteur ?',
      body: renamed
        ? 'Le nom et le type changent dans tous les dossiers de ce débiteur, chez tous les créanciers ; le SIRET, l’adresse et l’interlocuteur, dans ce dossier. La modification est notée dans le journal d’audit.'
        : 'Le SIRET, l’adresse et l’interlocuteur changent dans ce dossier. La modification est notée dans le journal d’audit.',
      confirmLabel: 'Modifier le débiteur',
      details: [
        ...(renamed
          ? [
              { k: 'Ancien nom', v: known.name },
              { k: 'Nouveau nom', v: identity.data.name },
              { k: 'Type', v: DEBTOR_KIND_LABELS[identity.data.kind] },
            ]
          : []),
        ...moved.map((key) => ({ k: DETAIL_LABELS[key], v: (key === 'siret' ? siretText(place.data.siret) : place.data[key].trim()) || '—' })),
      ],
      onConfirm: async () => {
        try {
          if (renamed) await change(`/cases/${data.id}/debtor`, { method: 'PUT', body: identity.data });
          if (moved.length) await change(`/cases/${data.id}/debtor-details`, { method: 'PUT', body: place.data });
        } catch (error) {
          if (error instanceof ApiError && error.status === 422) {
            setErrors({ siret: 'Ce SIRET n’appartient pas à l’entreprise du débiteur (son SIREN est déjà connu).' });
            return focusFirstError(form);
          }
          if (!(error instanceof ApiError) || error.status !== 409) throw error;
          return toast({ message: 'Le débiteur vient d’être modifié : vérifiez son nom avant de le modifier.', tone: 'danger' });
        }
        toast({ message: 'Débiteur modifié.' });
        onClose();
      },
    });
  };
  const close = () => leave(onClose);
  return (
    <FenetreModale
      open
      size="page"
      icon="edit"
      title="Modifier le débiteur"
      description={`${companyName(known.name)} · ${caseLabel(data.identifier, `dossier ${data.reference}`)}`}
      onClose={close}
    >
      <form
        ref={form}
        className={layout.stack}
        noValidate
        autoComplete="off"
        aria-label="Modifier le débiteur"
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty) submit();
        }}
      >
        <section className={css.group} aria-labelledby={`${id}-all`}>
          <h3 id={`${id}-all`} className={css.heading}>
            Dans tous ses dossiers
          </h3>
          <p className={css.note}>Le nom et le type changent chez tous les créanciers.</p>
          <div className={layout.form}>
            <Champ label="Nom du débiteur" required autocomplete="off" value={name} error={errors.name} onChange={setName} />
            <Champ
              label="Type de débiteur"
              type="select"
              value={kind}
              error={errors.kind}
              options={kinds.map((option) => ({ value: option, label: DEBTOR_KIND_LABELS[option] }))}
              onChange={(value) => setKind(value as Kind)}
            />
          </div>
        </section>
        <section className={css.group} aria-labelledby={`${id}-one`}>
          <h3 id={`${id}-one`} className={css.heading}>
            Dans ce dossier seulement
          </h3>
          <div className={layout.form}>
            {!individual && <Champ label="SIRET" required mask="siret" value={details.siret} error={errors.siret} onChange={set('siret')} />}
            {!individual && (
              <div className={css.wide}>
                <FicheSirene
                  number={details.siret}
                  intro="Le répertoire Sirene de l’Insee donne le SIRET et l’adresse du siège."
                  useLabel="Reprendre le siège"
                  onUse={(record) =>
                    setDetails((current) => ({
                      ...current,
                      siret: siretText(record.siret),
                      address: record.line,
                      postalCode: record.postalCode,
                      city: record.city,
                    }))
                  }
                />
              </div>
            )}
            <ChampAdresse
              required
              value={{ address: details.address, postalCode: details.postalCode, city: details.city }}
              errors={{ address: errors.address, postalCode: errors.postalCode, city: errors.city }}
              onChange={(next) => setDetails((current) => ({ ...current, ...next }))}
            />
          </div>
          <div className={layout.form}>
            <Champ label="Interlocuteur" optional autocomplete="off" value={details.contactName} error={errors.contactName} onChange={set('contactName')} />
            <Champ label="Fonction" optional autocomplete="off" value={details.contactTitle} error={errors.contactTitle} onChange={set('contactTitle')} />
          </div>
        </section>
        <div className={css.foot}>
          <span role="status">{dirty ? '' : 'Aucune modification à enregistrer.'}</span>
          <span className={layout.inline}>
            <Bouton variant="secondary" label="Annuler" onPress={close} />
            <Bouton type="submit" label="Modifier le débiteur" disabled={!dirty} />
          </span>
        </div>
      </form>
    </FenetreModale>
  );
}
