import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Button, css, Fact, Icon, Txt } from '../ui/kit';
import { useColors } from '../ui/theme';

interface Props {
  title: string;
  subtitle?: string;
  status: 'proposed' | 'applied' | 'ignored';
  facts?: { k: string; v: string }[];
  applyLabel: string;
  appliedText?: string;
  ignoredText: string;
  note: string;
  onApply: () => void;
  onIgnore: () => void;
  onUndo: () => void;
  children?: ReactNode;
}
/** What the assistant proposes (SuggestionIA of the web portal): nothing is applied without a press. */
export function Suggestion(props: Props) {
  const { title, subtitle, status, facts = [], applyLabel, appliedText, ignoredText, note, onApply, onIgnore, onUndo, children } = props;
  const colors = useColors();
  return (
    <View style={{ gap: 12, padding: 14, borderRadius: 12, backgroundColor: colors['bleu-pale'] }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Icon name="sparkle" size={20} color="marine-text" />
        <View style={css.grow}>
          <Txt kind="strong" heading>
            {title}
          </Txt>
          {!!subtitle && <Txt kind="small">{subtitle}</Txt>}
        </View>
      </View>
      {status === 'ignored' ? (
        <Txt color="text-2">{ignoredText}</Txt>
      ) : (
        <>
          {children}
          {facts.map((fact) => (
            <Fact key={fact.k} label={fact.k} value={fact.v} />
          ))}
          {status === 'proposed' ? (
            <View style={css.wrap}>
              <Button label={applyLabel} style={css.grow} onPress={onApply} />
              <Button look="secondary" label="Ignorer" onPress={onIgnore} />
            </View>
          ) : (
            <View style={css.wrap}>
              <Txt kind="label" color="success-fg" style={{ flexShrink: 1 }}>
                {appliedText}
              </Txt>
              <Button look="link" label="Annuler" onPress={onUndo} />
            </View>
          )}
        </>
      )}
      <Txt kind="small">{note}</Txt>
    </View>
  );
}
