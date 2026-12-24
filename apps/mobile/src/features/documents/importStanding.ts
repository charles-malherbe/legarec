import type { LetterImportRun } from '@legarec/contracts';
import type { Tone } from '../../ui/theme';

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;
/** Why an import failed, as the worker wrote its code: what to do next, never what MySendingBox answered. */
const FAILURES: Record<string, string> = {
  NO_PROVIDER_KEY:
    'La clé de production de MySendingBox n’est pas saisie : le Directeur ou le Développeur l’ajoute dans Paramètres techniques › Secrets, puis relancez l’import.',
  PROVIDER_KEY_REFUSED:
    'MySendingBox a refusé la clé de production : le Directeur ou le Développeur la vérifie dans Paramètres techniques › Secrets, puis relancez l’import.',
  PROVIDER_BUSY: 'MySendingBox reçoit trop de demandes : relancez l’import dans quelques minutes. Les courriers déjà lus restent.',
};
/** Where the last import stands. */
export function standing(run: LetterImportRun): { tone: Tone; title: string; text: string } {
  if (run.state === 'ASKED' || run.state === 'RUNNING')
    return {
      tone: 'info',
      title: 'Import en cours',
      text: `Courriers envoyés depuis le ${run.since}, demandé le ${run.askedAt} : ${
        run.state === 'ASKED' ? 'MySendingBox est lu dans un instant.' : `${plural(run.read, 'courrier lu', 'courriers lus')} pour l’instant.`
      }`,
    };
  if (run.state === 'STALLED')
    return {
      tone: 'warning',
      title: 'L’import ne s’est pas terminé',
      text: `Demandé le ${run.askedAt}, il s’est arrêté en route : relancez-le. Les courriers déjà lus restent.`,
    };
  if (run.state === 'FAILED')
    return {
      tone: 'danger',
      title: `L’import du ${run.askedAt} n’a pas abouti`,
      text: FAILURES[run.failure ?? ''] ?? 'MySendingBox n’a pas répondu comme prévu : relancez l’import plus tard. Les courriers déjà lus restent.',
    };
  const earlier = run.earlier
    ? ` ${plural(run.earlier, 'courrier qui attendait a rejoint son dossier', 'courriers qui attendaient ont rejoint leur dossier')}.`
    : '';
  const read = `${plural(run.read, 'courrier lu', 'courriers lus')} depuis le ${run.since}`;
  const text =
    run.read === 0
      ? `aucun courrier envoyé par MySendingBox en dehors de Legarec depuis le ${run.since}.`
      : run.added === 0
        ? `${read}, ${run.read > 1 ? 'tous déjà' : 'déjà'} dans Legarec.`
        : `${read}, dont ${plural(run.added, 'nouveau', 'nouveaux')} : ${plural(run.matched, 'rattaché seul à son dossier', 'rattachés seuls à leur dossier')}, ${run.added - run.matched} à rattacher ci-dessous.`;
  return { tone: 'success', title: 'Dernier import', text: `Le ${run.finishedAt ?? run.askedAt} : ${text}${earlier}` };
}
