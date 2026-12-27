import type { CaseDetail, ReminderChannel } from '@legarec/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatPhone } from '@legarec/contracts';
import { Sheet } from '../../ui/feedback';
import type { IconName } from '../../ui/icons';
import { Button, css, Icon, Row, Txt } from '../../ui/kit';
import { useColors } from '../../ui/theme';
import { PlanSheet } from '../plans/PlanSheet';
import { AddContactSheet, CreditorRequestSheet, DebtorSheet } from './ContactSheets';
import { PaymentSheet } from './PaymentSheet';
import { PaymentLinkSheet, PortalMessageSheet, ReminderSheet } from './SendSheets';
import { canHold, DisputeSheet, HoldSheet, NoteSheet } from './StateSheets';

export type Panel = 'payment' | 'reminder' | 'link' | 'plan' | 'note' | 'message' | 'contact' | 'creditor' | 'debtor' | 'hold' | 'dispute';
const PANELS = {
  payment: PaymentSheet,
  link: PaymentLinkSheet,
  note: NoteSheet,
  message: PortalMessageSheet,
  contact: AddContactSheet,
  creditor: CreditorRequestSheet,
  debtor: DebtorSheet,
  hold: HoldSheet,
  dispute: DisputeSheet,
};
/** The form asked for, over the case; one at a time. */
export function CasePanel(props: {
  data: CaseDetail;
  panel: Panel | null;
  /** The channel the window of a reminder opens on, when it was asked for from the agenda. */
  channel?: ReminderChannel;
  onClose: () => void;
  onPlanned: () => void;
}) {
  const { data, panel, channel, onClose, onPlanned } = props;
  if (!panel) return null;
  if (panel === 'plan') return <PlanSheet caseId={data.id} onClose={onClose} onDone={onPlanned} />;
  if (panel === 'reminder') return <ReminderSheet data={data} asked={channel} onClose={onClose} />;
  const Form = PANELS[panel];
  return <Form data={data} onClose={onClose} />;
}

/**
 * The bar of a case, which stays under the thumb whatever is read above it: the call, the payment and the reminder;
 * the others in a list. Their names alone, said whole to a screen reader.
 */
export function CaseBar(props: { data: CaseDetail; phone: string | undefined; dial: (phone: string) => void; open: (panel: Panel) => void }) {
  const { data, phone, dial, open } = props;
  const colors = useColors();
  const { bottom } = useSafeAreaInsets();
  const [listed, setListed] = useState(false);
  const others: [Panel, string, IconName][] = [
    ['link', 'Envoyer un lien de paiement', 'link'],
    ['plan', 'Proposer un échéancier', 'calendar'],
    ['note', 'Ajouter une note', 'note'],
    ['message', 'Répondre dans l’espace paiement', 'message'],
    ['contact', 'Ajouter un contact', 'user'],
    ['creditor', 'Demander au créancier', 'building'],
    ...(data.correctable ? ([['debtor', 'Modifier le débiteur', 'edit']] as [Panel, string, IconName][]) : []),
    ...(canHold(data) ? ([['hold', 'Suspendre à la demande du créancier', 'clock']] as [Panel, string, IconName][]) : []),
  ];
  return (
    <View style={[local.bar, { paddingBottom: bottom + 8, backgroundColor: colors.surface, borderTopColor: colors.border }]}>
      {!!phone && <Button compact label="Appeler" spoken={`Appeler le ${formatPhone(phone)}`} style={local.call} onPress={() => dial(phone)} />}
      <Button compact look="secondary" label="Paiement" spoken="Paiement : enregistrer un paiement" onPress={() => open('payment')} />
      <Button compact look="secondary" label="Relancer" spoken="Relancer : envoyer une relance" onPress={() => open('reminder')} />
      <Button compact look="secondary" label="Plus" spoken="Plus d’actions" onPress={() => setListed(true)} />
      {listed && (
        <Sheet title="Actions du dossier" onClose={() => setListed(false)}>
          <View>
            {others.map(([panel, label, icon], index) => (
              <Row
                key={panel}
                label={label}
                last={index === others.length - 1}
                onPress={() => {
                  setListed(false);
                  open(panel);
                }}
              >
                <View style={[css.wrap, { gap: 12 }]}>
                  <Icon name={icon} />
                  <Txt style={css.grow}>{label}</Txt>
                </View>
              </Row>
            ))}
          </View>
        </Sheet>
      )}
    </View>
  );
}

const local = StyleSheet.create({
  // Enlarged, or on a narrow phone, what does not fit goes to a second row rather than be cut.
  bar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 8, paddingHorizontal: 12, borderTopWidth: 1 },
  call: { flexGrow: 2 },
});
