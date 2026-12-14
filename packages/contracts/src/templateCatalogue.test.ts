import { expect, it } from 'vitest';
import { TEMPLATE_CATALOGUE } from './templateCatalogue';

/**
 * A plan is signed online in the debtor's space with a one-time code (question 449, 12/12/2026, which replaces the « no
 * electronic signature » of question 76 for plans only); a contract is still signed on paper. Only the proposal of a plan
 * asks for a signature, and none promises a qualified electronic signature.
 */
it('asks for a signature online for the proposal of a plan only', () => {
  const proposal = TEMPLATE_CATALOGUE.find((entry) => entry.name === 'Proposition d’échéancier');
  for (const entry of TEMPLATE_CATALOGUE.filter((item) => item !== proposal))
    expect(`${entry.usedBy} ${entry.subject ?? ''} ${entry.body}`, entry.id).not.toMatch(/signature électronique|signer électroniquement|signez/iu);
  expect(`${proposal?.subject ?? ''} ${proposal?.body ?? ''}`).not.toMatch(/signature électronique|signer électroniquement/iu);
  expect(proposal?.body).toMatch(/signez-le en ligne sur \{\{paiement\.lien\}\}/u);
});
