import { shellData } from '@legarec/contracts';
import { Tabs } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApi } from '../../lib/data';
import { hasActions, menuOf } from '../../lib/menu';
import { useUser } from '../../lib/session';
import type { IconName } from '../../ui/icons';
import { useGutter } from '../../ui/gutter';
import { Icon } from '../../ui/kit';
import { Mark } from '../../ui/Mark';
import { useColors } from '../../ui/theme';

const TABS: [name: string, title: string, icon: IconName][] = [
  ['index', 'Accueil', 'home'],
  ['debiteurs', 'Débiteurs', 'users'],
  ['creanciers', 'Créanciers', 'building'],
  ['menu', 'Menu', 'menu'],
];
export default function TabsLayout() {
  const colors = useColors();
  const gutter = useGutter();
  const { bottom } = useSafeAreaInsets();
  const user = useUser();
  const waiting = hasActions(menuOf(user, useApi(shellData, '/shell').data?.counts));
  return (
    <Tabs
      // The pages keep to the middle of a large screen, never the blue bar above them. The home page sees to it by itself.
      screenLayout={({ route, children }) => (route.name === 'index' ? children : <View style={{ flex: 1, paddingHorizontal: gutter }}>{children}</View>)}
      screenOptions={{
        headerStyle: { backgroundColor: colors.nuit },
        headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontWeight: '700' },
        headerRight: Mark,
        headerRightContainerStyle: { paddingRight: 16 },
        tabBarHideOnKeyboard: true,
        tabBarLabelPosition: 'below-icon',
        tabBarIconStyle: css.pill,
        tabBarStyle: { height: 72 + bottom, paddingTop: 4, backgroundColor: colors.surface, borderTopColor: colors.border },
      }}
    >
      {TABS.map(([name, title, icon]) => {
        const dot = name === 'menu' && waiting;
        return (
          <Tabs.Screen
            key={name}
            name={name}
            options={{
              title,
              headerShown: name !== 'index',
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
const css = StyleSheet.create({
  pill: { width: 60, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 3, right: 13, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  name: { fontSize: 12, lineHeight: 16, marginTop: 3 },
});
