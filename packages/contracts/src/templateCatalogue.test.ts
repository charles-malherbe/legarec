import { expect, it } from 'vitest';
import { TEMPLATE_CATALOGUE } from './templateCatalogue';

/** No electronic signature (question 76, 25/11/2026): a plan is accepted online in the debtor's space, a contract signed on paper. */
it('never promises an electronic signature', () => {
  for (const entry of TEMPLATE_CATALOGUE)
    expect(`${entry.usedBy} ${entry.subject ?? ''} ${entry.body}`, entry.id).not.toMatch(/signature électronique|signer électroniquement|signez/iu);
  expect(TEMPLATE_CATALOGUE.find((entry) => entry.name === 'Proposition d’échéancier')?.body).toMatch(/acceptez-le en ligne sur \{paiement\.lien\}/u);
});
