import { Carte, Reglage } from '@legarec/ui';
import { native } from '../native/bridge';
import { usePreferences } from './about';

const DELAYS = [5, 10, 15, 30].map((minutes) => ({ value: String(minutes), label: `${minutes} minutes` }));

/** When this computer locks Legarec (26/12/2026): kept by the application, for whoever signs in here. */
export function LockSettings({ code }: { code: boolean }) {
  const { lockAfter, locksWithComputer } = usePreferences();
  return (
    <Carte
      title="Verrouillage de l’application"
      description={
        code
          ? 'Sur cet ordinateur seulement. Votre code à 4 chiffres rouvre Legarec là où vous étiez.'
          : 'Choisissez d’abord un code de verrouillage, ci-dessus. Sans code, Legarec vous déconnecte après 30 minutes sans activité.'
      }
    >
      <Reglage
        first
        kind="select"
        label="Verrouiller sans activité après"
        value={String(lockAfter)}
        options={DELAYS}
        disabled={!code}
        onChange={(minutes) => native.lockAfter(Number(minutes), locksWithComputer)}
      />
      <Reglage
        label="Verrouiller en même temps que l’ordinateur"
        description="Quand vous verrouillez votre session Windows ou macOS, ou quand l’ordinateur le fait seul."
        checked={locksWithComputer}
        disabled={!code}
        onToggle={(next) => native.lockAfter(lockAfter, next)}
      />
    </Carte>
  );
}
