import type { Mailbox, MailboxProblem } from '@legarec/contracts';
import { ApiError, OfflineError } from '../../lib/client';
import { RefusedError } from '../../lib/refusals';
import type { Tone } from '../../ui/theme';

export const CONNECTION: Record<Mailbox['connection'], { label: string; tone: Tone }> = {
  OK: { label: 'Connectée', tone: 'success' },
  PENDING: { label: 'En cours chez OVH', tone: 'info' },
  PASSWORD_NEEDED: { label: 'Mot de passe à mettre à jour', tone: 'warning' },
  ERROR: { label: 'Connexion impossible', tone: 'danger' },
  REMOVING: { label: 'Suppression en cours', tone: 'info' },
};
export const KIND = { MEMBER: 'Boîte nominative', FUNCTION: 'Adresse de fonction', SHARED: 'Boîte partagée' } as const;
export const size = (mb: number) => (mb >= 1000 ? `${(mb / 1000).toLocaleString('fr-FR')} Go` : `${mb} Mo`);
/** Share of the space used, warned from 80 %, alarmed from 95 %. */
export const used = (item: Mailbox) => (item.sizeMb ? Math.min(100, Math.round((item.usedMb / item.sizeMb) * 100)) : 0);
export const spaceTone = (share: number): Tone => (share >= 95 ? 'danger' : share >= 80 ? 'warning' : 'info');
/** Whether a mailbox needs someone: a refusal of OVH, a password to change, a connection, some space. */
export const troubled = (item: Mailbox) =>
  Boolean(item.problem) || Boolean(item.reading?.error) || item.connection === 'ERROR' || item.connection === 'PASSWORD_NEEDED' || used(item) >= 90;

/** What OVH refused, said with what to do, in the words of the web portal (mailboxMessages.ts). `removing`: the removal was refused. */
export function problemText(problem: MailboxProblem, removing: boolean): string {
  const retry = removing ? 'Relancez la suppression' : 'Supprimez cette ligne puis recréez la boîte';
  switch (problem) {
    case 'ADDRESS_EXISTS':
      return 'OVH a déjà une boîte à cette adresse. Elle est reprise ici au relevé de la nuit, avec un mot de passe à mettre à jour : changez alors son mot de passe.';
    case 'RIGHTS':
      return `OVH a refusé : la clé d’API n’a pas les droits sur les boîtes de legarec.fr, ou l’offre MX Plan n’accepte plus de boîte (quota atteint). Vérifiez la clé OVH dans Secrets et l’offre dans l’espace client OVH. ${retry} ensuite.`;
    case 'NOT_FOUND':
      return removing
        ? 'OVH ne connaît plus cette boîte. Relancez la suppression pour retirer la ligne.'
        : 'OVH ne connaît pas cette boîte. Supprimez cette ligne puis recréez la boîte.';
    case 'TOO_MANY':
      return `OVH limite le nombre de demandes. Attendez quelques minutes. ${retry}.`;
    case 'UNREACHABLE':
      return `OVH n’a pas répondu. Attendez quelques minutes. ${retry}.`;
    case 'REFUSED':
      return removing
        ? 'OVH a refusé la suppression. Relancez-la ; si le refus persiste, supprimez la boîte dans l’espace client OVH.'
        : 'OVH a refusé la demande (adresse ou taille non acceptée). Supprimez cette ligne puis recréez la boîte avec une autre adresse ou une autre taille.';
  }
}

const CONFLICTS: Record<string, string> = {
  REQUEST_GONE: 'Cette demande a déjà été traitée ou refusée. La liste est mise à jour.',
  HOLDER_ACTIVE: 'Le collaborateur de cette boîte est encore actif ou invité : désactivez d’abord son compte dans Équipe.',
  MAILBOX_REMOVING: 'La suppression de cette boîte est en cours chez OVH : elle ne se modifie plus.',
};
const MOVED = 'La boîte a changé entre-temps (redirection pas encore créée chez OVH, par exemple). La liste est mise à jour : réessayez.';
/** Each refusal of the API as a sentence; null when it is not one: the confirmation then says that nothing was recorded. */
function refusalText(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const { fields } = (error.body ?? {}) as { fields?: string[] };
  switch (error.status) {
    case 409:
      return CONFLICTS[error.code ?? ''] ?? MOVED;
    case 422:
      if (fields?.includes('address')) return 'L’adresse saisie ne correspond pas à celle de la boîte.';
      if (fields?.includes('text')) return 'Le texte de la réponse automatique est vide.';
      return 'Une valeur saisie n’est pas acceptée : vérifiez l’adresse, la destination ou la taille.';
    case 403:
      return error.code === 'PROOF_REQUIRED'
        ? 'Action non faite : votre identité n’a pas été confirmée.'
        : 'Votre rôle ne permet pas cette action (Directeur, ou Développeur avec la délégation technique ; jamais sur recouvrement@).';
    case 404:
      return 'Cette boîte ou cette demande n’existe plus : elle a déjà été traitée. La liste est mise à jour.';
    case 429:
      return 'Trop de demandes en peu de temps : attendez une minute puis réessayez.';
    default:
      return error.status >= 500 ? 'Erreur du serveur : rien n’a été enregistré. Réessayez dans un instant.' : null;
  }
}
/** Waits for a change of a mailbox; its refusal is said in the window that asked for it. */
export async function attempt<T>(change: Promise<T>): Promise<T> {
  try {
    return await change;
  } catch (error) {
    const text = error instanceof OfflineError ? null : refusalText(error);
    throw text ? new RefusedError(text) : error;
  }
}
