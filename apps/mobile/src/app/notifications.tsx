import { notificationItem } from '@legarec/contracts';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ScrollView, RefreshControl, View } from 'react-native';
import { z } from 'zod';
import { api } from '../lib/api';
import { useApi } from '../lib/data';
import { open } from '../lib/open';
import { clear } from '../lib/push';
import { PhoneNoticesOffer } from '../features/account/PhoneNotices';
import { NOTICE_KINDS, noticeChoices, noticeDays, type NoticeChoice } from '../features/notices';
import { Button, Card, Chips, css, Empty, Failure, PageOutline, Row, ToneMark, Txt } from '../ui/kit';
import { useColors } from '../ui/theme';

export default function Notifications() {
  const client = useQueryClient();
  const colors = useColors();
  const { data, isPending, isRefetching, error, refetch } = useApi(z.array(notificationItem), '/notifications');
  const [chosen, setChosen] = useState<NoticeChoice>('all');
  // Read here: the phone no longer shows them.
  useFocusEffect(useCallback(() => void clear(), []));
  const read = useMutation({
    mutationFn: (ids: string[]) => api(z.undefined(), '/notifications', { method: 'PUT', body: { ids, unread: false } }),
    onSettled: () => Promise.all(['/notifications', '/shell'].map((path) => client.invalidateQueries({ queryKey: [path] }))),
  });
  if (isPending) return <PageOutline />;
  if (!data) return <Failure error={error} onRetry={() => void refetch()} />;
  const unread = data.filter((item) => item.unread).map((item) => item.id);
  const choices = noticeChoices(data);
  // The last one of a subject may go while it is chosen.
  const choice = choices.some(({ value }) => value === chosen) ? chosen : 'all';
  return (
    <ScrollView
      contentContainerStyle={css.page}
      refreshControl={<RefreshControl refreshing={isRefetching && !read.isPending} onRefresh={() => void refetch()} />}
    >
      <PhoneNoticesOffer />
      {choices.length > 0 && (
        <View style={{ marginHorizontal: -16 }}>
          <Chips label="Sujet des notifications" value={choice} choices={choices} onChange={setChosen} />
        </View>
      )}
      {data.length === 0 && <Empty icon="bell" title="Aucune notification" />}
      {noticeDays(data, choice).map(({ title, items }) => (
        <Card key={title} title={title}>
          {items.map((item, index) => {
            const { label, icon, tone } = NOTICE_KINDS[item.kind];
            const about = [label, item.meta, item.time].filter(Boolean).join(' · ');
            return (
              <Row
                key={item.id}
                last={index === items.length - 1}
                label={`${item.unread ? 'Non lue. ' : ''}${item.text}. ${about}`}
                onPress={() => {
                  if (item.unread) read.mutate([item.id]);
                  open(item.href);
                }}
              >
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <ToneMark icon={icon} tone={tone} />
                  <View style={[css.grow, { gap: 4 }]}>
                    <Txt kind={item.unread ? 'strong' : 'body'}>{item.text}</Txt>
                    <Txt kind="small">{about}</Txt>
                  </View>
                  {/* Said in words to who listens; the bold text says it too. */}
                  {item.unread && <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 6, backgroundColor: colors['info-fg'] }} />}
                </View>
              </Row>
            );
          })}
        </Card>
      ))}
      {unread.length > 0 && <Button look="secondary" label="Tout marquer comme lu" busy={read.isPending} onPress={() => read.mutate(unread)} />}
    </ScrollView>
  );
}
