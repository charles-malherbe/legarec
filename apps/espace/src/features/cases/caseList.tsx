import {
  BATCH_TEMPLATE_LABELS,
  batchTemplate,
  canAccessBilling,
  caseList,
  companyName,
  directs,
  formatCents,
  fullName,
  monthText,
  personName,
  reminderPreview,
  sendingOutcome,
  skippedText,
  todayInParis,
  type CaseFilter,
  type CaseListItem,
  type ReminderPreview,
} from '@legarec/contracts';
import { Bouton, MenuActions, useConfirm, useToast, type IndicateurProps } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { api } from '../../app/api';
import { useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import { counted, isBigGroup, namesOf } from '../../shared/groupAction';
import { euros } from './amounts';

/*
 * What the list of the debtors is made of, for the page of the web application and for the one the desktop application
 * writes for its window (28/12/2026): the tabs, the filters, who may select what, and what is done to several cases at
 * once are the same rules, written once.
 */
export const TABS: [CaseFilter, string][] = [
  ['all', 'Tous'],
  ['overdue', 'En retard'],
  ['reminder', 'En relance'],
  ['promise', 'Promesse / échéancier'],
  ['dispute', 'Contestés / bloqués'],
  ['settled', 'Réglés'],
];
export type Tab = CaseFilter | 'deposits';
/** The tabs in the address: `/debiteurs?onglet=en-retard`. */
export const SLUGS: Record<Tab, string> = {
  all: 'tous',
  overdue: 'en-retard',
  reminder: 'en-relance',
  promise: 'promesse',
  dispute: 'litige',
  settled: 'regles',
  unassigned: 'sans-gestionnaire',
  deposits: 'depots',
};
export const AGES = [
  ['all', 'Toute ancienneté'],
  ['0-30', '0 – 30 j'],
  ['31-60', '31 – 60 j'],
  ['61-90', '61 – 90 j'],
  ['90+', '+ 90 j'],
].map(([value, label]) => ({ value: value ?? '', label: label ?? '' }));
/** « Score de risque » (« Score BODACC » until 22/12/2026): a level of the debtors' BODACC score, or those without one. */
export const SCORES = [
  ['', 'Tout score de risque'],
  ['LOW', 'Faible'],
  ['MEDIUM', 'Moyen'],
  ['HIGH', 'Élevé'],
  ['CRITICAL', 'Critique'],
  ['NONE', 'Non applicable ou non lu'],
].map(([value, label]) => ({ value: value ?? '', label: label ?? '' }));
/** « Fiche » (23/12/2026): the open cases that still lack something. */
export const GAPS = [
  ['', 'Toute fiche'],
  ['ANY', 'À compléter'],
  ['SIRET', 'Sans SIRET'],
  ['ADDRESS', 'Sans adresse'],
  ['EMAIL', 'Sans e-mail'],
  ['PHONE', 'Sans téléphone'],
].map(([value, label]) => ({ value: value ?? '', label: label ?? '' }));
/** A person « Marie DUBREUIL », a company never all in capitals. */
export const debtorName = (row: Pick<CaseListItem, 'name' | 'identifier'>) => (row.identifier === 'Particulier' ? fullName(row.name) : companyName(row.name));

/** « Indicateurs du portefeuille »: the four figures of the list, shown on « Statistiques ». */
export function portfolioFigures(s: z.infer<typeof caseList>['stats'] | undefined): Omit<IndicateurProps, 'variant'>[] {
  return [
    {
      label: 'Encours total',
      value: s ? formatCents(s.outstanding, { decimals: 'never' }) : '',
      sub: s ? `${s.invoices.toLocaleString('fr-FR')} factures` : ' ',
    },
    {
      label: 'En retard',
      value: String(s?.overdue ?? ''),
      tone: 'danger',
      sub: s ? `${formatCents(s.overdueAmount, { decimals: 'never' })} à plus de 60 j` : ' ',
    },
    { label: 'Promesses à contrôler', value: String(s?.promises ?? ''), tone: 'warning', sub: s ? `dont ${s.promisesToday} aujourd’hui` : ' ' },
    {
      // The API counts the payments received since the 1st of the month (06/12/2026).
      label: `Recouvré en ${monthText(todayInParis(), 0, { year: false })}`,
      value: s ? formatCents(s.recovered, { decimals: 'never' }) : '',
      tone: 'success',
      sub: s && s.targetRatio !== null ? `${s.targetRatio} % de l’objectif` : ' ',
    },
  ];
}

/** What the role may do on the list. */
export function useCaseRoles() {
  const user = useCurrentUser();
  const manages = user.role === 'COLLECTION_MANAGER';
  /** Assigning: the Director, or whoever holds the administrative delegation, on their behalf (CLAUDE.md, « Rôles »). */
  const mayAssign = canAccessBilling(user);
  return {
    /** Deposits to validate, the colleagues of the firm: the Director and the manager. */
    validates: directs(user.role) || manages,
    /** Group actions on the list: the Director's alone (06/12/2026). */
    groups: directs(user.role),
    manages,
    mayAssign,
    /** The manager with the delegation selects the cases they read, to assign them only (07/12/2026). */
    assignsOnly: manages && mayAssign,
  };
}

/** The search may hold a name or a SIRET: it is sent in the body, never in the URL. */
export function useCaseSearch(path: string, query: string) {
  return useQuery({ queryKey: [path, query], queryFn: () => api(caseList, path, { method: 'POST', body: { query } }), placeholderData: keepPreviousData });
}

/**
 * What is done to the cases selected, in the dark bar under the list: a reminder to each, an assignment, the litigation.
 * Nothing while none is selected.
 */
export function GroupActions({
  rows,
  selected,
  onSelected,
  colleagues,
}: {
  rows: CaseListItem[];
  selected: string[];
  onSelected: (ids: string[]) => void;
  /** The active accounts of the firm, for « Attribuer à… ». */
  colleagues: { value: string; label: string }[];
}) {
  const user = useCurrentUser();
  const confirm = useConfirm();
  const toast = useToast();
  const change = useChange();
  const { groups, mayAssign } = useCaseRoles();
  const chosen = rows.filter((row) => selected.includes(row.id));
  const total = chosen.reduce((sum, row) => sum + row.amount, 0);
  const plural = chosen.length > 1 ? 's' : '';
  // Only what the summary shows may be acted upon.
  const ids = chosen.map((row) => row.id);
  const names = chosen.map(debtorName).join(', ');

  /** What the API would send to each case now, then the confirmation of exactly that (question 220). */
  const sendReminders = async () => {
    let preview: ReminderPreview;
    try {
      preview = await api(reminderPreview, '/cases/reminders/preview', { method: 'POST', body: { ids } });
    } catch {
      toast({ message: 'Les relances n’ont pas pu être préparées. Réessayez.', tone: 'danger' });
      return;
    }
    const items = preview.items.flatMap(({ id, template }) => (template ? [{ id, template }] : []));
    const out = preview.items.flatMap(({ id, reason }) => (reason ? [{ id, reason }] : []));
    const leftOut = skippedText({ queued: 0, skipped: out });
    if (items.length === 0) {
      toast({ message: `Aucune relance ne peut partir. ${leftOut}.`, tone: 'danger' });
      return;
    }
    const receiving = rows.filter((row) => items.some((item) => item.id === row.id));
    const levels = batchTemplate.options
      .map((template) => [template, items.filter((item) => item.template === template).length] as const)
      .filter(([, count]) => count > 0)
      .map(([template, count]) => `${count} ${BATCH_TEMPLATE_LABELS[template][count > 1 ? 1 : 0]}`)
      .join(', ');
    confirm({
      title: `Envoyer une relance à ${items.length} débiteur${items.length > 1 ? 's' : ''} ?`,
      // What really leaves (question 220): the e-mail of the kit, never a text, never the formal notice.
      body: 'Chaque débiteur reçoit par e-mail la relance indiquée ci-dessous, à l’adresse e-mail principale de son dossier (à défaut, sa première adresse non invalidée). Si un dossier a changé entre-temps, sa relance ne part pas et le motif est donné.',
      details: [
        { k: 'Débiteurs', v: receiving.map(debtorName).join(', ') },
        { k: 'Relances', v: levels },
        ...(leftOut ? [{ k: 'Laissés de côté', v: leftOut }] : []),
      ],
      confirmLabel: 'Envoyer les relances',
      onConfirm: async () => {
        const outcome = await change('/cases/reminders', { body: { items }, schema: sendingOutcome });
        const skipped = [...out, ...outcome.skipped];
        const left = skippedText({ queued: outcome.queued, skipped });
        const queued = outcome.queued > 0 ? `${outcome.queued} relance(s) programmée(s) pour envoi immédiat.` : 'Aucune relance n’est partie.';
        toast({ message: left ? `${queued} ${left}.` : queued, ...(outcome.queued > 0 ? {} : { tone: 'danger' as const }) });
        // The cases left out stay selected: the colleague sees which ones.
        onSelected(skipped.map((item) => item.id));
      },
    });
  };
  const toLitigation = () =>
    confirm({
      tone: 'danger',
      title: `Passer ${chosen.length} dossier${plural} en contentieux ?`,
      body: 'Les relances amiables s’arrêtent. Quand le mandat du créancier exige son accord écrit, aucune étape qui engage des frais n’est possible avant que cet accord soit noté.',
      details: [
        { k: 'Débiteurs', v: names },
        { k: 'Montant total', v: euros(total) },
      ],
      reasonLabel: 'Motif du passage en contentieux',
      confirmLabel: 'Passer en contentieux',
      check: {
        label: 'Accord écrit du créancier reçu',
        description: 'Pour les créanciers dont le mandat exige un accord écrit. Sans cette case, l’accord reste à noter dans Contentieux.',
      },
      onConfirm: async (reason, consentReceived) => {
        await change('/cases/litigation', { body: { ids, reason, consentReceived } });
        toast({ message: `${chosen.length} dossier(s) transmis au contentieux.` });
        onSelected([]);
      },
    });
  /** Small, at once and undone by « Annuler »; from BIG_GROUP cases, after a confirmation (06/12/2026). */
  const assign = (officerId: string, name: string) => {
    const before = chosen.map((row) => ({ id: row.id, officerId: row.officerId }));
    const run = async () => {
      await change('/cases/assign', { body: { ids, officerId } });
      onSelected([]);
      // Back to whoever held each case; a case held by nobody cannot be given back to nobody.
      const undo = before.every((item) => item.officerId)
        ? () => {
            const groups = new Map<string, string[]>();
            for (const item of before) groups.set(item.officerId!, [...(groups.get(item.officerId!) ?? []), item.id]);
            void Promise.all([...groups].map(([previous, back]) => change('/cases/assign', { body: { ids: back, officerId: previous } })));
          }
        : undefined;
      toast({ message: `${counted(before.length, 'dossier')} attribué${before.length > 1 ? 's' : ''} à ${name}.`, undo });
    };
    if (!isBigGroup(before.length)) return void run();
    confirm({
      title: `Attribuer ${chosen.length} dossier${plural} à ${name} ?`,
      body: 'Le changement de gestionnaire est noté dans l’historique de chaque dossier.',
      details: [
        { k: 'Débiteurs', v: namesOf(chosen.map(debtorName)) },
        { k: 'Nouveau gestionnaire', v: name },
      ],
      confirmLabel: 'Attribuer',
      onConfirm: run,
    });
  };
  if (chosen.length === 0) return null;
  return (
    <div role="region" aria-label="Actions groupées" data-dark className={layout.bulk}>
      <span>
        {chosen.length} sélectionné{plural} · {formatCents(total, { decimals: 'never' })}
      </span>
      {groups && <Bouton variant="dark" size="sm" label="Envoyer une relance" onPress={() => void sendReminders()} />}
      {mayAssign && (
        // One button (22/12/2026): the name picked is the assignment. A menu, not a list: the arrows go through the names, only a choice acts.
        <MenuActions
          variant="dark"
          size="sm"
          label="Attribuer à…"
          items={[{ value: user.userId, label: 'Moi-même', name: personName(user.firstName, user.lastName) }, ...colleagues].map((person) => ({
            label: person.label,
            onPress: () => assign(person.value, 'name' in person ? person.name : person.label),
          }))}
        />
      )}
      {groups && <Bouton variant="danger" size="sm" label="Passer en contentieux" onPress={toLitigation} />}
      <Bouton variant="dark" size="sm" label="Désélectionner" onPress={() => onSelected([])} />
    </div>
  );
}
