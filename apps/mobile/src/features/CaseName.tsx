import { companyName } from '@legarec/contracts';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { css, Icon, Txt } from '../ui/kit';

/** The debtor of a line, which opens its file. */
export function CaseName({ caseId, name, text }: { caseId: string | null; name: string; text?: string }) {
  const debtor = companyName(name);
  const lines = (
    <View style={css.grow}>
      <Txt kind="strong">{debtor}</Txt>
      {!!text && <Txt kind="small">{text}</Txt>}
    </View>
  );
  if (!caseId) return lines;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={[debtor, text].filter(Boolean).join(', ')}
      accessibilityHint="Ouvre la fiche du débiteur"
      onPress={() => router.push({ pathname: '/debiteurs/[id]', params: { id: caseId } })}
      style={[css.row, { paddingVertical: 4 }]}
    >
      {lines}
      <Icon name="next" size={18} color="text-3" />
    </Pressable>
  );
}
