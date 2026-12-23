import { Tabs } from 'expo-router';
import { Icon } from '../../ui/kit';
import type { IconName } from '../../ui/icons';
import { useColors } from '../../ui/theme';

const TABS: [name: string, title: string, icon: IconName][] = [
  ['index', 'Accueil', 'home'],
  ['debiteurs', 'Débiteurs', 'users'],
  ['creanciers', 'Créanciers', 'building'],
  ['menu', 'Menu', 'menu'],
];
export default function TabsLayout() {
  const colors = useColors();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.nuit },
        headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontWeight: '700' },
        sceneStyle: { backgroundColor: colors['surface-2'] },
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarActiveTintColor: colors['marine-text'],
        tabBarInactiveTintColor: colors['text-3'],
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}
    >
      {TABS.map(([name, title, icon]) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{ title, tabBarIcon: ({ focused }) => <Icon name={icon} size={24} color={focused ? 'marine-text' : 'text-3'} /> }}
        />
      ))}
    </Tabs>
  );
}
