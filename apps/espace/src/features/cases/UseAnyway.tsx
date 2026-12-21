import { emailText, type CaseDetail } from '@legarec/contracts';
import { Bouton, useToast } from '@legarec/ui';
import { useChange } from '../../app/data';

/**
 * « Utiliser quand même » (13/12/2026): an address Hunter.io had called invalid, back in the automatic sendings; said in the
 * history. The service is gone (19/12/2026), the addresses it set aside are not put back by themselves.
 */
export function UseAnyway({ caseId, address }: { caseId: string; address: CaseDetail['invalidEmails'][number] }) {
  const change = useChange();
  const toast = useToast();
  const path = `/cases/${caseId}/coordinates/${address.id}`;
  const restore = async () => {
    try {
      await change(path, { method: 'PUT', body: { status: 'UNVERIFIED' } });
    } catch {
      return toast({ message: 'L’adresse n’a pas pu être remise en service : réessayez.', tone: 'danger' });
    }
    toast({
      message: 'Adresse remise en service : les envois automatiques peuvent de nouveau l’utiliser.',
      undo: () =>
        void change(path, { method: 'PUT', body: { status: 'INVALID' } }).catch(() => toast({ message: 'L’annulation n’a pas abouti.', tone: 'danger' })),
    });
  };
  return (
    <Bouton
      variant="ghost"
      size="xs"
      label="Utiliser quand même"
      ariaLabel={`Utiliser quand même ${emailText(address.value)}`}
      onPress={() => void restore()}
    />
  );
}
