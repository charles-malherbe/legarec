import type { ComponentRef, ReactNode, Ref } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { css } from './kit';
import { useColors } from './theme';

/** A long form: its button (`foot`) stays under the thumb, above the keyboard. Without one, a page that is typed in. */
export function FormPage({
  children,
  foot,
  scroll,
  refreshing = false,
  onRefresh,
}: {
  children: ReactNode;
  foot?: ReactNode;
  /** To lead the page to one of its parts. */
  scroll?: Ref<ComponentRef<typeof ScrollView>>;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const colors = useColors();
  const { bottom } = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={88} style={css.grow}>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[css.page, !foot && { paddingBottom: bottom + 24 }]}
        refreshControl={onRefresh && <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {children}
      </ScrollView>
      {!!foot && (
        <View style={{ padding: 12, paddingBottom: bottom + 12, gap: 8, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
          {foot}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}
