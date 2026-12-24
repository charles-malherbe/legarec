import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { css } from './kit';
import { useColors } from './theme';

/** A long form: its button stays under the thumb, above the keyboard. */
export function FormPage({ children, foot }: { children: ReactNode; foot: ReactNode }) {
  const colors = useColors();
  const { bottom } = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={88} style={css.grow}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={css.page}>
        {children}
      </ScrollView>
      <View style={{ padding: 12, paddingBottom: bottom + 12, gap: 8, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
        {foot}
      </View>
    </KeyboardAvoidingView>
  );
}
