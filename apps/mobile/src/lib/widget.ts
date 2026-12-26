import { requireOptionalNativeModule } from 'expo';

/**
 * The widget of the home screen (modules/legarec-widget): the numbers of the day, given to it each time the application reads
 * them, and nothing else. It calls no server: a session that locks itself after a while would leave it nothing to read.
 */
export interface WidgetCounts {
  reminders: number;
  /** Null for who does not decide on them. */
  deposits: number | null;
  calls: number;
  emails: number;
  sms: number;
  litigation: number;
}
type Native = {
  show: (counts: Partial<Record<keyof WidgetCounts, number>>) => void;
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

export const showWidget = ({ deposits, ...counts }: WidgetCounts) =>
  quietly(() => native?.show(deposits === null ? counts : { ...counts, deposits }), undefined);
/** Signed out: the numbers go too. */
export const clearWidget = () => quietly(() => native?.clear(), undefined);
export const canAddWidget = () => quietly(() => native?.canAdd() ?? false, false);
/** False when the phone could not even ask. */
export const addWidget = () => quietly(() => native?.add() ?? false, false);
