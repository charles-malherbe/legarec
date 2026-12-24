import { companyName, type plansData } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import type { z } from 'zod';
import { useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Txt } from '../../ui/kit';
import { CaseName } from '../CaseName';
import { PlanSheet } from './PlanSheet';

type Data = z.infer<typeof plansData>;
type Request = Data['requests'][number];
const SHOWN = 5;

/** The plans beyond the months of the mandate, for the manager, and those asked by the debtors: what can be answered first. */
export function PlanRequests({ data }: { data: Data }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [all, setAll] = useState(false);
  const [proposing, setProposing] = useState<string | null>(null);
  const answers = (request: Request) => !request.decision && (request.kind === 'DEBTOR' ? request.canAct : data.canValidate);
  const waiting = data.requests.filter((request) => !request.decision).length;
  const sorted = [...data.requests].sort((a, b) => Number(answers(b)) - Number(answers(a)));
  if (!sorted.length) return null;
  const decide = (request: Request, ok: boolean) => {
    const debtor = companyName(request.debtor);
    confirm({
      tone: ok ? 'primary' : 'danger',
      title: `${ok ? 'Valider' : 'Refuser'} l’échéancier de ${debtor} ?`,
      body: ok
        ? 'Le plan est proposé au débiteur, qui le signe dans son espace de paiement (« Signer l’échéancier ») avec un code reçu par SMS ou par e-mail ; les relances automatiques sont suspendues tant qu’il est respecté.'
        : 'Le gestionnaire est prévenu et les relances reprennent selon le scénario du créancier.',
      confirmLabel: ok ? 'Valider l’échéancier' : 'Refuser la demande',
      reasonLabel: ok ? undefined : 'Motif du refus',
      reasonPlaceholder: 'Ex. : capacité de remboursement insuffisante, accord créancier refusé…',
      details: [
        { k: 'Débiteur', v: debtor },
        { k: 'Créancier', v: companyName(request.creditor) },
        { k: 'Plan', v: request.plan },
        { k: 'Origine', v: request.origin },
      ],
      onConfirm: async (reason) => {
        await change(`/payment-plans/requests/${request.id}`, {
          method: 'PUT',
          body: { decision: ok ? 'APPROVED' : 'REFUSED', reason, version: request.version },
        });
        toast({ message: ok ? `Échéancier de ${debtor} validé et proposé au débiteur.` : `Demande de ${debtor} refusée, le gestionnaire est prévenu.` });
      },
    });
  };
  return (
    <Card title="Demandes à valider" action={waiting ? <Badge label={`${waiting} en attente`} tone="warning" /> : undefined}>
      {(all ? sorted : sorted.slice(0, SHOWN)).map((request) => (
        <View key={request.id} style={{ gap: 6 }}>
          <CaseName caseId={request.caseId} name={request.debtor} text={companyName(request.creditor)} />
          <Txt>{request.plan}</Txt>
          <Txt kind="small">{request.origin}</Txt>
          <Badge label={request.flag} tone={request.tone} />
          <Answer request={request} canValidate={data.canValidate} onDecide={(ok) => decide(request, ok)} onPropose={() => setProposing(request.caseId)} />
        </View>
      ))}
      {sorted.length > SHOWN && (
        <Button look="link" label={all ? 'Réduire la liste' : `Voir les ${sorted.length - SHOWN} autres`} onPress={() => setAll(!all)} />
      )}
      {proposing && <PlanSheet caseId={proposing} onClose={() => setProposing(null)} />}
    </Card>
  );
}

/** What the person may answer to a request, or whom it waits for. A request of a debtor stays until a plan is proposed. */
function Answer({
  request,
  canValidate,
  onDecide,
  onPropose,
}: {
  request: Request;
  canValidate: boolean;
  onDecide: (ok: boolean) => void;
  onPropose: () => void;
}) {
  const debtor = companyName(request.debtor);
  if (request.kind === 'DEBTOR')
    return request.canAct ? (
      <Button label="Proposer un échéancier" spoken={`Proposer un échéancier à ${debtor}`} onPress={onPropose} />
    ) : (
      <Txt kind="small">En attente du gestionnaire</Txt>
    );
  if (request.decision)
    return (
      <Txt kind="label" color={request.decision === 'APPROVED' ? 'success-fg' : 'danger-fg'}>
        {request.decision === 'APPROVED' ? 'Validé · plan proposé au débiteur' : 'Refusé · le gestionnaire est prévenu'}
      </Txt>
    );
  if (!canValidate) return <Txt kind="small">En attente du Responsable</Txt>;
  return (
    <View style={css.wrap}>
      <Button label="Valider" spoken={`Valider l’échéancier de ${debtor}`} onPress={() => onDecide(true)} />
      <Button look="secondary" label="Refuser" spoken={`Refuser l’échéancier de ${debtor}`} onPress={() => onDecide(false)} />
    </View>
  );
}
