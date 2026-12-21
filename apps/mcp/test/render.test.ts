import { describe, expect, it } from 'vitest';
import { renderCase, renderCreditor, renderDashboard, renderSearch, renderWhoami } from '../src/render';
import { CASE, CREDITOR, DASHBOARD, WHOAMI } from './fixtures';

describe('rendering', () => {
  it('writes who is connected', () => {
    expect(renderWhoami(WHOAMI)).toBe('## Compte Legarec\n- Nom : Camille Martin\n- Rôle : Gestionnaire de créances\n- Cabinet : Cabinet Exemple');
  });

  it('lists the hits with their key, or says there are none', () => {
    const text = renderSearch('dupont', {
      hits: [
        { kind: 'DEBTOR', key: 'c_123', title: 'Boulangerie Dupont', detail: 'D-2026-0042' },
        { kind: 'CREDITOR', key: 'k_9', title: 'Fournil SAS', detail: '987 654 321' },
      ],
    });
    expect(text).toContain('## Résultats pour « dupont » (2)');
    expect(text).toContain('- Débiteur — **Boulangerie Dupont** — D-2026-0042 (clé : `c_123`)');
    expect(text).toContain('- Créancier — **Fournil SAS**');
    expect(renderSearch('zz', { hits: [] })).toBe('Aucun résultat pour « zz » dans les dossiers que vous lisez.');
  });

  it('draws a case with its facts, its invoice table, its steps and its link', () => {
    const text = renderCase(CASE);
    expect(text).toContain('## Dossier D-2026-0042 — Boulangerie Dupont');
    expect(text).toContain('- Statut : Relance en cours');
    expect(text).toContain('- Total dû : 1 250.00 €');
    expect(text).toContain('| Numéro | Référence | Échéance | Retard | Reste dû | État |');
    // A pipe in a value does not break the table.
    expect(text).toContain('| F-001 | CMD\\|77 | 1 octobre 2026 | 81 jours | 750.00 € | Impayée |');
    expect(text).toContain('| F-002 | CMD-78 | 1 novembre 2026 | 1 jour |');
    expect(text).toContain('- 18 décembre 2026 : Relance envoyée par e-mail');
    expect(text).toContain('Ouvrir dans l’Espace : https://espace.legarec.fr/dossiers/c_123');
  });

  it('says when a case has no invoice nor step', () => {
    const text = renderCase({ ...CASE, invoices: [], history: [] });
    expect(text).toContain('### Factures (0)\nAucune facture.');
    expect(text).toContain('Aucune étape.');
  });

  it('draws a creditor with its mandate and debtors', () => {
    const text = renderCreditor(CREDITOR);
    expect(text).toContain('## Créancier Fournil SAS');
    expect(text).toContain('- SIREN : 987 654 321');
    expect(text).toContain('- Commission : 10,15 %');
    expect(text).toContain('| Boulangerie Dupont | 2 | 1 250.00 € | 81 jours | Relance en cours | `c_123` |');
    expect(text).toContain('Ouvrir dans l’Espace : https://espace.legarec.fr/creanciers/k_9');
  });

  it('draws the dashboard', () => {
    const text = renderDashboard(DASHBOARD);
    expect(text).toContain('## Tableau de bord — Mes dossiers');
    expect(text).toContain('- Au : 21 décembre 2026');
    expect(text).toContain('- 3 promesses de paiement échues');
    expect(text).toContain('| Boulangerie Dupont | 1 250.00 € |');
  });
});
