import type { ReactElement } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import { CardOf, useCards } from '../ui/even';
import { css, Empty, Failure, Outline } from '../ui/kit';
import { useColors } from '../ui/theme';

interface Props<T> {
  items: T[];
  header: ReactElement;
  row: (item: T) => ReactElement;
  pending: boolean;
  error: unknown;
  refreshing: boolean;
  more?: boolean;
  onMore?: () => void;
  onRefresh: () => void;
  empty: { title: string; text?: string };
  /** Left under the last line, for what floats over the bottom of the list. */
  room?: number;
}
/** A long list: only the lines near the screen are drawn. */
export function PagedList<T extends { id: string }>({
  items,
  header,
  row,
  pending,
  error,
  refreshing,
  more = false,
  onMore,
  onRefresh,
  empty,
  room = 0,
}: Props<T>) {
  const colors = useColors();
  const list = useCards();
  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => (
        <View style={{ paddingHorizontal: 16, paddingBottom: 10 }}>
          <CardOf list={list}>{row(item)}</CardOf>
        </View>
      )}
      ListHeaderComponent={header}
      ListEmptyComponent={pending ? <Outline /> : error ? <Failure error={error} onRetry={onRefresh} /> : <Empty {...empty} />}
      ListFooterComponent={more ? <ActivityIndicator style={css.page} color={colors['marine-text']} /> : undefined}
      onEndReached={onMore}
      onEndReachedThreshold={0.6}
      initialNumToRender={10}
      windowSize={9}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 24 + room }}
    />
  );
}
