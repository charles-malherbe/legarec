import { accessCodeResponse, sirenText } from '@legarec/contracts';
import { openExternal } from '@legarec/platform';
import { Bouton, Carte, EtatListe, Identifiant, useConfirm, useToast } from '@legarec/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../app/api';
import { useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import css from './AccessCodeCard.module.css';

/**
 * The code is shown in clear to those who may act on the case (decision of 24/11/2026).
 * With it, what the debtor types first and the address of the portal (21/12/2026): its personal link fills the identifier in
 * (30/12/2026), without showing it, and never holds the code.
 * It is read on its own and leaves the cache with the card: no other answer ever holds it.
 */
export function AccessCodeCard({ caseId }: { caseId: string }) {
  const client = useQueryClient();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const key = [`/cases/${caseId}/access-code`];
  const { data, error, refetch } = useQuery({ queryKey: key, queryFn: () => api(accessCodeResponse, `/cases/${caseId}/access-code`), gcTime: 0 });
  const regenerate = () =>
    confirm({
      tone: 'danger',
      title: 'Régénérer le code d’accès ?',
      body: 'L’ancien code ne fonctionnera plus. Le nouveau code est imprimé sur les prochains courriers ; il figure aussi dans les relances par e-mail, et n’est donné par téléphone que sur demande.',
      confirmLabel: 'Régénérer le code',
      details: [{ k: 'Effet', v: 'Ancien code inutilisable, accès débloqué' }],
      onConfirm: async () => {
        try {
          await change(`/cases/${caseId}/access-code/regenerate`, { body: { version: data?.version } });
        } catch (failure) {
          if (!(failure instanceof ApiError) || failure.status !== 409) throw failure;
          await client.invalidateQueries({ queryKey: key });
          return toast({ message: 'Le code vient de changer : vérifiez celui qui s’affiche.', tone: 'danger' });
        }
        await client.invalidateQueries({ queryKey: key });
        toast({ message: 'Code d’accès régénéré.' });
      },
    });
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast({ message: 'Lien copié.' });
    } catch {
      toast({ message: `Le lien n’a pas pu être copié : ${url}`, tone: 'danger' });
    }
  };
  return (
    <Carte title="Espace paiement">
      {!data ? (
        <EtatListe kind={error ? 'error' : 'loading'} compact onAction={() => void refetch()} />
      ) : (
        <div className={layout.stack}>
          <div className={layout.between}>
            <span className={layout.muted}>Identifiant{data.identifier ? (data.identifier.kind === 'SIREN' ? ' (SIREN)' : ' (référence)') : ''}</span>
            {data.identifier ? (
              <strong className={layout.num}>
                <Identifiant value={data.identifier.kind === 'SIREN' ? sirenText(data.identifier.value) : data.identifier.value} />
              </strong>
            ) : (
              <span className={layout.muted}>{data.closed ? '—' : 'SIREN à compléter'}</span>
            )}
          </div>
          <div className={layout.between}>
            <span className={layout.muted}>Code d’accès</span>
            <span className={css.code}>
              <strong
                className={layout.num}
                aria-live="polite"
                aria-label={data.code ? `Code ${data.code.split('').join(' ')}` : 'Code illisible'}
                role="status"
              >
                {data.code ?? (data.closed ? 'Illisible' : 'Illisible : régénérez-le')}
              </strong>
              {/* Beside what it changes (27/12/2026), no longer in red among the buttons of the link: its window says what it does. */}
              {!data.closed && <Bouton variant="secondary" size="sm" icon="refresh" iconOnly label="Régénérer le code d’accès" onPress={regenerate} />}
            </span>
          </div>
          <div className={css.actions}>
            <Bouton
              variant="secondary"
              size="sm"
              icon="external"
              label="Ouvrir"
              ariaLabel="Ouvrir l’espace paiement"
              onPress={() => openExternal(data.portalUrl)}
            />
            <Bouton variant="secondary" size="sm" icon="copy" label="Copier le lien" onPress={() => void copy(data.portalUrl)} />
          </div>
          {data.closed && <p className={layout.muted}>Dossier clos : le code ne peut plus être régénéré d’ici.</p>}
        </div>
      )}
    </Carte>
  );
}
