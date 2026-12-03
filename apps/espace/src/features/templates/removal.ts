/**
 * What removing a template asks (the list and its page): one added by the firm, or a billing template of the catalogue,
 * which Facturation › Créer depuis un modèle stops offering (03/12/2026).
 */
export const removal = (
  item: { name: string; channel: string; custom: boolean },
  send: () => Promise<unknown>,
  toast: (options: { message: string }) => void,
  after?: () => void,
) => ({
  tone: 'danger' as const,
  title: `Supprimer le modèle « ${item.name} » ?`,
  body: `Il disparaît de la liste${item.custom ? '' : ' et n’est plus proposé dans Facturation, « Créer depuis un modèle »'} et ne peut plus être utilisé. Ses versions restent conservées dans l’historique ; une version en attente de validation est annulée.`,
  confirmLabel: 'Supprimer le modèle',
  details: [
    { k: 'Modèle', v: item.name },
    { k: 'Canal', v: item.channel },
  ],
  onConfirm: async () => {
    await send();
    toast({ message: 'Modèle supprimé.' });
    after?.();
  },
});
