import type { gdprErasureBlocker } from '@legarec/contracts';
import type { z } from 'zod';

export type Blocker = z.infer<typeof gdprErasureBlocker>;
/** Why an erasure must wait (article 17.3 of the RGPD), as the API says it. */
export const ERASURE_BLOCKERS: Record<Blocker, string> = {
  OPEN_CASE: 'Un dossier de ce débiteur est encore ouvert. L’effacement sera possible une fois tous ses dossiers clos : soldés ou irrécouvrables.',
  PAYMENT_PENDING: 'Un paiement de ce débiteur n’est pas encore encaissé. Attendez qu’il soit définitif.',
  NOT_REMITTED: 'Un paiement n’a pas encore été reversé au créancier. Faites d’abord le reversement.',
  REQUEST_CLOSED: 'La demande est déjà close.',
};
export const ERASED = 'Nom, adresses, téléphones, e-mails, messages, pièces, relances prévues et historique des échanges';
export const KEPT = 'Quittances, factures, paiements, reversements et échéanciers signés, avec leur seule trace dans l’historique, sans nom';
