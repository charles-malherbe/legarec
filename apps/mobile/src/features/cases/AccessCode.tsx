import { accessCodeResponse, sirenText } from '@legarec/contracts';
import { useQuery } from '@tanstack/react-query';
import { Share } from 'react-native';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Button, Card, Fact, Failure, Loading, Txt } from '../../ui/kit';

/** Read on its own and forgotten with the card: no other answer ever holds the code. It is never in the link. */
export function AccessCode({ caseId }: { caseId: string }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const path = `/cases/${caseId}/access-code`;
  const { data, error, refetch } = useQuery({ queryKey: [path], queryFn: ({ signal }) => api(accessCodeResponse, path, { signal }), gcTime: 0 });
  const regenerate = () =>
    confirm({
      tone: 'danger',
      title: 'Régénérer le code d’accès ?',
      body: 'L’ancien code ne fonctionnera plus. Le nouveau code est imprimé sur les prochains courriers ; il figure aussi dans les relances par e-mail, et n’est donné par téléphone que sur demande.',
      confirmLabel: 'Régénérer le code',
      details: [{ k: 'Effet', v: 'Ancien code inutilisable, accès débloqué' }],
      onConfirm: async () => {
        try {
          await change(`${path}/regenerate`, { body: { version: data?.version } });
        } catch (failure) {
          if (!(failure instanceof ApiError) || failure.status !== 409) throw failure;
          return toast({ message: 'Le code vient de changer : vérifiez celui qui s’affiche.', tone: 'danger' });
        }
        toast({ message: 'Code d’accès régénéré.' });
      },
    });
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const { identifier } = data;
  return (
    <Card title="Espace paiement">
      <Fact
        label={identifier?.kind === 'SIREN' ? 'Identifiant (SIREN)' : 'Identifiant (référence)'}
        value={identifier ? (identifier.kind === 'SIREN' ? sirenText(identifier.value) : identifier.value) : data.closed ? '—' : 'SIREN à compléter'}
      />
      <Fact strong label="Code d’accès" value={data.code ?? (data.closed ? 'Illisible' : 'Illisible : régénérez-le')} />
      <Button look="secondary" icon="link" label="Partager le lien" onPress={() => void Share.share({ message: data.portalUrl })} />
      {data.closed ? (
        <Txt kind="small">Dossier clos : le code ne peut plus être régénéré d’ici.</Txt>
      ) : (
        <Button look="danger" icon="refresh" label="Régénérer le code" onPress={regenerate} />
      )}
    </Card>
  );
}
