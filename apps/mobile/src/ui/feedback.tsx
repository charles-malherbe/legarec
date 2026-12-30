import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { feel } from '../lib/feel';
import { ApiError, OfflineError, troubleOf } from '../lib/client';
import { RefusedError } from '../lib/refusals';
import { Toggle } from './forms';
import { READABLE } from './gutter';
import { Button, css, Fact, Field, Icon, Problem, Txt } from './kit';
import { useColors } from './theme';
import { EvenLines } from './even';

/**
 * A window over the page, from the bottom of the screen: a form, a choice, a confirmation. « Retour » closes it, or its
 * title pulled down, unless it is `busy`.
 */
export function Sheet(props: { title: string; description?: string; onClose: () => void; busy?: boolean; children: ReactNode; foot?: ReactNode }) {
  const { title, description, onClose, busy = false, children, foot } = props;
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const close = () => {
    if (!busy) onClose();
  };
  const { height } = useWindowDimensions();
  const y = useSharedValue(0);
  const pulledAway = () => {
    close();
    // Its owner may keep it open: it comes back up.
    y.set(withDelay(400, withTiming(0)));
  };
  const pull = usePanGesture({
    enabled: !busy,
    activeOffsetY: 8,
    onUpdate: (event) => {
      'worklet';
      y.set(Math.max(0, event.translationY));
    },
    onDeactivate: (event) => {
      'worklet';
      if (y.get() < PULLED && event.velocityY < THROWN) y.set(withTiming(0));
      else
        y.set(
          withTiming(height, { duration: 180 }, (finished) => {
            if (finished) scheduleOnRN(pulledAway);
          }),
        );
    },
  });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  return (
    <Modal transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      {/* A window of its own for Android: the gestures of the page do not reach it. */}
      <GestureHandlerRootView style={css.grow}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={sheet.over}>
          <Pressable accessibilityLabel="Fermer" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={close} />
          <Animated.View accessibilityViewIsModal style={[sheet.box, { backgroundColor: colors.surface, marginTop: insets.top + 24 }, moved]}>
            <GestureDetector gesture={pull}>
              <View collapsable={false} style={[sheet.head, { borderBottomColor: colors.border }]}>
                <View style={[sheet.grip, { backgroundColor: colors['border-strong'] }]} />
                <View style={css.between}>
                  <View style={css.grow}>
                    <Txt kind="heading">{title}</Txt>
                    {!!description && <Txt kind="small">{description}</Txt>}
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel="Fermer" disabled={busy} onPress={close} style={css.eye}>
                    <Icon name="close" />
                  </Pressable>
                </View>
              </View>
            </GestureDetector>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={sheet.content} style={sheet.scroll}>
              <EvenLines>{children}</EvenLines>
            </ScrollView>
            <View style={[sheet.foot, { paddingBottom: insets.bottom + 12, borderTopColor: colors.border }]}>{foot}</View>
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

/** How far, in points, or how fast, in points a second, the title is pulled for the window to close. */
const PULLED = 120;
const THROWN = 900;

export interface ConfirmRequest {
  title: string;
  body: string;
  tone?: 'primary' | 'danger';
  confirmLabel?: string;
  cancelLabel?: string;
  /** What is about to be done, line by line. */
  details?: { k: string; v: string }[];
  reasonLabel?: string;
  reasonPlaceholder?: string;
  reasonHelp?: string;
  /** Characters the reason needs, spaces around it left out (1 by default). */
  reasonMinLength?: number;
  /** Exact text to type before what cannot be undone. */
  typeToConfirm?: { label: string; expected: string };
  check?: { label: string; description?: string; required?: boolean };
  /** The window stays open, and says so, when it rejects. */
  onConfirm: (reason: string, checked: boolean) => void | Promise<unknown>;
}
export interface ToastMessage {
  message: string;
  tone?: 'success' | 'danger' | 'info';
  undo?: () => void;
}

const Feedback = createContext<{ confirm: (request: ConfirmRequest) => void; toast: (message: ToastMessage) => void } | null>(null);
const useFeedback = () => {
  const feedback = use(Feedback);
  if (!feedback) throw new Error('No FeedbackProvider');
  return feedback;
};
/** Every change of a case is confirmed with its summary, as on the web portal. */
export const useConfirm = () => useFeedback().confirm;
export const useToast = () => useFeedback().toast;

const SHOWN_MS = 5000;
/** « Annuler » needs time to be read, then reached. */
const UNDO_MS = 10_000;
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<{ id: number; ask: ConfirmRequest } | null>(null);
  const [shown, setShown] = useState<ToastMessage | null>(null);
  const confirm = useCallback((ask: ConfirmRequest) => setRequest((last) => ({ id: (last?.id ?? 0) + 1, ask })), []);
  const toast = useCallback((message: ToastMessage) => {
    setShown(message);
    if (message.tone !== 'info') feel(message.tone === 'danger' ? 'failed' : 'done');
    AccessibilityInfo.announceForAccessibility(message.message);
  }, []);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), shown.undo ? UNDO_MS : SHOWN_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  const value = useMemo(() => ({ confirm, toast }), [confirm, toast]);
  return (
    <Feedback value={value}>
      {children}
      {shown && <ToastBar {...shown} onClose={() => setShown(null)} />}
      {request && (
        <ConfirmSheet
          key={request.id}
          {...request.ask}
          // Another confirmation may have been asked meanwhile: that one stays.
          onClose={() => setRequest((current) => (current?.id === request.id ? null : current))}
        />
      )}
    </Feedback>
  );
}

