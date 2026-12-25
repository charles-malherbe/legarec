import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { feel } from '../lib/feel';
import type { IconName } from './icons';
import { Icon, Txt } from './kit';
import { useColors } from './theme';

export interface Shortcut {
  label: string;
  icon: IconName;
  onPress: () => void;
}
const WIDTH = 96;
/** The only line left open: pulling another one closes it. */
let closeLast: (() => void) | null = null;

/**
 * A line of a list, pulled to the left to show its shortcut, which is then pressed: pulling alone never does anything.
 * The line itself offers the same to a screen reader (`spokenShortcut`).
 */
export function SwipeRow({ shortcut, children }: { shortcut: Shortcut; children: ReactNode }) {
  const colors = useColors();
  /** Drawn only while the line is pulled: a long list does not carry one more button per line, nor a closed line its corners. */
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(false);
  const x = useSharedValue(0);
  const from = useSharedValue(0);
  const close = () => {
    x.set(
      withTiming(0, undefined, (finished) => {
        if (finished) scheduleOnRN(setShown, false);
      }),
    );
    setOpen(false);
  };
  const begin = () => {
    if (closeLast !== close) closeLast?.();
    closeLast = null;
    setShown(true);
  };
  const end = (stays: boolean) => {
    setOpen(stays);
    if (!stays) return;
    closeLast = close;
    feel('held');
  };
  const pull = usePanGesture({
    // Closed, it goes one way only; up or down belongs to the list.
    activeOffsetX: open ? [-16, 16] : -16,
    failOffsetY: [-12, 12],
    onActivate: () => {
      'worklet';
      from.set(x.get());
      scheduleOnRN(begin);
    },
    onUpdate: (event) => {
      'worklet';
      x.set(Math.min(0, Math.max(-WIDTH, from.get() + event.translationX)));
    },
    onDeactivate: (event) => {
      'worklet';
      const stays = x.get() + event.velocityX * 0.1 < -WIDTH / 2;
      x.set(
        withTiming(stays ? -WIDTH : 0, undefined, (finished) => {
          if (finished && !stays) scheduleOnRN(setShown, false);
        }),
      );
      scheduleOnRN(end, stays);
    },
  });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return (
    <View>
      {shown && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={shortcut.label}
          onPress={() => {
            close();
            shortcut.onPress();
          }}
          android_ripple={{ color: 'rgba(255,255,255,0.25)' }}
          style={[css.shortcut, { backgroundColor: colors.marine }]}
        >
          <Icon name={shortcut.icon} color="on-primary" />
          <Txt kind="label" color="on-primary">
            {shortcut.label}
          </Txt>
        </Pressable>
      )}
      <GestureDetector gesture={pull}>
        <Animated.View style={moved}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

/** The shortcut of a line, among the actions that a screen reader lists for it. */
export const spokenShortcut = (shortcut: Shortcut | undefined) =>
  shortcut && {
    accessibilityActions: [{ name: 'shortcut', label: shortcut.label }],
    onAccessibilityAction: ({ nativeEvent }: { nativeEvent: { actionName: string } }) => {
      if (nativeEvent.actionName === 'shortcut') shortcut.onPress();
    },
  };

const css = StyleSheet.create({
  // Under the line, whose card is as round as it is; a gap of 8 is left between them.
  shortcut: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: WIDTH - 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    overflow: 'hidden',
  },
});
