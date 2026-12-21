import type { AssistantCase, AssistantCreditor, AssistantDashboard, assistantSearch, assistantWhoami } from '@legarec/contracts';
import type { z } from 'zod';

/** What Claude reads: compact French markdown. The same object goes, untouched, in `structuredContent`. */

/** A value of the API stays one line, and never breaks a table. */
const cell = (value: string) => value.replace(/\s+/gu, ' ').replace(/\|/gu, '\\|').trim() || '—';
const fact = (label: string, value: string) => `- ${cell(label)} : ${cell(value)}`;
const lines = (items: { label: string; value: string }[]) => items.map((item) => fact(item.label, item.value));
const table = (head: string[], rows: string[][]) =>
  rows.length === 0 ? [] : [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`)];
const days = (n: number) => (n <= 0 ? 'à échéance' : n === 1 ? '1 jour' : `${n.toLocaleString('fr-FR')} jours`);
const join = (parts: (string | string[])[]) =>
  parts
    .flat()
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();

const KINDS = { DEBTOR: 'Débiteur', CREDITOR: 'Créancier', INVOICE: 'Facture' } as const;

export const renderWhoami = (me: z.infer<typeof assistantWhoami>) =>
  join(['## Compte Legarec', fact('Nom', me.name), fact('Rôle', me.role), fact('Cabinet', me.firm)]);

export const renderSearch = (query: string, result: z.infer<typeof assistantSearch>) => {
  if (result.hits.length === 0) return `Aucun résultat pour « ${cell(query)} » dans les dossiers que vous lisez.`;
  return join([
    `## Résultats pour « ${cell(query)} » (${result.hits.length})`,
    ...result.hits.map((hit) => `- ${KINDS[hit.kind]} — **${cell(hit.title)}** — ${cell(hit.detail)} (clé : \`${hit.key}\`)`),
    '',
    'Pour le détail : `legarec_dossier` avec la clé d’un débiteur ou d’une facture, `legarec_creancier` avec celle d’un créancier.',
  ]);
};

export const renderCase = (c: AssistantCase) =>
  join([
    `## Dossier ${cell(c.reference)} — ${cell(c.debtor)}`,
    fact('Débiteur', c.debtor),
    fact('Identifiant', c.identifier),
    fact('Créancier', c.creditor),
    fact('Statut', c.status),
    fact('Gestionnaire', c.officer),
    ...lines(c.facts),
    '',
    `### Factures (${c.invoices.length})`,
    c.invoices.length === 0
      ? ['Aucune facture.']
      : table(
          ['Numéro', 'Référence', 'Échéance', 'Retard', 'Reste dû', 'État'],
          c.invoices.map((i) => [i.number, i.reference, i.due, days(i.daysLate), i.left, i.state]),
        ),
    '',
    '### Dernières étapes',
    c.history.length === 0 ? ['Aucune étape.'] : c.history.map((step) => `- ${cell(step.date)} : ${cell(step.title)}`),
    '',
    `Ouvrir dans l’Espace : ${c.url}`,
  ]);

export const renderCreditor = (c: AssistantCreditor) =>
  join([
    `## Créancier ${cell(c.name)}`,
    fact('SIREN', c.siren),
    ...lines(c.facts),
    '',
    '### Mandat',
    c.mandate.length === 0 ? ['Aucune condition renseignée.'] : lines(c.mandate),
    '',
    `### Principaux débiteurs (${c.debtors.length})`,
    c.debtors.length === 0
      ? ['Aucun débiteur.']
      : table(
          ['Débiteur', 'Factures', 'Dû', 'Retard', 'Statut', 'Clé'],
          c.debtors.map((d) => [d.name, String(d.invoices), d.owed, days(d.daysLate), d.status, `\`${d.key}\``]),
        ),
    '',
    `Ouvrir dans l’Espace : ${c.url}`,
  ]);

export const renderDashboard = (d: AssistantDashboard) =>
  join([
    `## Tableau de bord — ${cell(d.scope)}`,
    fact('Au', d.date),
    ...lines(d.facts),
    '',
    '### Priorités',
    d.priorities.length === 0 ? ['Aucune priorité.'] : d.priorities.map((p) => `- ${cell(p)}`),
    '',
    '### Principaux débiteurs',
    d.topDebtors.length === 0
      ? ['Aucun débiteur.']
      : table(
          ['Débiteur', 'Dû'],
          d.topDebtors.map((t) => [t.name, t.owed]),
        ),
  ]);
