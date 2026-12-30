import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { troubleOf } from '../lib/client';
import type { Color } from './colors';
import { EvenLines, useEvenCard, useEvenLine } from './even';
import { ICONS, type IconName } from './icons';
import { toneColors, useBigText, useColors, useFamily, type Tone } from './theme';

/** The smallest thing a finger presses, on both systems. */
const TARGET = 48;
/** Above and below what a card and a row hold. */
export const CARD_PADDING = 16;
const ROW_PADDING = 12;

export function Icon({ name, size = 22, color = 'text-2' }: { name: IconName; size?: number; color?: Color }) {
  const colors = useColors();
  const Drawing = ICONS[name];
  return <Drawing size={size} color={colors[color]} strokeWidth={1.8} />;
}

/** Sizes raised by a point on 26/12/2026: 16 to read, never below 14 but in the bar at the bottom. */
const KINDS = {
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700' },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
  strong: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 23, fontWeight: '400' },
  small: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  label: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
  figure: { fontSize: 23, lineHeight: 29, fontWeight: '700', fontVariant: ['tabular-nums'] },
} satisfies Record<string, TextStyle>;
interface TxtProps {
  kind?: keyof typeof KINDS;
  color?: Color;
  lines?: number;
  /** In a list whose lines open a page that says it whole: one line, two when the letters are enlarged. */
  short?: boolean;
  heading?: boolean;
  selectable?: boolean;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
}
// React Compiler leaves alone a function whose default values are computed: here and in `Row`, they are not.
export function Txt({ kind = 'body', color, lines, short, heading, selectable, style, children }: TxtProps) {
  const colors = useColors();
  const fontFamily = useFamily();
  const big = useBigText();
  const header = heading ?? (kind === 'title' || kind === 'heading');
  // Titles are in the marine of the brand, as on the web application.
  const ink = color ?? (kind === 'small' ? 'text-3' : header && kind !== 'strong' ? 'marine-text' : 'text');
  return (
    <Text
      numberOfLines={short ? (big ? 2 : 1) : lines}
      selectable={selectable}
      accessibilityRole={header ? 'header' : undefined}
      style={[KINDS[kind], { color: colors[ink], fontFamily }, style]}
    >
      {children}
    </Text>
  );
}

export function Card({ title, action, children, style }: { title?: string; action?: ReactNode; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  // A card may be a line of a list; what it holds may be a list of lines.
  const { outer, inner } = useEvenCard(2 * CARD_PADDING);
  return (
    <View style={[css.card, { backgroundColor: colors.surface, borderColor: colors.border }, style, outer]}>
      <View {...inner} style={{ gap: StyleSheet.flatten(style)?.gap ?? css.card.gap }}>
        {title !== undefined && (
          <View style={css.between}>
            <Txt kind="heading" style={css.grow}>
              {title}
            </Txt>
            {action}
          </View>
        )}
        <EvenLines>{children}</EvenLines>
      </View>
    </View>
  );
}

export function Badge({ label, tone }: { label: string; tone: Tone }) {
  const colors = useColors();
  const { bg, fg } = toneColors(tone);
  return (
    <View style={[css.badge, { backgroundColor: colors[bg] }]}>
      <Txt kind="label" color={fg}>
        {label}
      </Txt>
    </View>
  );
}

/** An icon in its colour, on a round of the same: it repeats what is written beside it. */
export function ToneMark({ icon, tone }: { icon: IconName; tone: Tone }) {
  const colors = useColors();
  const { bg, fg } = toneColors(tone);
  return (
    <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors[bg] }}>
      <Icon name={icon} color={fg} />
    </View>
  );
}

