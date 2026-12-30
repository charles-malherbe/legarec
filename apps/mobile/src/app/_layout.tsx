import '../lib/engine';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useEffectEvent, useState } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Arrivals } from '../features/Arrivals';
import { ProofOfIdentity } from '../features/ProofOfIdentity';
import { Offline } from '../features/Offline';
import { WithoutTcx } from '../features/calls/WithoutTcx';
import { WidgetFeed } from '../features/HomeWidget';
import { LockScreen } from '../features/LockScreen';
import { SignIn } from '../features/SignIn';
import { isLocked, queryClient, SessionProvider, useSession } from '../lib/session';
import { FeedbackProvider } from '../ui/feedback';
import { css, Failure } from '../ui/kit';
import { Mark } from '../ui/Mark';
import { useCardEdge } from '../ui/bar';
import { useGutter } from '../ui/gutter';
import { TabletBar } from '../ui/TabletBar';
import { ThemeProvider, useColors, useFamily } from '../ui/theme';

void SplashScreen.preventAutoHideAsync();

/** Opened by a link or a shortcut, a page has the home page under it: « Retour » leads there. */
export const unstable_settings = { initialRouteName: '(tabs)' };

export default function Root() {
  return (
    <GestureHandlerRootView>
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider>
          <Gate />
        </SafeAreaProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

/** No page exists without a session: signed out or locked, none of them is even mounted. */
function Gate() {
  const { data, error, isPending, refetch } = useSession();
  useEffect(() => {
    if (!isPending) void SplashScreen.hideAsync();
  }, [isPending]);
  // Once the server did not answer, that page stays until it does: a new try never blanks the screen.
  const [failure, setFailure] = useState<unknown>(null);
  const missed = data === undefined ? (error ?? failure) : null;
  if (missed !== failure) setFailure(missed);
  if (isPending && missed === null) return null;
  const locked = isLocked(data) ? data : null;
  const session = data && !isLocked(data) ? data : null;
  return (
    <ThemeProvider choice={session?.preferences.theme} font={session?.preferences.display.font}>
      <StatusBar style="light" />
      {session ? (
        <SessionProvider session={session}>
          <FeedbackProvider key={session.userId}>
            <Pages />
            <Offline />
            <Arrivals />
            <WidgetFeed />
            <WithoutTcx />
            <ProofOfIdentity />
          </FeedbackProvider>
        </SessionProvider>
      ) : locked ? (
        <LockScreen locked={locked} />
      ) : data === null ? (
        <SignIn />
      ) : (
        <Unreachable error={missed} retry={() => void refetch()} />
      )}
    </ThemeProvider>
  );
}

const RETRY_MS = 5000;
function Unreachable({ error, retry }: { error: unknown; retry: () => void }) {
  const colors = useColors();
  // The network often comes back by itself, as when the phone has just been switched on.
  const again = useEffectEvent(retry);
  useEffect(() => {
    const timer = setInterval(() => again(), RETRY_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <View style={[css.grow, { backgroundColor: colors.nuit }]}>
      <SafeAreaView style={[css.grow, { justifyContent: 'center', padding: 16 }]}>
        <View style={{ backgroundColor: colors.surface, borderRadius: 12 }}>
          <Failure error={error} onRetry={retry} />
        </View>
      </SafeAreaView>
    </View>
  );
}

function Pages() {
  const colors = useColors();
  const fontFamily = useFamily();
  const edge = useCardEdge();
  const gutter = useGutter();
  return (
    <Stack
      // The page keeps to the middle of a large screen, never the bar above it. The tabs see to it by themselves.
      screenLayout={({ route, children }) => (route.name === '(tabs)' ? children : <View style={[css.grow, { paddingHorizontal: gutter }]}>{children}</View>)}
      screenOptions={{
        headerStyle: { backgroundColor: colors.nuit },
        headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontFamily, fontWeight: '700' },
        headerBackButtonDisplayMode: 'minimal',
        headerRight: Mark,
        // Android draws the bar of a phone; it cannot move its arrow and its title in line with the cards of a tablet.
        ...(edge !== null && {
          header: ({ options, back, navigation }) => <TabletBar title={options.title ?? ''} edge={edge} onBack={back && (() => navigation.goBack())} />,
        }),
        contentStyle: { backgroundColor: colors['surface-2'] },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="recherche" options={{ title: 'Rechercher' }} />
      <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      <Stack.Screen name="debiteurs/[id]" options={{ title: 'Débiteur' }} />
      <Stack.Screen name="debiteurs/nouveau" options={{ title: 'Nouveau débiteur' }} />
      <Stack.Screen name="debiteurs/import" options={{ title: 'Importer des factures' }} />
      <Stack.Screen name="documents/index" options={{ title: 'Documents' }} />
      <Stack.Screen name="documents/ajouter" options={{ title: 'Ajouter un document' }} />
      <Stack.Screen name="documents/rediger" options={{ title: 'Rédiger un courrier' }} />
      <Stack.Screen name="documents/courriers" options={{ title: 'Suivi des courriers' }} />
      <Stack.Screen name="documents/corbeille" options={{ title: 'Corbeille' }} />
      <Stack.Screen name="depots" options={{ title: 'Dépôts à valider' }} />
      <Stack.Screen name="creanciers/index" options={{ title: 'Créanciers' }} />
      <Stack.Screen name="creanciers/[id]" options={{ title: 'Créancier' }} />
      <Stack.Screen name="creanciers/nouveau" options={{ title: 'Nouveau créancier' }} />
      <Stack.Screen name="creanciers/modifier" options={{ title: 'Modifier le créancier' }} />
      <Stack.Screen name="echeanciers/index" options={{ title: 'Échéanciers' }} />
      <Stack.Screen name="echeanciers/[id]" options={{ title: 'Échéancier' }} />
      <Stack.Screen name="appels/index" options={{ title: 'Appels' }} />
      <Stack.Screen name="appels/[id]" options={{ title: 'Appel' }} />
      <Stack.Screen name="e-mails/index" options={{ title: 'E-mails' }} />
      <Stack.Screen name="e-mails/[id]" options={{ title: 'E-mail' }} />
      <Stack.Screen name="e-mails/nouveau" options={{ title: 'Nouveau message' }} />
      <Stack.Screen name="sms/index" options={{ title: 'Conversations SMS' }} />
      <Stack.Screen name="sms/[id]" options={{ title: 'Conversation' }} />
      <Stack.Screen name="contentieux/index" options={{ title: 'Contentieux' }} />
      <Stack.Screen name="contentieux/[id]" options={{ title: 'Procédure' }} />
      <Stack.Screen name="enrichissement" options={{ title: 'Enrichissement' }} />
      <Stack.Screen name="equipe/index" options={{ title: 'Équipe' }} />
      <Stack.Screen name="equipe/[id]" options={{ title: 'Compte' }} />
      <Stack.Screen name="equipe/nouveau" options={{ title: 'Créer un compte' }} />
      <Stack.Screen name="facturation/index" options={{ title: 'Facturation' }} />
      <Stack.Screen name="facturation/[id]" options={{ title: 'Document' }} />
      <Stack.Screen name="facturation/nouveau" options={{ title: 'Créer un document' }} />
      <Stack.Screen name="facturation/avoir" options={{ title: 'Avoir' }} />
      <Stack.Screen name="tresorerie/index" options={{ title: 'Trésorerie' }} />
      <Stack.Screen name="tresorerie/[id]" options={{ title: 'Lot de reversements' }} />
      <Stack.Screen name="rapports" options={{ title: 'Rapports' }} />
      <Stack.Screen name="compte" options={{ title: 'Mon compte' }} />
      <Stack.Screen name="aide/index" options={{ title: 'Aide' }} />
      <Stack.Screen name="aide/[slug]" options={{ title: 'Aide' }} />
      <Stack.Screen name="parametres/index" options={{ title: 'Paramètres' }} />
      <Stack.Screen name="parametres/[section]" options={{ title: 'Paramètres' }} />
      <Stack.Screen name="parametres/champs-de-fusion" options={{ title: 'Champs de fusion' }} />
      <Stack.Screen name="parametres/modeles/[id]" options={{ title: 'Modèle' }} />
      <Stack.Screen name="parametres/modeles/e-mails/[id]" options={{ title: 'E-mail transactionnel' }} />
      <Stack.Screen name="parametres/techniques/index" options={{ title: 'Paramètres techniques' }} />
      <Stack.Screen name="parametres/techniques/[section]" options={{ title: 'Paramètres techniques' }} />
    </Stack>
  );
}
