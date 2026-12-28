import { View } from 'react-native';
import type { IconName } from './icons';
import { css, Icon, Row, Txt } from './kit';

export interface Choice {
  label: string;
  icon: IconName;
  onPress: () => void;
  /** What cannot be undone, or leaves the list: in the red of a danger. */
  danger?: boolean;
  /** Read aloud instead of the label, which it starts with. */
  spoken?: string;
  /** Read aloud after it. */
  hint?: string;
}

/**
 * What a window offers, one line each: its icon and its name, all of the same weight, as « Actions du dossier ». A choice
 * that does not apply is given as `false` and left out. `opens` draws the chevron of a line that leads to a form.
 */
export function Choices(props: { items: (Choice | false | null | undefined)[]; opens?: boolean; disabled?: boolean }) {
  const { items, opens = false, disabled = false } = props;
  const shown = items.filter((item): item is Choice => !!item);
  return (
    <View>
      {shown.map((item, index) => (
        <Row
          key={`${index}-${item.label}`}
          label={item.spoken ?? item.label}
          hint={item.hint}
          chevron={opens}
          disabled={disabled}
          last={index === shown.length - 1}
          onPress={item.onPress}
        >
          <View style={[css.wrap, { gap: 12 }]}>
            <Icon name={item.icon} color={disabled ? 'text-3' : item.danger ? 'danger-fg' : 'text-2'} />
            <Txt color={disabled ? 'text-3' : item.danger ? 'danger-fg' : 'text'} style={css.grow}>
              {item.label}
            </Txt>
          </View>
        </Row>
      ))}
    </View>
  );
}
