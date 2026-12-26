import { apiKeysData, secretsData, SERVICE_SCOPES, serviceAccountsData } from '@legarec/contracts';
import { Linking, View } from 'react-native';
import { useApi } from '../../lib/data';
import { open } from '../../lib/open';
import { Badge, Button, Card, css, Failure, Loading, Notice, Row, Txt } from '../../ui/kit';
import { secretRows, SECRET_STATUS } from './secrets';

/**
 * The state of each key, and nothing else: typing, renewing and revoking a key stay on the web portal (24/12/2026). The API
 * never sends a value, in whole or in part.
 */
export function SecretsCard() {
  const { data, error, refetch } = useApi(secretsData, '/secrets');
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const { rows, active, missing, expiring } = secretRows(data.items);
  return (
    <>
      <Notice
        tone="neutral"
        text="Les secrets sont chiffrés dans un coffre dédié, jamais dans le code ni dans les e-mails. Une valeur enregistrée ne peut plus être affichée : elle se renouvelle ou se révoque, avec une trace dans le journal d’audit."
      />
      <Card title="Secrets enregistrés">
        <Txt kind="small">{`${active} secrets actifs · ${missing} non saisis · ${expiring} à renouveler bientôt`}</Txt>
        <Button
          look="secondary"
          icon="external"
          label="Saisir ou renouveler dans l’espace web"
          onPress={() => open('/parametres/techniques/secrets', { onWeb: true })}
        />
        <View>
          {rows.map(({ id, name, service, item }, index) => (
            <Row key={id} last={index === rows.length - 1}>
              <View accessible style={[css.grow, { gap: 4 }]}>
                <Txt kind="strong">{service}</Txt>
                <Txt kind="small">{item ? `${name} · ${item.environment} · utilisé ${item.used}` : name}</Txt>
                {item && <Txt kind="small">Dernière rotation : {item.rotated}</Txt>}
                {item ? <Badge {...SECRET_STATUS[item.status]} /> : <Badge label="Non saisie" tone="neutral" />}
              </View>
            </Row>
          ))}
        </View>
      </Card>
    </>
  );
}

/** The API keys of the other tools of the firm (26/12/2026): made and revoked on the web portal, where a key is shown once. */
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
      <Button look="secondary" icon="external" label="Voir la documentation" onPress={() => void Linking.openURL(data.docsUrl)} />
      <Button
        look="secondary"
        icon="external"
        label="Gérer dans l’espace web"
        spoken="Gérer dans l’espace web : clés d’API"
        onPress={() => open('/parametres/techniques/integrations', { onWeb: true })}
      />
    </Card>
  );
}

/** How n8n calls the API: its accounts are created, renewed and revoked on the web portal, where the token is shown once. */
export function ServiceAccountsCard() {
  const { data, error, refetch } = useApi(serviceAccountsData, '/service-accounts');
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const several = data.items.length > 1 ? 's' : '';
  return (
    <Card title="Comptes de service">
      <Txt kind="small">
        {`Accès de n8n à l’API (https://api.legarec.fr/service), limités aux portées choisies · ${data.items.length} compte${several} actif${several}`}
      </Txt>
      {data.items.length === 0 && <Txt color="text-2">Aucun compte de service : n8n n’a pas encore d’accès à l’API.</Txt>}
      {data.items.map((item) => (
        <View key={item.id} accessible style={{ gap: 4 }}>
          <Txt kind="strong">{item.name}</Txt>
          <Txt kind="small">
            Créé le {item.created} par {item.createdBy} · utilisé {item.used}
          </Txt>
          <Txt kind="small">Portées : {item.scopes.map((scope) => SERVICE_SCOPES[scope]).join(', ')}</Txt>
          <Txt kind="small">Dernier renouvellement : {item.renewed}</Txt>
          <Badge label="Actif" tone="success" />
        </View>
      ))}
      <Button
        look="secondary"
        icon="external"
        label="Gérer dans l’espace web"
        spoken="Gérer dans l’espace web : comptes de service"
        onPress={() => open('/parametres/techniques/integrations', { onWeb: true })}
      />
    </Card>
  );
}
