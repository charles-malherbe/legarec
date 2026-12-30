import { fullName } from '@legarec/contracts';
import css from './BandeauDelegation.module.css';
import { Icone } from './Icone';

export interface BandeauDelegationProps {
  directorName: string;
  kinds: string;
}

/** « Pour le compte du Directeur »: under the bar of the portal, or above the page alone in the desktop application. */
export function BandeauDelegation({ directorName, kinds }: BandeauDelegationProps) {
  return (
    <div role="status" className={css.root}>
      <Icone icon="users" size={16} />
      <strong>Pour le compte du Directeur</strong>
      <span>
        {fullName(directorName)} · délégation {kinds}. Vos deux noms sont notés dans l’historique.
      </span>
    </div>
  );
}
