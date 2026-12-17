import { maintenanceMoment } from '@legarec/contracts';
import { onMaintenance, plannedMaintenance, type PlannedMaintenance } from '@legarec/platform';
import { useState, useSyncExternalStore } from 'react';
import { Alerte } from './Alerte';
import type { LayoutProps } from './types';

/** « Legarec sera indisponible le 18/12/2026 à partir de 22 h 00, retour prévu le 19/12/2026 à 06 h 00. » */
export function maintenanceNotice(planned: PlannedMaintenance, now = Date.now()): string {
  const start = maintenanceMoment(planned.startsAt, now);
  const back = planned.endsAt ? `, retour prévu ${maintenanceMoment(planned.endsAt, now)}` : '';
  return `Legarec sera indisponible ${start.replace(' à ', ' à partir de ')}${back}. Enregistrez votre travail avant.`;
}

/** The start that was dismissed on this page: the banner comes back for another one. */
let dismissed: string | null = null;

/**
 * « Prévenir les utilisateurs » (17/12/2026): during the notice chosen in Paramètres techniques › Maintenance, the API
 * announces a scheduled maintenance with each answer, and the espace and the portal of the creditors say it here. It can
 * be closed for this start; it goes once the API no longer says it.
 */
export function BandeauMaintenance({ layout }: LayoutProps) {
  const planned = useSyncExternalStore(onMaintenance, plannedMaintenance);
  const [closed, setClosed] = useState(dismissed);
  if (!planned || closed === planned.startsAt) return null;
  return (
    <Alerte
      tone="warning"
      icon="tool"
      title="Maintenance programmée"
      text={maintenanceNotice(planned)}
      layout={layout}
      onDismiss={() => {
        dismissed = planned.startsAt;
        setClosed(planned.startsAt);
      }}
    />
  );
}
