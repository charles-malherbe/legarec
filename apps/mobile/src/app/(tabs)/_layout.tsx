import { Tabs } from 'expo-router';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BellAndMark } from '../../features/Bell';
import { useShell } from '../../lib/data';
import { hasActions, menuOf } from '../../lib/menu';
import { useUser } from '../../lib/session';
import type { IconName } from '../../ui/icons';
import { PILL, tabsOf, useBarHeight, useCardEdge } from '../../ui/bar';
import { useGutter } from '../../ui/gutter';
import { Icon } from '../../ui/kit';
import { Mark } from '../../ui/Mark';
import { TabletBar } from '../../ui/TabletBar';
import { useColors } from '../../ui/theme';

const TABS: [name: string, title: string, icon: IconName][] = [
  ['index', 'Accueil', 'home'],
  ['debiteurs', 'Débiteurs', 'users'],
  ['creanciers', 'Créanciers', 'building'],
  ['menu', 'Menu', 'menu'],
];
const HomeEnd = () => <BellAndMark />;
export default function TabsLayout() {
  const colors = useColors();
  const gutter = useGutter();
  const barHeight = useBarHeight();
  const { width } = useWindowDimensions();
  const edge = useCardEdge();
  const tabs = edge === null ? null : tabsOf(width, edge);
  const { bottom } = useSafeAreaInsets();
  const user = useUser();
  const waiting = hasActions(menuOf(user, useShell({ live: true }).data?.counts));
  return (
    <Tabs
      // The pages keep to the middle of a large screen, never the blue bar above them. The home page sees to it by itself.
      screenLayout={({ route, children }) => (route.name === 'index' ? children : <View style={{ flex: 1, paddingHorizontal: gutter }}>{children}</View>)}
      screenOptions={{
        headerStyle: { backgroundColor: colors.nuit, height: barHeight },
        headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontWeight: '700' },
        headerRight: Mark,
        headerRightContainerStyle: { paddingRight: 16 },
        tabBarHideOnKeyboard: true,
        tabBarLabelPosition: 'below-icon',
        tabBarIconStyle: css.pill,
        tabBarStyle: {
          height: 72 + bottom,
          paddingTop: 4,
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          ...(tabs && { paddingHorizontal: tabs.margin }),
        },
      }}
    >
      {TABS.map(([name, title, icon], index) => {
        const home = name === 'index';
        const greeting = `Bonjour ${user.firstName}`;
        const dot = name === 'menu' && waiting;
        return (
          <Tabs.Screen
            key={name}
            name={name}
            options={{
              title,
              // The home page greets in the same bar, which goes on below it: no line between the two.
              ...(home && { headerTitle: greeting, headerRight: HomeEnd, headerShadowVisible: false }),
              // On a tablet, the two bars hold their content in line with the cards.
              ...(edge !== null && {
                header: () => <TabletBar title={home ? greeting : title} edge={edge} end={home ? <BellAndMark /> : <Mark />} flat={home} />,
              }),
              ...(tabs && { tabBarItemStyle: tabStyle(tabs, index) }),
              sceneStyle: { backgroundColor: colors['surface-2'] },
              tabBarAccessibilityLabel: dot ? `${title}, des actions vous attendent` : title,
              tabBarIcon: ({ focused }) => (
                <View style={[css.pill, focused && { backgroundColor: colors['bleu-pale'] }]}>
                  <Icon name={icon} size={24} color={focused ? 'marine-text' : 'text-3'} />
                  {dot && <View style={[css.dot, { backgroundColor: colors.or, borderColor: colors.surface }]} />}
                </View>
              ),
              // The bar keeps its height: its names grow a little with the text of the phone, not beyond their room.
              tabBarLabel: ({ focused }) => (
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  style={[css.name, { color: colors[focused ? 'marine-text' : 'text-3'], fontWeight: focused ? '700' : '500' }]}
                >
                  {title}
                </Text>
              ),
            }}
          />
        );
      })}
    </Tabs>
  );
}
/** Each keeps the whole height for the finger; the blank of the first and of the last is on the side of the others. */
const tabStyle = ({ inner, outer, blank }: ReturnType<typeof tabsOf>, index: number) => ({
  flex: 1,
  flexGrow: 0,
  flexShrink: 0,
  flexBasis: index === 0 || index === TABS.length - 1 ? outer : inner,
  paddingRight: index === 0 ? blank : 0,
  paddingLeft: index === TABS.length - 1 ? blank : 0,
});
const css = StyleSheet.create({
  pill: { width: PILL, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 3, right: 13, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  name: { fontSize: 12.5, lineHeight: 16, marginTop: 3 },
});
