import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { feel } from '../lib/feel';
import { Txt } from './kit';
import { useColors } from './theme';

export interface Shortcut {
  label: string;
  onPress: () => void;
}
/** « Reporter », the longest label, on one line whatever the size of the letters. */
const widthOf = (grown: number) => Math.max(96, Math.round(64 * grown + 24));
/** The only line left open: pulling another one closes it. */
let closeLast: (() => void) | null = null;

/**
 * A line of a list, pulled to the left to show its shortcut, which is then pressed: pulling alone never does anything.
 * Pulled to the right, it shows `other`, when it has one. The line itself offers the same to a screen reader (`spokenShortcut`).
 */
export function SwipeRow({ shortcut, other, children }: { shortcut: Shortcut; other?: Shortcut; children: ReactNode }) {
  const { fontScale } = useWindowDimensions();
  const width = widthOf(fontScale);
  /** How far it goes to the right: nowhere without a second shortcut. */
  const far = other ? width : 0;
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
    // Closed and with one shortcut, it goes one way only; up or down belongs to the list.
    activeOffsetX: open || other ? [-16, 16] : -16,
    failOffsetY: [-12, 12],
    onActivate: () => {
      'worklet';
      from.set(x.get());
      scheduleOnRN(begin);
    },
    onUpdate: (event) => {
      'worklet';
      x.set(Math.min(far, Math.max(-width, from.get() + event.translationX)));
    },
    onDeactivate: (event) => {
      'worklet';
      const thrown = x.get() + event.velocityX * 0.1;
      const to = thrown < -width / 2 ? -width : far > 0 && thrown > far / 2 ? far : 0;
      const stays = to !== 0;
      x.set(
        withTiming(to, undefined, (finished) => {
          if (finished && !stays) scheduleOnRN(setShown, false);
        }),
      );
      scheduleOnRN(end, stays);
    },
  });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return (
    <View>
      {shown && <Under shortcut={shortcut} side="right" width={width} close={close} />}
      {shown && other && <Under shortcut={other} side="left" width={width} close={close} />}
      <GestureDetector gesture={pull}>
        <Animated.View style={moved}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

/** What a pulled line leaves room for, on one of its sides: the line itself hides the other one. */
function Under({ shortcut, side, width, close }: { shortcut: Shortcut; side: 'left' | 'right'; width: number; close: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={shortcut.label}
      onPress={() => {
        close();
        shortcut.onPress();
      }}
      android_ripple={{ color: 'rgba(255,255,255,0.25)' }}
      style={[css.shortcut, side === 'left' ? css.left : css.right, { width: width - 8, backgroundColor: colors.marine }]}
    >
      <Txt kind="label" color="on-primary" style={{ textAlign: 'center' }}>
        {shortcut.label}
      </Txt>
    </Pressable>
  );
}

/** The shortcuts of a line, among the actions that a screen reader lists for it. */
export const spokenShortcut = (shortcut: Shortcut | undefined, other?: Shortcut) =>
  shortcut && {
    accessibilityActions: [{ name: 'shortcut', label: shortcut.label }, ...(other ? [{ name: 'other', label: other.label }] : [])],
    onAccessibilityAction: ({ nativeEvent }: { nativeEvent: { actionName: string } }) => {
      if (nativeEvent.actionName === 'shortcut') shortcut.onPress();
      if (nativeEvent.actionName === 'other') other?.onPress();
    },
  };

const css = StyleSheet.create({
  // Under the line, whose card is as round as it is; a gap of 8 is left between them.
  shortcut: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  left: { left: 0 },
  right: { right: 0 },
});
