import { callCampaigns, DAY_CALLS, formatCents, newCallCampaign, parseCents, type CallCampaign } from '@legarec/contracts';
import { ApiError } from '../../app/api';
import { Alerte, Bouton, Champ, ChampChoix, ChampNombre, EtatListe, FenetreModale, Icone, Information, useToast, BoutonLibre } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { z } from 'zod';
import { useApi, useChange } from '../../app/data';

/** Who a campaign gathers, in words: « 60 jours de retard ou plus · 5 000 € dus ou plus · Matériaux Delta ». */
export const campaignRule = (item: Pick<CallCampaign, 'minDaysLate' | 'minAmount' | 'creditor' | 'creditorId'>) =>
  [
    `${item.minDaysLate.toLocaleString('fr-FR')} jours de retard ou plus`,
    item.minAmount === null ? null : `${formatCents(item.minAmount, { decimals: 'never' })} dus ou plus`,
    item.creditorId === null ? 'tous les créanciers' : (item.creditor ?? 'un seul créancier'),
  ]
    .filter(Boolean)
    .join(' · ');

/**
 * « Changer de campagne » (question 242): the calls of the day, or a campaign of calls, whose cases follow them in the
 * queue, in a window over the page (20/12/2026): a choice closes it, and the call under way stays where it was. The Director and the Responsable du recouvrement create and archive the campaigns; everyone who calls chooses.
 */
export function CampaignPanel({ current, onChoose, onClose }: { current: string | null; onChoose: (id: string | null) => void; onClose: () => void }) {
  const { data, isPending, error, refetch } = useApi(callCampaigns, '/calls/campaigns');
  const change = useChange();
  const toast = useToast();
  const [creating, setCreating] = useState(false);

  const archive = async (item: CallCampaign) => {
    try {
      await change(`/calls/campaigns/${item.id}`, { method: 'PUT', body: { archived: true } });
    } catch {
      toast({ message: 'La campagne n’a pas pu être archivée. Réessayez.', tone: 'danger' });
      return;
    }
    if (current === item.id) onChoose(null);
    toast({
      message: `Campagne « ${item.name} » archivée : elle n’est plus proposée.`,
      undo: () => void change(`/calls/campaigns/${item.id}`, { method: 'PUT', body: { archived: false } }).catch(() => undefined),
    });
  };

  return (
    <FenetreModale
      open
      size="form"
      title="Changer de campagne"
      description="Les dossiers de la campagne suivent, dans la file, les appels du jour."
      onClose={onClose}
    >
      {isPending ? (
        <EtatListe kind="loading" compact />
      ) : error || !data ? (
        <EtatListe kind="error" compact onAction={() => void refetch()} />
      ) : (
        <div className={layout.stack}>
          <ul className={layout.list} aria-label="Campagnes d’appels">
            <li>
              <BoutonLibre className={layout.rowButton} aria-pressed={current === null} onClick={() => onChoose(null)}>
                <span className={layout.text}>
                  <strong>{DAY_CALLS}</strong>
                  <span className={layout.hint}>Appels manqués, appels prévus dans l’agenda, promesses non tenues et appels du jour, sans campagne.</span>
                </span>
                {current === null && <Chosen />}
              </BoutonLibre>
            </li>
            {data.campaigns.map((item) => (
              <li key={item.id} className={layout.between}>
                <BoutonLibre className={`${layout.rowButton} ${layout.grow}`} aria-pressed={current === item.id} onClick={() => onChoose(item.id)}>
                  <span className={layout.text}>
                    <strong>{item.name}</strong>
                    <span className={layout.hint}>{campaignRule(item)}</span>
                    <span className={layout.muted}>
                      Créée par {item.author} le {item.created}
                    </span>
                  </span>
                  {current === item.id && <Chosen />}
                </BoutonLibre>
                {data.canManage && (
                  <Bouton label={`Archiver la campagne ${item.name}`} icon="box" iconOnly variant="ghost" size="xs" onPress={() => void archive(item)} />
                )}
              </li>
            ))}
          </ul>
          {data.campaigns.length === 0 && (
            <p className={layout.hint}>
              {data.canManage
                ? 'Aucune campagne pour l’instant : créez la première ci-dessous.'
                : 'Aucune campagne pour l’instant : le Directeur ou le Responsable du recouvrement les crée.'}
            </p>
          )}
          {data.canManage &&
            (creating ? (
              <NewCampaign
                creditors={data.creditors}
                onCancel={() => setCreating(false)}
                onCreated={(id) => {
                  setCreating(false);
                  onChoose(id);
                }}
              />
            ) : (
              <Bouton label="Nouvelle campagne" variant="secondary" size="sm" onPress={() => setCreating(true)} layout={{ alignSelf: 'flex-start' }} />
            ))}
        </div>
      )}
    </FenetreModale>
  );
}

