import { apiKeysData } from '@legarec/contracts';
import { Linking, View } from 'react-native';
import { useApi } from '../../lib/data';
import { open } from '../../lib/open';
import { Button, Card, Failure, Loading, Txt } from '../../ui/kit';

/** The API keys of the other tools of the firm (26/12/2026): made and revoked in the web application, where a key is shown once. */
export function ApiKeysCard() {
  const { data, error, refetch } = useApi(apiKeysData, '/api-keys');
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  return (
    <Card title="Clés d’API">
      <Txt kind="small">Pour lire Legarec depuis un autre outil du cabinet. Cette application n’en a pas besoin : vous y êtes connecté avec votre compte.</Txt>
      {data.items.length === 0 && <Txt color="text-2">Aucune clé d’API.</Txt>}
      {data.items.map((item) => (
        <View key={item.id} accessible style={{ gap: 4 }}>
          <Txt kind="strong">{item.name}</Txt>
          <Txt kind="small">
            Créée le {item.created} par {item.createdBy} · utilisée {item.used}
          </Txt>
          <Txt kind="small">Valable jusqu’au {item.expires}</Txt>
        </View>
      ))}
      <Button look="secondary" label="Voir la documentation" onPress={() => void Linking.openURL(data.docsUrl)} />
      <Button
        look="secondary"
        label="Gérer dans l’application web"
        spoken="Gérer dans l’application web : clés d’API"
        onPress={() => open('/parametres/techniques/integrations', { onWeb: true })}
      />
    </Card>
  );
}
