import { notify } from '@legarec/platform';

/**
 * What the AI was asked is ready (28/12/2026): said by a notification of the computer when the window of Legarec is not the
 * one looked at, as a summary of a call may take minutes. It only tells where to look: nothing is applied without a click,
 * and the words name no debtor. The notification follows « Ne pas déranger » as the others do.
 */
export function aiReady(what: string) {
  if (document.hasFocus()) return;
  void notify('Assistant IA', what);
}
