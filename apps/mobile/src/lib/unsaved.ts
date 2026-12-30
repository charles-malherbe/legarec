import { useNavigation, usePreventRemove } from 'expo-router';
import { useConfirm } from '../ui/feedback';

/** The question asked before what is typed and not recorded is left (30/12/2026). */
export const LEAVE = {
  tone: 'danger',
  title: 'Quitter sans enregistrer ?',
  body: 'Vos modifications ne sont pas enregistrées : elles seront perdues.',
  confirmLabel: 'Quitter sans enregistrer',
  cancelLabel: 'Continuer la saisie',
} as const;

/** The back button or gesture of the phone asks first while a page holds something not recorded. */
export function useUnsaved(dirty: boolean) {
  const confirm = useConfirm();
  const navigation = useNavigation();
  usePreventRemove(dirty, ({ data }) => confirm({ ...LEAVE, onConfirm: () => navigation.dispatch(data.action) }));
}
