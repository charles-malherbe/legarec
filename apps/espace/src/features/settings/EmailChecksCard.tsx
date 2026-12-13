import { emailChecksState, emailChecksToRun, type EmailChecksState } from '@legarec/contracts';
import { Alerte, Bouton, Carte, EtatListe, Progression, useConfirm, useToast } from '@legarec/ui';
import { ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import { counted } from '../../shared/groupAction';
import layout from '@legarec/ui/layout.module.css';

/** The share of the month used, in the colours of a budget: a warning from 80 %, a danger once all is used. */
const toneOf = (state: EmailChecksState) => {
  const share = state.monthly > 0 ? state.used / state.monthly : 1;
  return state.exhausted || share >= 1 ? 'danger' : share >= 0.8 ? 'warning' : 'success';
};

/**
 * Paramètres techniques › Vérification des e-mails (13/12/2026): the verifications of the month, the addresses never
 * checked, and « Vérifier les adresses existantes », once, within what the month has left. The address alone goes to
 * Hunter.io; the Director, or the Developer with the technical delegation, runs it.
 */
export function EmailChecksCard() {
  const { data, error, refetch } = useApi(emailChecksState, '/email-checks');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  if (!data)
    return (
      <Carte title="Vérifications du mois">
        <EtatListe kind={error ? 'error' : 'loading'} compact onAction={() => void refetch()} />
      </Carte>
    );
  const count = emailChecksToRun(data);
  const left = Math.max(0, data.monthly - data.used);
  const run = () =>
    confirm({
      tone: 'primary',
      title: 'Vérifier les adresses existantes ?',
      body: 'Hunter.io reçoit chaque adresse seule, jamais le nom du débiteur ni sa dette. Les adresses des dossiers les plus récents passent d’abord ; une adresse invalide est écartée des envois automatiques, comme après un rebond.',
      details: [
        { k: 'Adresses à vérifier', v: counted(count, 'adresse') },
        { k: 'Vérifications restantes ce mois-ci', v: `${left.toLocaleString('fr-FR')}, puis ${(left - count).toLocaleString('fr-FR')}` },
        { k: 'Mode de la vérification', v: data.mode === 'REAL' ? 'Production' : 'Simulée' },
      ],
      confirmLabel: 'Vérifier les adresses',
      onConfirm: async () => {
        try {
          await change('/email-checks', { body: { count } });
          toast({ message: `${counted(count, 'adresse')} en cours de vérification : chaque dossier affiche le résultat.` });
        } catch (failure) {
          toast({
            message:
              failure instanceof ApiError && failure.status === 409
                ? 'Les nombres viennent de changer : relisez-les, puis recommencez.'
                : 'La vérification n’a pas pu être demandée : réessayez.',
            tone: 'danger',
          });
        }
      },
    });
  return (
    <Carte title="Vérifications du mois" description="Une vérification compte une fois, quel que soit le résultat de Hunter.io.">
      <div className={layout.stack}>
        {data.mode === 'OFF' && (
          <Alerte
            tone="warning"
            compact
            text="Mode « Simulée » sur le serveur de production : aucune adresse n’est vérifiée. Passez en « Production » pour vérifier."
          />
        )}
        {data.mode === 'NO_KEY' && (
          <Alerte
            tone="warning"
            compact
            text="« Production » sans clé : saisissez la clé « Hunter.io (vérification des e-mails) » dans Secrets et clés. D’ici là, aucune adresse n’est vérifiée."
          />
        )}
        {data.exhausted && (
          <Alerte
            tone="danger"
            compact
            text="Hunter.io dit que les crédits du mois sont épuisés : plus aucune adresse ne lui est envoyée avant le mois prochain."
          />
        )}
        <Progression
          value={data.monthly > 0 ? (data.used / data.monthly) * 100 : 100}
          label="Part des vérifications du mois utilisée"
          tone={toneOf(data)}
          size="md"
        />
        <p>
          {counted(data.used, 'vérification')} sur {data.monthly.toLocaleString('fr-FR')} ce mois-ci · {counted(data.unchecked, 'adresse')} jamais{' '}
          {data.unchecked > 1 ? 'vérifiées' : 'vérifiée'} dans les dossiers ouverts
        </p>
        {data.unchecked > count && count > 0 && (
          <p className={layout.muted}>
            {counted(count, 'adresse')} {count > 1 ? 'peuvent' : 'peut'} l’être ce mois-ci ; les autres attendront le mois prochain, ou un nombre de
            vérifications plus élevé.
          </p>
        )}
        {count === 0 && (
          <p className={layout.muted}>
            {data.unchecked === 0 ? 'Toutes les adresses des dossiers ouverts ont été vérifiées.' : 'Plus aucune vérification possible ce mois-ci.'}
          </p>
        )}
        {data.canRun ? (
          <div>
            <Bouton variant="secondary" label="Vérifier les adresses existantes" disabled={count === 0} onPress={run} />
          </div>
        ) : (
          <p className={layout.muted}>Le Directeur, ou le Développeur avec la délégation technique, lance la vérification des adresses existantes.</p>
        )}
      </div>
    </Carte>
  );
}
