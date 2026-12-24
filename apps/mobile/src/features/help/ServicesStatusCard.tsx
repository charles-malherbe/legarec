import {
  canAccessTechnicalSettings,
  SERVICE_STATE_LABELS,
  SERVICE_STATE_REASONS,
  SERVICE_STATUS_LABELS,
  servicesStatus,
  type ServiceStatus,
} from '@legarec/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { View } from 'react-native';
import { api } from '../../lib/api';
import { open } from '../../lib/open';
import { useUser } from '../../lib/session';
import { Badge, Button, Card, css, Failure, Icon, Loading, Notice, Row, Txt } from '../../ui/kit';
import { byFamily, PLACES, STATE_TONES, summaryOf } from './services';

const KEY = ['/services-status'];
const EVERY = 60_000;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });

/** What the API knows of each service, read again every minute. Unread, it says so: never a state it does not know. */
export function ServicesStatusCard() {
  const user = useUser();
  const client = useQueryClient();
  // « Actualiser » is an action of the person; the clock is not, and keeps no session alive.
  const asked = useRef(false);
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: KEY,
    queryFn: () => {
      const background = client.getQueryData(KEY) !== undefined && !asked.current;
      asked.current = false;
      return api(servicesStatus, '/services-status', { background });
    },
    refetchInterval: EVERY,
  });
  const settings = canAccessTechnicalSettings(user);
  const again = () => {
    asked.current = true;
    void refetch();
  };
  const summary = !error && data ? summaryOf(data.services) : null;
  return (
    <Card title="État des services">
      {error ? (
        <Failure error={error} onRetry={again} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <Txt kind="small">Vérifié à {timeOf(data.checkedAt)}</Txt>
          {summary && <Notice tone={summary.tone} title={summary.title} text={summary.text} />}
          {byFamily(data.services).map(({ family, services }) => (
            <View key={family}>
              <Txt kind="label" color="text-2" heading>
                {family}
              </Txt>
              {services.map((item, index) => {
                const { section } = PLACES[item.id];
                return (
                  <Row
                    key={item.id}
                    last={index === services.length - 1}
                    label={`${SERVICE_STATUS_LABELS[item.id]}, ${SERVICE_STATE_LABELS[item.state]}`}
                    onPress={settings && section ? () => open(`/parametres/techniques/${section}`) : undefined}
                  >
                    <Service item={item} />
                  </Row>
                );
              })}
            </View>
          ))}
          <Button look="link" icon="refresh" label="Actualiser" busy={isFetching} onPress={again} />
        </>
      )}
    </Card>
  );
}

const Service = ({ item: { id, state, reason } }: { item: ServiceStatus }) => (
  <View style={[css.grow, { flexDirection: 'row', gap: 12 }]}>
    <Icon name={PLACES[id].icon} />
    <View style={[css.grow, { gap: 4 }]}>
      <Txt kind="strong">{SERVICE_STATUS_LABELS[id]}</Txt>
      <Badge label={SERVICE_STATE_LABELS[state]} tone={STATE_TONES[state].tone} />
      {reason && state !== 'OPERATIONAL' && <Txt kind="small">{SERVICE_STATE_REASONS[reason]}</Txt>}
    </View>
  </View>
);
