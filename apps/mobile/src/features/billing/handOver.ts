/** « Préparer l’avoir » of a remittance: the invoice, the reason and the commission go to the form in memory, never in an address. */
export interface CreditNotePrefill {
  invoice: string;
  reason: string;
  /** A reprise: the commission billed on the cheque, before tax, typed on the line of the commission. */
  commission?: number;
}
let waiting: CreditNotePrefill | null = null;
export const handOver = (prefill: CreditNotePrefill) => {
  waiting = prefill;
};
/** Read once: a form opened later starts empty. */
export const takeOver = () => {
  const taken = waiting;
  waiting = null;
  return taken;
};
