import { type Notification } from '@legarec/contracts';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ScrollView, RefreshControl, View } from 'react-native';
import { z } from 'zod';
import { api } from '../lib/api';
import { useShell } from '../lib/data';
import { open } from '../lib/open';
import { clear } from '../lib/push';
import { PhoneNoticesOffer } from '../features/account/PhoneNotices';
import { Badge, Button, Card, css, Empty, Failure, Icon, PageOutline, Row, Txt } from '../ui/kit';
import type { IconName } from '../ui/icons';

const ICON: Record<Notification['kind'], IconName> = { PAYMENT: 'euro', MESSAGE: 'message', DEADLINE: 'scale', CREDITOR: 'building', SYSTEM: 'bell' };
export default function Notifications() {
  const client = useQueryClient();
  const { data, isPending, isRefetching, error, refetch } = useShell();
  // Read here: the phone no longer shows them.
  useFocusEffect(useCallback(() => void clear(), []));
  const read = useMutation({
    mutationFn: (ids: string[]) => api(z.undefined(), '/notifications/read', { method: 'POST', body: { ids } }),
    onSettled: () => client.invalidateQueries({ queryKey: ['/shell'] }),
  });
  if (isPending) return <PageOutline />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  const unread = data.notifications.filter((item) => item.unread).map((item) => item.id);
  return (
    <ScrollView
      contentContainerStyle={css.page}
      refreshControl={<RefreshControl refreshing={isRefetching && !read.isPending} onRefresh={() => void refetch()} />}
    >
      <PhoneNoticesOffer />
      {data.notifications.length === 0 ? (
        <Empty icon="bell" title="Aucune notification" />
      ) : (
        <Card>
          {data.notifications.map((item, index) => (
            <Row
              key={item.id}
              last={index === data.notifications.length - 1}
              label={`${item.unread ? 'Non lue. ' : ''}${item.text}. ${item.meta}`}
              onPress={() => {
                if (item.unread) read.mutate([item.id]);
                open(item.href);
              }}
            >
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Icon name={ICON[item.kind]} />
                <View style={[css.grow, { gap: 4 }]}>
                  <Txt kind={item.unread ? 'strong' : 'body'}>{item.text}</Txt>
                  <Txt kind="small">{item.meta}</Txt>
                  {item.unread && <Badge label="Non lue" tone="info" />}
                </View>
              </View>
            </Row>
          ))}
        </Card>
      )}
      {unread.length > 0 && <Button look="secondary" icon="check" label="Tout marquer comme lu" busy={read.isPending} onPress={() => read.mutate(unread)} />}
    </ScrollView>
  );
}
