import { useQueryClient } from '@tanstack/react-query';
import { useNetworkState } from 'expo-network';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Txt } from '../ui/kit';
import { useColors } from '../ui/theme';

/** Said as soon as the phone loses its network; what is on the screen is read again when it comes back, without a gesture. */
export function Offline() {
  const colors = useColors();
  const client = useQueryClient();
  const { bottom } = useSafeAreaInsets();
  const offline = useNetworkState().isConnected === false;
  useEffect(() => {
    if (!offline) return;
    return () => void client.refetchQueries({ type: 'active', stale: true });
  }, [client, offline]);
  if (!offline) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, bottom: bottom + 84, alignItems: 'center' }}>
      <View
        accessible
        accessibilityLiveRegion="polite"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderRadius: 20,
          backgroundColor: colors.nuit,
        }}
      >
        <Icon name="offline" size={18} color="on-primary" />
        <Txt kind="small" color="on-primary">
          Hors connexion
        </Txt>
      </View>
    </View>
  );
}