type Look = 'primary' | 'secondary' | 'link' | 'dark' | 'danger';
/** Its label alone, without an icon (request of the user, 26/12/2026). */
export function Button(props: {
  label: string;
  onPress: () => void;
  look?: Look;
  busy?: boolean;
  disabled?: boolean;
  hint?: string;
  /** Read aloud instead of the label, which it starts with: « Reporter : Bâtiplus SAS » in a list. */
  spoken?: string;
  /** One of several side by side, as in the bar of a case: smaller letters, less room around them. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { label, onPress, look = 'primary', busy = false, disabled = false, hint, spoken, compact = false, style } = props;
  const colors = useColors();
  const LOOKS = {
    primary: { bg: colors.marine, border: colors.marine, fg: 'on-primary' },
    secondary: { bg: colors.surface, border: colors['border-strong'], fg: 'marine-text' },
    link: { bg: 'transparent', border: 'transparent', fg: 'marine-text' },
    danger: { bg: colors['danger-bg'], border: colors['danger-fg'], fg: 'danger-fg' },
    dark: { bg: 'transparent', border: colors['border-strong'], fg: 'on-primary' },
  } satisfies Record<Look, { bg: string; border: string; fg: Color }>;
  // What cannot be pressed yet stays readable: its own colours, not those of the button made transparent.
  const plain = look === 'link' || look === 'dark';
  const { bg, border, fg } =
    disabled && look !== 'dark'
      ? { bg: plain ? 'transparent' : colors['surface-3'], border: plain ? 'transparent' : colors.border, fg: 'text-3' as const }
      : LOOKS[look];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ busy, disabled: busy || disabled }}
      accessibilityHint={hint}
      disabled={busy || disabled}
      onPress={onPress}
      android_ripple={{ color: 'rgba(125,141,161,0.25)' }}
      style={({ pressed }) => [
        css.button,
        compact && css.compact,
        { backgroundColor: bg, borderColor: border, opacity: disabled && look === 'dark' ? 0.6 : busy || (pressed && Platform.OS === 'ios') ? 0.7 : 1 },
        style,
      ]}
    >
      {busy && <ActivityIndicator size="small" color={colors[fg]} />}
      <Txt kind={compact ? 'label' : 'strong'} color={fg} style={css.pressed}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Room to leave under a list for `Floating`: its last line is read clear of it. */
export const FLOATING_ROOM = 72;
/** What a list is there to start, over its bottom corner, while the list scrolls under it. Its name alone, as every button. */
export function Floating({ label, onPress, disabled = false, bottom = 0 }: { label: string; onPress: () => void; disabled?: boolean; bottom?: number }) {
  return (
    <View pointerEvents="box-none" style={[css.floating, { bottom: 16 + bottom }]}>
      <Button label={label} disabled={disabled} onPress={onPress} style={css.float} />
    </View>
  );
}

/** One line that opens something: the whole width is pressed, and read as one. As high as the others of its list, unless it stands `alone`. */
export function Row(props: {
  children: ReactNode;
  onPress?: () => void;
  label?: string;
  hint?: string;
  last?: boolean;
  chevron?: boolean;
  alone?: boolean;
  /** Shown, and not to be pressed for now. */
  disabled?: boolean;
}) {
  const { children, onPress, label, hint, last = false, chevron = true, alone = false, disabled = false } = props;
  const colors = useColors();
  const { outer, inner } = useEvenLine(2 * ROW_PADDING, alone);
  const look = [css.row, outer, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }];
  if (!onPress)
    return (
      <View style={look}>
        <View {...inner} style={css.inRow}>
          {children}
        </View>
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{ color: colors['surface-3'] }}
      style={({ pressed }) => [look, pressed && Platform.OS === 'ios' && { backgroundColor: colors['surface-3'] }]}
    >
      <View {...inner} style={css.grow}>
        {children}
      </View>
      {chevron && <Icon name="next" size={18} color="text-3" />}
    </Pressable>
  );
}

