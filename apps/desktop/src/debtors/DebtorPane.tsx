import { BODACC_LEVELS, CASE_GAP_LABELS, caseDetail, caseLabel, companyName, formatCents, fullName, type CaseListItem } from '@legarec/contracts';
import { api } from '@legarec/espace/src/app/api';
import { startCall } from '@legarec/platform';
import { Bouton, SuggestionIA, TexteIdentifiants, useDebouncedValue, useToast } from '@legarec/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { use, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { native } from '../native/bridge';
import { PaneSlot } from '../frame/pane';
import css from './DebtorPane.module.css';

/** A case read is noted in its history: the arrows that go through the list read none, the one stopped on is read. */
const SETTLED_MS = 400;

/**
 * The debtor chosen, beside the list (mock-up). The list already says nearly everything; the case itself, whose reading is
 * noted, is only read for the one a person has chosen: its last exchange and its phone number.
 */
export function DebtorPane({ row, name, chosen, onClose }: { row: CaseListItem; name: string; chosen: boolean; onClose?: () => void }) {
  const slot = use(PaneSlot);
  const navigate = useNavigate();
  const client = useQueryClient();
  const toast = useToast();
  const [settled] = useDebouncedValue(row.id, SETTLED_MS);
  const [dialling, setDialling] = useState(false);
  const path = `/cases/${row.id}`;
  const query = { queryKey: [path], queryFn: () => api(caseDetail, path) };
  const { data } = useQuery({ ...query, enabled: chosen && settled === row.id });
  const last = data?.exchanges[0];
  const call = async () => {
    setDialling(true);
    try {
      const { phone, name: contact } = (await client.ensureQueryData(query)).mainContact;
      if (phone)
        startCall(phone, { caseId: row.id, name: contact || name, company: name, reference: row.reference, siret: row.identifier, creditor: row.creditor });
      else toast({ message: 'Ce dossier n’a pas de numéro de téléphone.', tone: 'info' });
    } catch {
      toast({ message: 'Le numéro n’a pas pu être lu. Réessayez.', tone: 'danger' });
    } finally {
      setDialling(false);
    }
  };
  if (!slot) return null;
  return createPortal(
    <aside aria-label="Dossier sélectionné" className={css.root}>
      <div className={css.head}>
        <div className={css.title}>
          <h2>{name}</h2>
          <span className={css.soft}>
            <TexteIdentifiants text={caseLabel(row.identifier, row.reference)} />
          </span>
          {caseLabel(row.identifier, '') === '' && <span className={css.soft}>{row.identifier}</span>}
        </div>
        <Bouton
          variant="secondary"
          size="sm"
          icon="external"
          iconOnly
          label="Ouvrir le dossier dans sa propre fenêtre"
          onPress={() => native.openCase(row.id)}
        />
        {onClose && <Bouton variant="secondary" size="sm" icon="x" iconOnly label="Revenir au créancier" onPress={onClose} />}
      </div>
      <div className={css.amounts}>
        <div>
          <span className={css.soft}>Montant dû</span>
          <strong className={css.amount}>{formatCents(row.amount, { decimals: 'never' })}</strong>
        </div>
        <div>
          <span className={css.soft}>Retard</span>
          <strong className={css.late}>{row.daysLate ? `${row.daysLate} j` : '—'}</strong>
        </div>
      </div>
      <div className={css.actions}>
        <Bouton size="sm" full label="Appeler" loading={dialling} disabled={!row.canAct} onPress={() => void call()} />
        <Bouton
          size="sm"
          full
          variant="secondary"
          label="Relancer"
          disabled={!row.canAct}
          onPress={() => void navigate(`/debiteurs/${row.id}`, { state: { panel: 'reminder' } })}
        />
      </div>
      <dl className={css.facts}>
        <dt>Statut</dt>
        <dd>{row.statusLabel}</dd>
        <dt>Créancier</dt>
        <dd>{companyName(row.creditor)}</dd>
        <dt>Factures</dt>
        <dd>{row.invoicesLabel}</dd>
        <dt>Gestionnaire</dt>
        <dd>{row.officer ? fullName(row.officer) : 'À attribuer'}</dd>
        {row.bodaccLevel && (
          <>
            <dt>Score de risque</dt>
            <dd>{BODACC_LEVELS[row.bodaccLevel]}</dd>
          </>
        )}
        {row.missing.length > 0 && (
          <>
            <dt>À compléter</dt>
            <dd>{row.missing.map((gap) => CASE_GAP_LABELS[gap]).join(', ')}</dd>
          </>
        )}
      </dl>
      <section>
        <h3>Prochaine action</h3>
        <p>
          {row.nextAction || 'Aucune'} {row.nextDate && <span className={css.soft}>· {row.nextDate}</span>}
        </p>
      </section>
      {last && (
        <section>
          <h3>Dernier échange</h3>
          <p>
            <TexteIdentifiants text={last.text || last.title} /> <span className={css.soft}>· {last.when}</span>
          </p>
        </section>
      )}
      {/* What the AI wrote about the case, to read before a call: asked again or reported from the case itself. */}
      {data?.aiSummary && (
        <SuggestionIA
          title="Synthèse du dossier"
          subtitle={`Mise à jour ${data.aiSummary.updated}`}
          facts={data.aiSummary.lines}
          factWeight="regular"
          note="Rédigé par l’IA, à vérifier avant de s’y fier."
        />
      )}
      <div className={css.open}>
        <Bouton size="sm" full variant="secondary" icon="arrow-right" label="Ouvrir le dossier" href={`/debiteurs/${row.id}`} />
      </div>
    </aside>,
    slot,
  );
}