/** The campaign chosen, already said by `aria-pressed`. */
const Chosen = () => <Icone icon="check" size={18} color="var(--marine-text)" layout={{ marginLeft: 'auto' }} />;

function NewCampaign({ creditors, onCancel, onCreated }: { creditors: { id: string; name: string }[]; onCancel: () => void; onCreated: (id: string) => void }) {
  const change = useChange();
  const [name, setName] = useState('');
  const [days, setDays] = useState('60');
  const [amount, setAmount] = useState('');
  const [creditor, setCreditor] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const typed = amount.trim() === '' ? null : parseCents(amount);
    const found: Record<string, string> = {};
    if (typed !== null && typed <= 0) found.minAmount = 'Indiquez un montant positif.';
    if (amount.trim() !== '' && typed === null) found.minAmount = 'Montant incorrect : écrivez par exemple 5 000 ou 1 250.50.';
    const parsed = newCallCampaign.safeParse({
      name,
      minDaysLate: /^\d+$/u.test(days.trim()) ? Number(days.trim()) : Number.NaN,
      minAmount: typed,
      creditorId: creditor === '' ? null : creditor,
    });
    if (!parsed.success)
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0]);
        found[field] ??= field === 'minDaysLate' && /^\d+$/u.test(days.trim()) === false ? 'Indiquez un nombre de jours.' : issue.message;
      }
    setErrors(found);
    if (Object.keys(found).length > 0 || !parsed.success) return;
    setSaving(true);
    setFailure(null);
    try {
      const made = await change('/calls/campaigns', { body: parsed.data, schema: z.object({ id: z.string() }) });
      onCreated(made.id);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) setErrors({ name: 'Une campagne proposée porte déjà ce nom.' });
      else setFailure('La campagne n’a pas pu être créée. Réessayez.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={layout.stack}>
      <h3 className={layout.strong}>Nouvelle campagne</h3>
      <div className={layout.form}>
        <Champ label="Nom de la campagne" required maxLength={60} placeholder="Retards 60 j +" value={name} error={errors.name} onChange={setName} />
        <ChampNombre
          label="Retard minimal"
          help="Retard de la plus ancienne facture impayée du dossier."
          min={0}
          suffix="jours"
          required
          value={days}
          error={errors.minDaysLate}
          onChange={setDays}
        />
        <ChampNombre label="Montant dû minimal" kind="amount" min={0} suffix="€" optional value={amount} error={errors.minAmount} onChange={setAmount} />
        <ChampChoix
          label="Créancier"
          value={creditor}
          options={[{ value: '', label: 'Tous les créanciers' }, ...creditors.map((item) => ({ value: item.id, label: item.name }))]}
          error={errors.creditorId}
          onChange={setCreditor}
        />
      </div>
      <div className={layout.inline}>
        <span className={layout.hint}>Quels dossiers entrent dans la campagne ?</span>
        <Information title="Dossiers de la campagne">
          <p>
            Seuls les dossiers ouverts dont le premier courrier est parti y entrent, hors litige, contentieux, échéancier en cours et promesse de paiement à
            venir.
          </p>
          <p>Les plafonds d’appels et les procédures collectives s’appliquent comme pour le reste de la file.</p>
        </Information>
      </div>
      {failure && <Alerte tone="danger" text={failure} />}
      <div className={layout.inline}>
        <Bouton label="Créer la campagne" variant="primary" size="sm" loading={saving} onPress={() => void save()} />
        <Bouton label="Annuler" variant="secondary" size="sm" onPress={onCancel} />
      </div>
    </div>
  );
}
