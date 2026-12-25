import { companyName, type plansData } from '@legarec/contracts';
import { AffichageCompact, Avis, Badge, Bouton, Carte, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { use, useState } from 'react';
import { Link } from 'react-router';
import type { z } from 'zod';
import { useChange } from '../../app/data';

type Data = z.infer<typeof plansData>;
type Request = Data['requests'][number];

/** At most this many are shown at once, the others on a click. */
const SHOWN = 5;

/**
 * « Demandes à valider », above the filters, which do not touch it (22/12/2026): the plans beyond the months of the mandate,
 * for the Responsable, and those asked by the debtors. What the person can answer comes first.
 */
export function PlanRequests({ data, onPropose }: { data: Data; onPropose: (caseId: string) => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const compact = use(AffichageCompact);
  const [all, setAll] = useState(false);
  const answers = (request: Request) => !request.decision && (request.kind === 'DEBTOR' ? request.canAct : data.canValidate);
  const waiting = data.requests.filter((request) => !request.decision).length;
  const sorted = [...data.requests].sort((a, b) => Number(answers(b)) - Number(answers(a)));
  const shown = all ? sorted : sorted.slice(0, SHOWN);
  const decide = (request: Request, decision: 'APPROVED' | 'REFUSED') => {
    const ok = decision === 'APPROVED';
    confirm({
      tone: ok ? 'primary' : 'danger',
      title: `${ok ? 'Valider' : 'Refuser'} l’échéancier de ${companyName(request.debtor)} ?`,
      body: ok
        ? 'Le plan est proposé au débiteur, qui le signe dans son espace de paiement (« Signer l’échéancier ») avec un code reçu par SMS ou par e-mail ; les relances automatiques sont suspendues tant qu’il est respecté.'
        : 'Le gestionnaire est prévenu et les relances reprennent selon le scénario du créancier.',
      confirmLabel: ok ? 'Valider l’échéancier' : 'Refuser la demande',
      reasonLabel: ok ? undefined : 'Motif du refus',
      reasonPlaceholder: 'Ex. : capacité de remboursement insuffisante, accord créancier refusé…',
      details: [
        { k: 'Débiteur', v: companyName(request.debtor) },
        { k: 'Créancier', v: companyName(request.creditor) },
        { k: 'Plan', v: request.plan },
        { k: 'Origine', v: request.origin },
      ],
      onConfirm: async (reason) => {
        await change(`/payment-plans/requests/${request.id}`, { method: 'PUT', body: { decision, reason, version: request.version } });
        toast({
          message: ok
            ? `Échéancier de ${companyName(request.debtor)} validé et proposé au débiteur.`
            : `Demande de ${companyName(request.debtor)} refusée, le gestionnaire est prévenu.`,
        });
      },
    });
  };
  if (!data.requests.length) return null;
  const list = (
    <>
      <ul className={layout.list}>
        {shown.map((request) => (
          <li key={request.id} style={{ flexWrap: 'wrap' }}>
            <span className={`${layout.text} ${layout.grow}`}>
              <span>
                <Link to={`/debiteurs/${request.caseId}`} className={layout.strong}>
                  {companyName(request.debtor)}
                </Link>{' '}
                <span className={layout.muted}>· {companyName(request.creditor)}</span>
              </span>
              <span>{request.plan}</span>
              <span className={layout.hint}>{request.origin}</span>
            </span>
            <Badge label={request.flag} tone={request.tone} />
            <Answer request={request} canValidate={data.canValidate} onDecide={decide} onPropose={onPropose} />
          </li>
        ))}
      </ul>
      {sorted.length > SHOWN && (
        <div className={layout.end} style={{ padding: 'var(--sp-3) var(--sp-5)' }}>
          <Bouton
            variant="ghost"
            size="sm"
            expanded={all}
            label={all ? 'Réduire la liste' : `Voir les ${sorted.length - SHOWN} autres`}
            onPress={() => setAll(!all)}
          />
        </div>
      )}
    </>
  );
  if (compact)
    return (
      <Avis
        title={waiting ? `${waiting} demande${waiting > 1 ? 's' : ''} à valider` : 'Demandes à valider'}
        text={[...new Set(sorted.map((request) => companyName(request.debtor)))].slice(0, SHOWN).join(', ')}
        actionLabel="Voir les demandes"
      >
        {list}
      </Avis>
    );
  return (
    <Carte title="Demandes à valider" badge={waiting ? `${waiting} en attente` : undefined} badgeTone="warning" padding="none">
      {list}
    </Carte>
  );
}

/** What the person may answer to a request, or whom it waits for. */
function Answer({
  request,
  canValidate,
  onDecide,
  onPropose,
}: {
  request: Request;
  canValidate: boolean;
  onDecide: (request: Request, decision: 'APPROVED' | 'REFUSED') => void;
  onPropose: (caseId: string) => void;
}) {
  const debtor = companyName(request.debtor);
  // A request of a debtor is never refused: it stays until a plan is proposed (question 501).
  if (request.kind === 'DEBTOR')
    return request.canAct ? (
      <Bouton size="sm" label="Proposer un échéancier" ariaLabel={`Proposer un échéancier à ${debtor}`} onPress={() => onPropose(request.caseId)} />
    ) : (
      <span className={layout.muted}>En attente du gestionnaire</span>
    );
  if (request.decision)
    return (
      <span role="status" className={request.decision === 'APPROVED' ? layout.success : layout.danger}>
        {request.decision === 'APPROVED' ? 'Validé · plan proposé au débiteur' : 'Refusé · le gestionnaire est prévenu'}
      </span>
    );
  if (!canValidate) return <span className={layout.muted}>En attente du Responsable</span>;
  return (
    <span className={layout.inline}>
      <Bouton variant="secondary" size="sm" label="Refuser" ariaLabel={`Refuser l’échéancier de ${debtor}`} onPress={() => onDecide(request, 'REFUSED')} />
      <Bouton size="sm" label="Valider" ariaLabel={`Valider l’échéancier de ${debtor}`} onPress={() => onDecide(request, 'APPROVED')} />
    </span>
  );
}
