import type { MailboxProblem } from '@legarec/contracts';
import { ApiError } from '../../app/api';

/**
 * What OVH refused, said in French with what to do (10/12/2026). `removing`: it was the removal of the mailbox that OVH
 * refused; otherwise its creation or its new password.
 */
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
  ADDRESS_TAKEN: 'Cette adresse existe déjà : choisissez-en une autre.',
  HOLDER_HAS_MAILBOX: 'Ce collaborateur a déjà une boîte : une seule boîte nominative par collaborateur.',
  HOLDER_HAS_REQUEST: 'Une demande de boîte est déjà ouverte pour ce collaborateur : créez la boîte depuis « Demandes de boîte ».',
  ADDRESS_OF_MEMBER: 'Cette adresse est celle d’un collaborateur : choisissez-le dans « Collaborateur ».',
  REQUEST_GONE: 'Cette demande a déjà été traitée ou refusée. La liste est mise à jour.',
  HOLDER_ACTIVE: 'Le collaborateur de cette boîte est encore actif ou invité : désactivez d’abord son compte dans Équipe.',
  MAILBOX_REMOVING: 'La suppression de cette boîte est en cours chez OVH : elle ne se modifie plus.',
  CHANGED: 'La boîte a changé entre-temps (redirection pas encore créée chez OVH, par exemple). La liste est mise à jour : réessayez.',
};

/**
 * Each refusal of the API to the card of the mailboxes, as a sentence; null when it is not one (the confirmation then says
 * that nothing was recorded).
 */
export function refusalText(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Le serveur ne répond pas. Vérifiez la connexion puis réessayez.';
  const body = (error.body ?? {}) as { code?: string; fields?: string[] };
  switch (error.status) {
    case 409:
      return CONFLICTS[body.code ?? ''] ?? CONFLICTS.CHANGED!;
    case 422:
      if (body.fields?.includes('address')) return 'L’adresse saisie ne correspond pas à celle de la boîte.';
      if (body.fields?.includes('sizeMb')) return 'Cette taille n’est pas proposée.';
      if (body.fields?.includes('local')) return 'Adresse invalide : lettres minuscules, chiffres, point ou tiret, sans adresse réservée.';
      if (body.fields?.includes('text')) return 'Le texte de la réponse automatique est vide.';
      return 'Une valeur saisie n’est pas acceptée : vérifiez l’adresse, la destination ou la taille.';
    case 403:
      return body.code === 'PROOF_REQUIRED'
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
