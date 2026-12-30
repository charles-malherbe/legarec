import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { open } from '../../lib/open';
import { css, Icon, Txt } from '../../ui/kit';
import { useColors } from '../../ui/theme';
import { partsOf, type Block } from './search';

/** The texts of the articles, their links opened in the application when it has the page. */
export function RichText({ text, strong = false }: { text: string; strong?: boolean }) {
  const colors = useColors();
  return (
    <Txt kind={strong ? 'strong' : 'body'} style={{ lineHeight: 23 }}>
      {partsOf(text).map((part, index) =>
        part.href ? (
          <Text key={index} accessibilityRole="link" onPress={() => open(part.href!)} style={{ color: colors['marine-text'], textDecorationLine: 'underline' }}>
            {part.text}
          </Text>
        ) : (
          part.text
        ),
      )}
    </Txt>
  );
}

export function BlockView({ block }: { block: Block }) {
  const colors = useColors();
  switch (block.kind) {
    case 'p':
      return <RichText text={block.text} />;
    case 'note':
      return (
        <View style={[css.notice, { backgroundColor: colors['bleu-pale'] }]}>
          <Icon name="help" size={20} color="marine-text" />
          <View style={css.grow}>
            <RichText text={block.text} />
          </View>
        </View>
      );
    case 'list':
      return (
        <View style={{ gap: 8 }}>
          {block.items.map((item) => (
            <View key={item} style={local.line}>
              <View style={[local.bullet, { backgroundColor: colors['text-3'] }]} />
              <View style={css.grow}>
                <RichText text={item} />
              </View>
            </View>
          ))}
        </View>
      );
    case 'steps':
      return (
        <View style={{ gap: 12 }}>
          {block.items.map((item, index) => (
            <View key={item} style={local.line}>
              <View style={[local.number, { backgroundColor: colors['bleu-pale'] }]}>
                <Txt kind="label" color="marine-text">
                  {index + 1}
                </Txt>
              </View>
              <View style={[css.grow, { paddingTop: 3 }]}>
                <RichText text={item} />
              </View>
            </View>
          ))}
        </View>
      );
    case 'table':
      return (
        <View style={[local.box, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <View style={[local.cell, { backgroundColor: colors['surface-3'] }]}>
            <Txt kind="label" color="text-2">
              {block.head.join(' · ')}
            </Txt>
          </View>
          {block.rows.map(([name, value]) => (
            <View key={name} style={[local.cell, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
              <RichText text={name} strong />
              <RichText text={value} />
            </View>
          ))}
        </View>
      );
    case 'faq':
      return <Faq items={block.items} />;
  }
}

function Faq({ items }: { items: [string, string][] }) {
  const colors = useColors();
  const [shown, setShown] = useState<number | null>(0);
  return (
    <View style={[local.box, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      {items.map(([question, answer], index) => {
        const expanded = shown === index;
        return (
          <View key={question} style={index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              accessibilityLabel={question}
              android_ripple={{ color: colors['surface-3'] }}
              onPress={() => setShown(expanded ? null : index)}
              style={[css.row, { paddingHorizontal: 14 }]}
            >
              <Txt kind="strong" style={css.grow}>
                {question}
              </Txt>
              <Icon name={expanded ? 'minus' : 'down'} size={18} color="text-3" />
            </Pressable>
            {expanded && (
              <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
                <RichText text={answer} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const local = StyleSheet.create({
  line: { flexDirection: 'row', gap: 10 },
  bullet: { width: 6, height: 6, borderRadius: 3, marginTop: 9 },
  number: { minWidth: 28, minHeight: 28, paddingHorizontal: 4, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  box: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, overflow: 'hidden' },
  cell: { padding: 14, gap: 4 },
});
