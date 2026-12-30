import { requireOptionalNativeModule } from 'expo';

/**
 * The widgets of the home screen (modules/legarec-widget): the numbers of the day, given to them each time the application reads
 * them, and nothing else. They call no server: a session that locks itself after a while would leave them nothing to read.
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
  showFirm: (words: Record<string, string>, percent: number | null, at: number) => void;
  reserveFirm: () => void;
  clear: () => void;
  canAdd: () => boolean;
  add: (firm: boolean) => boolean;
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
/** The widget of the Director, in the words of `firmWords`, read at `at`. */
export const showFirmWidget = (words: Record<string, string>, percent: number | null, at: number) =>
  quietly(() => native?.showFirm(words, percent, at), undefined);
/** For anyone else, it only says for whom it is. */
export const reserveFirmWidget = () => quietly(() => native?.reserveFirm(), undefined);
/** Signed out: the numbers go too. */
export const clearWidget = () => quietly(() => native?.clear(), undefined);
export const canAddWidget = () => quietly(() => native?.canAdd() ?? false, false);
/** False when the phone could not even ask. */
export const addWidget = (firm = false) => quietly(() => native?.add(firm) ?? false, false);