function ConfirmSheet(props: ConfirmRequest & { onClose: () => void }) {
  const { title, body, tone = 'primary', confirmLabel = 'Confirmer', cancelLabel = 'Annuler', details = [], onConfirm, onClose } = props;
  const { reasonLabel, reasonPlaceholder = 'Précisez le motif…', reasonHelp = 'Obligatoire · conservé dans le journal d’audit', reasonMinLength = 1 } = props;
  const { typeToConfirm, check } = props;
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const blocked =
    (!!reasonLabel && reason.trim().length < reasonMinLength) ||
    (!!typeToConfirm && typed.trim() !== typeToConfirm.expected) ||
    (!!check?.required && !checked);
  const run = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await onConfirm(reason.trim(), checked);
      onClose();
    } catch (error) {
      setFailed(failureText(error));
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={title}
      busy={busy}
      onClose={onClose}
      foot={
        <>
          <Button label={confirmLabel} look={tone === 'danger' ? 'danger' : 'primary'} busy={busy} disabled={blocked} onPress={() => void run()} />
          <Button label={cancelLabel} look="secondary" disabled={busy} onPress={onClose} />
        </>
      }
    >
      <Txt color="text-2">{body}</Txt>
      {details.length > 0 && (
        <View style={{ gap: 8 }}>
          {details.map((item, index) => (
            <Fact key={`${index}-${item.k}`} label={item.k} value={item.v} />
          ))}
        </View>
      )}
      {!!reasonLabel && <Field label={reasonLabel} help={reasonHelp} placeholder={reasonPlaceholder} multiline value={reason} onChangeText={setReason} />}
      {typeToConfirm && (
        <Field label={typeToConfirm.label} value={typed} onChangeText={setTyped} autoCapitalize="none" autoCorrect={false} autoComplete="off" />
      )}
      {check && <Toggle label={check.label} description={check.description} value={checked} onChange={setChecked} />}
      {!!failed && <Problem text={failed} />}
    </Sheet>
  );
}

/** Why a change was not made. Without an answer, nobody knows: sent again as it is, it is still made once only. */
export function failureText(error: unknown): string {
  if (error instanceof RefusedError) return error.message;
  if (error instanceof OfflineError) return 'Le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez : l’action ne sera faite qu’une fois.';
  if (error instanceof ApiError && error.code === 'PROOF_REQUIRED') return 'Votre identité n’a pas été confirmée. Rien n’a été enregistré.';
  if (error instanceof ApiError && error.status === 409)
    return 'Rien n’a été enregistré : ce contenu a changé entre-temps. Fermez cette fenêtre et vérifiez avant de recommencer.';
  if (error instanceof ApiError && [403, 404, 426, 429].includes(error.status)) return `${troubleOf(error).title}. Rien n’a été enregistré.`;
  return 'L’action n’a pas abouti. Réessayez dans quelques instants.';
}

function ToastBar({ message, tone = 'success', undo, onClose }: ToastMessage & { onClose: () => void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[sheet.toastBox, { bottom: insets.bottom + 72 }]}>
      <View style={[sheet.toast, { backgroundColor: colors[`${tone}-bg`], borderColor: colors[`${tone}-fg`] }]}>
        <Icon name={tone === 'success' ? 'check' : 'alert'} size={20} color={`${tone}-fg`} />
        <Txt kind="strong" color={`${tone}-fg`} style={css.grow}>
          {message}
        </Txt>
        {undo ? (
          <Button
            label="Annuler"
            look="link"
            onPress={() => {
              onClose();
              undo();
            }}
          />
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel="Fermer le message" onPress={onClose} style={css.eye}>
            <Icon name="close" size={18} color={`${tone}-fg`} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

const sheet = StyleSheet.create({
  over: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,27,77,0.5)' },
  box: { width: '100%', maxWidth: READABLE, alignSelf: 'center', flexShrink: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16, overflow: 'hidden' },
  head: { paddingLeft: 16, paddingRight: 4, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  grip: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, marginTop: 8, marginRight: 12 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { padding: 16, gap: 16 },
  foot: { paddingHorizontal: 16, paddingTop: 12, gap: 8, borderTopWidth: StyleSheet.hairlineWidth },
  toastBox: { position: 'absolute', left: 12, right: 12 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingLeft: 14, paddingRight: 4, borderRadius: 12, borderWidth: 1 },
});
