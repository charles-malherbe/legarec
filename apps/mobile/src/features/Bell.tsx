import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useShell } from '../lib/data';
import { css, Icon } from '../ui/kit';
import { Mark } from '../ui/Mark';
import { useColors } from '../ui/theme';

/** The right end of the bar of the home page: the bell, then « L. » where it is on every other page. */
export function BellAndMark() {
  const colors = useColors();
  const unread = useShell().data?.notifications.filter((item) => item.unread).length ?? 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={unread ? `Notifications, ${unread} non lues` : 'Notifications'}
        onPress={() => router.push('/notifications')}
        style={css.eye}
      >
        <Icon name="bell" size={26} color="on-primary" />
        {unread > 0 && (
          <View
            style={{
              position: 'absolute',
              top: 9,
              right: 10,
              width: 13,
              height: 13,
              borderRadius: 7,
              borderWidth: 2,
              borderColor: colors.nuit,
              backgroundColor: '#FFFFFF',
            }}
          />
        )}
      </Pressable>
      <Mark />
    </View>
  );
}
