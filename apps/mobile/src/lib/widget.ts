import { requireOptionalNativeModule } from 'expo';

/**
 * The widget of the home screen (modules/legarec-widget): the numbers of the day, given to it each time the application reads
 * them, and nothing else. It calls no server: a session that locks itself after a while would leave it nothing to read.
 */
type Native = {
  show: (reminders: number, deposits: number | null) => void;
  clear: () => void;
  canAdd: () => boolean;
  add: () => boolean;
};
// Absent from the iPhone, for now.
const native = requireOptionalNativeModule<Native>('LegarecWidget');
/** A widget that fails never takes the application with it. */
const quietly = <T>(action: () => T, otherwise: T): T => {
  try {
    return action();
  } catch {
    return otherwise;
  }
};

/** `deposits`: null for who does not decide on them. */
export const showWidget = (reminders: number, deposits: number | null) => quietly(() => native?.show(reminders, deposits), undefined);
/** Signed out: the numbers go too. */
export const clearWidget = () => quietly(() => native?.clear(), undefined);
export const canAddWidget = () => quietly(() => native?.canAdd() ?? false, false);
/** False when the phone could not even ask. */
export const addWidget = () => quietly(() => native?.add() ?? false, false);