export interface Figure {
  label: string;
  value: string;
  sub?: string;
  tone?: Tone;
  /** Against the period before. */
  trend?: { text: string; tone: Tone };
}
export function Stat({ label, value, sub, tone, trend }: Figure) {
  const colors = useColors();
  const big = useBigText();
  return (
    <View accessible style={[css.stat, big && css.whole, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Txt kind="small">{label}</Txt>
      <Txt kind="figure" color={tone ? toneColors(tone).fg : 'text'} lines={1} style={css.fit}>
        {value}
      </Txt>
      {!!sub && <Txt kind="small">{sub}</Txt>}
      {trend && (
        <Txt kind="label" color={toneColors(trend.tone).fg}>
          {trend.text}
        </Txt>
      )}
    </View>
  );
}
/** Two to a row, one when the text is enlarged. */
export const Stats = ({ items }: { items: Figure[] }) => (
  <View style={[css.wrap, { alignItems: 'stretch' }]}>
    {items.map((item) => (
      <Stat key={item.label} {...item} />
    ))}
  </View>
);

/** « Montant » on the left, its value on the right; under each other when the text is enlarged. */
export function Fact({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View accessible style={css.fact}>
      <Txt kind={strong ? 'strong' : 'body'} color={strong ? 'text' : 'text-2'}>
        {label}
      </Txt>
      <Txt kind={strong ? 'strong' : 'body'} selectable style={css.value}>
        {value}
      </Txt>
    </View>
  );
}

export interface Choice<T extends string> {
  value: T;
  label: string;
  count?: number;
}
export function Chips<T extends string>({ label, value, choices, onChange }: { label: string; value: T; choices: Choice<T>[]; onChange: (value: T) => void }) {
  const colors = useColors();
  const box = useRef<ComponentRef<typeof ScrollView>>(null);
  const places = useRef(new Map<T, { x: number; width: number }>());
  const [width, setWidth] = useState(0);
  // The one chosen shows whole, with a piece of its neighbour: its name is never cut by the edge.
  const show = useCallback(
    (animated: boolean) => {
      const place = places.current.get(value);
      if (place && width > 0) box.current?.scrollTo({ x: Math.max(0, place.x - Math.max(16, (width - place.width) / 2)), animated });
    },
    [value, width],
  );
  useEffect(() => show(true), [show]);
  return (
    <ScrollView
      ref={box}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={label}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      onContentSizeChange={() => show(false)}
      style={css.chipsBox}
      contentContainerStyle={css.chips}
    >
      {choices.map((choice) => {
        const selected = choice.value === value;
        return (
          <Pressable
            key={choice.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onLayout={({ nativeEvent }) => places.current.set(choice.value, nativeEvent.layout)}
            onPress={() => onChange(choice.value)}
            hitSlop={{ top: 4, bottom: 4 }}
            style={[css.chip, { backgroundColor: selected ? colors.marine : colors.surface, borderColor: selected ? colors.marine : colors.border }]}
          >
            <Txt kind="label" color={selected ? 'on-primary' : 'text-2'}>
              {choice.count === undefined ? choice.label : `${choice.label} · ${choice.count}`}
            </Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A few sections of one page, all of them on the screen: the one that is open is underlined. Enlarged, they slide as `Chips` do. */
export function Segments<T extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: T;
  choices: Choice<T>[];
  onChange: (value: T) => void;
}) {
  const colors = useColors();
  const big = useBigText();
  if (big) return <Chips label={label} value={value} choices={choices} onChange={onChange} />;
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={[css.segments, { borderBottomColor: colors.border }]}>
      {choices.map((choice) => {
        const selected = choice.value === value;
        return (
          <Pressable
            key={choice.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(choice.value)}
            android_ripple={{ color: colors['surface-3'] }}
            style={css.segment}
          >
            <Txt kind="label" lines={1} color={selected ? 'marine-text' : 'text-2'}>
              {choice.count === undefined ? choice.label : `${choice.label} · ${choice.count}`}
            </Txt>
            <View style={[css.under, { backgroundColor: selected ? colors['marine-text'] : 'transparent' }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field(props: TextInputProps & { label: string; error?: string; help?: string; secret?: boolean; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const { label, error, help, secret = false, style, ref, ...input } = props;
  const colors = useColors();
  const fontFamily = useFamily();
  const [shown, setShown] = useState(false);
  return (
    <View style={css.field}>
      <Txt kind="label" color="text-2">
        {label}
      </Txt>
      <View style={[css.input, { backgroundColor: colors.surface, borderColor: error ? colors['danger-fg'] : colors['border-strong'] }]}>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          placeholderTextColor={colors['text-3']}
          selectionColor={colors['marine-text']}
          secureTextEntry={secret && !shown}
          {...input}
          style={[css.typed, input.multiline && css.long, { color: input.editable === false ? colors['text-2'] : colors.text, fontFamily }, style]}
        />
        {secret && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            onPress={() => setShown(!shown)}
            style={css.eye}
          >
            <Icon name={shown ? 'eyeOff' : 'eye'} color="text-3" />
          </Pressable>
        )}
      </View>
      {!!help && !error && <Txt kind="small">{help}</Txt>}
      {!!error && <Problem text={error} />}
    </View>
  );
}
/** Said aloud as soon as it is shown. */
export const Problem = ({ text }: { text: string }) => (
  <View accessibilityLiveRegion="polite">
    <Txt kind="label" color="danger-fg">
      {text}
    </Txt>
  </View>
);

export function SearchField({
  value,
  onChange,
  placeholder,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const colors = useColors();
  const fontFamily = useFamily();
  return (
    <View style={[css.input, css.search, { backgroundColor: colors.surface, borderColor: colors['border-strong'] }]}>
      <Icon name="search" size={20} color="text-3" />
      <TextInput
        accessibilityLabel={placeholder}
        placeholder={placeholder}
        placeholderTextColor={colors['text-3']}
        value={value}
        onChangeText={onChange}
        autoFocus={autoFocus}
        autoCorrect={false}
        autoComplete="off"
        returnKeyType="search"
        style={[css.typed, { color: colors.text, fontFamily }]}
      />
      {!!value && (
        <Pressable accessibilityRole="button" accessibilityLabel="Effacer la recherche" onPress={() => onChange('')} style={css.eye}>
          <Icon name="close" size={20} color="text-3" />
        </Pressable>
      )}
    </View>
  );
}

export function Notice({ tone, title, text }: { tone: Tone; title?: string; text: string }) {
  const colors = useColors();
  const { bg, fg } = toneColors(tone);
  return (
    <View accessible style={[css.notice, { backgroundColor: colors[bg] }]}>
      <Icon name="alert" size={20} color={fg} />
      <View style={css.grow}>
        {!!title && (
          <Txt kind="strong" color={fg}>
            {title}
          </Txt>
        )}
        <Txt color={fg}>{text}</Txt>
      </View>
    </View>
  );
}

export function Loading() {
  const colors = useColors();
  return (
    <View style={css.state} accessibilityLabel="Chargement" accessibilityRole="progressbar">
      <ActivityIndicator size="large" color={colors['marine-text']} />
    </View>
  );
}
/** The shape of what is being read, in place of a wheel: nothing jumps when it arrives. Still, for whoever wants no motion. */
export function Outline({ cards = 5 }: { cards?: number }) {
  const colors = useColors();
  const bar = (width: `${number}%`, height: number) => <View style={{ width, height, borderRadius: 6, backgroundColor: colors['surface-3'] }} />;
  return (
    <View accessible accessibilityLabel="Chargement" accessibilityRole="progressbar" style={{ paddingHorizontal: 16, gap: 10 }}>
      {Array.from({ length: cards }, (_, index) => (
        <View key={index} style={[css.card, { gap: 10, backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={css.between}>
            {bar(index % 2 ? '45%' : '55%', 16)}
            {bar('20%', 16)}
          </View>
          {bar(index % 2 ? '70%' : '60%', 12)}
          {bar('35%', 20)}
        </View>
      ))}
    </View>
  );
}
/** A whole page being read. */
export const PageOutline = () => (
  <View style={{ paddingTop: 16 }}>
    <Outline />
  </View>
);
export function Empty({ title, text, icon = 'inbox', children }: { title: string; text?: string; icon?: IconName; children?: ReactNode }) {
  return (
    <View style={css.state}>
      <Icon name={icon} size={36} color="text-3" />
      <Txt kind="heading" style={css.center}>
        {title}
      </Txt>
      {!!text && (
        <Txt color="text-2" style={css.center}>
          {text}
        </Txt>
      )}
      {children}
    </View>
  );
}
export function Failure({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { title, text, retry } = troubleOf(error);
  return (
    <Empty title={title} text={text} icon={title === 'Connexion impossible' ? 'offline' : 'alert'}>
      {retry && <Button label="Réessayer" look="secondary" onPress={onRetry} />}
    </Empty>
  );
}

export const css = StyleSheet.create({
  page: { padding: 16, gap: 16 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: CARD_PADDING, gap: 12, overflow: 'hidden' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  center: { textAlign: 'center' },
  // Two lines when it must: what it says is never cut.
  badge: { alignSelf: 'flex-start', flexShrink: 1, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 14 },
  button: {
    minHeight: TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
  },
  compact: { flexGrow: 1, gap: 6, paddingHorizontal: 10 },
  floating: { position: 'absolute', right: 16 },
  float: { borderRadius: 24, paddingHorizontal: 20, elevation: 4 },
  row: { minHeight: TARGET, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: ROW_PADDING },
  inRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  stat: { flexGrow: 1, flexBasis: '45%', borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 14, gap: 2 },
  whole: { flexBasis: '100%' },
  fit: { flexShrink: 1 },
  // A long label takes a second line rather than leave the button.
  pressed: { flexShrink: 1, textAlign: 'center', paddingVertical: 6 },
  fact: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16 },
  value: { flexShrink: 1, fontVariant: ['tabular-nums'] },
  chipsBox: { flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 4 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, borderWidth: 1 },
  segments: { flexDirection: 'row', marginHorizontal: 16, borderBottomWidth: 1 },
  // Each as wide as its name asks, the room left shared between them.
  segment: { flexGrow: 1, minHeight: TARGET, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  under: { position: 'absolute', left: 6, right: 6, bottom: -1, height: 3, borderRadius: 2 },
  field: { gap: 6 },
  input: { minHeight: TARGET, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 8 },
  search: { paddingLeft: 12 },
  typed: { flex: 1, minHeight: TARGET, paddingHorizontal: 12, fontSize: 16 },
  long: { minHeight: 112, paddingVertical: 12, textAlignVertical: 'top' },
  eye: { width: TARGET, height: TARGET, alignItems: 'center', justifyContent: 'center' },
  notice: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: 12 },
  state: { alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 48, paddingHorizontal: 24 },
});
