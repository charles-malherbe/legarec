import { describe, expect, it } from 'vitest';
import {
  CREDITOR_NOTE,
  DELEGATION_SCOPES,
  PERMISSION_GROUPS,
  PERMISSION_ROLES,
  permissionsTable,
  roleHolders,
  type PermissionAccess,
  type PermissionRole,
  type PermissionRow,
} from './permissions';
import {
  administersOffice,
  canAccessBilling,
  canAccessTechnicalSettings,
  canActOnCase,
  canReadCase,
  DELEGATE_ROLES,
  ROLE_LABELS,
  UNIQUE_ROLES,
  writesCreditorReports,
  type Delegation,
  type Role,
} from './roles';
import { firmGroups } from './settingsCatalogue';

const rows = PERMISSION_GROUPS.flatMap((group) => group.rows);
const find = (action: string): PermissionRow => {
  const found = rows.find((item) => item.action === action);
  if (!found) throw new Error(`ligne absente : ${action}`);
  return found;
};
const me = 'me';
/** Someone of each role, with or without the delegations of the Director. */
const actor = (role: PermissionRole, delegations: Delegation[]) => ({ role, userId: me, activeDelegations: delegations });
const BOTH: Delegation[] = ['TECHNICAL', 'ADMINISTRATIVE'];
/** What a row must say of a rule of roles.ts: its own right, a delegated one, or none. */
const expected = (rule: (who: ReturnType<typeof actor>) => boolean, role: PermissionRole): PermissionAccess => {
  if (rule(actor(role, []))) return 'yes';
  return rule(actor(role, BOTH)) ? 'delegated' : 'no';
};

/** One case of each kind the rules tell apart. */
const CASES = {
  own: { officerId: me, officerRole: null },
  officer: { officerId: 'o', officerRole: 'CLAIMS_OFFICER' },
  manager: { officerId: 'm', officerRole: 'COLLECTION_MANAGER' },
  unassigned: { officerId: null, officerRole: null },
  director: { officerId: 'd', officerRole: 'DIRECTOR' },
} satisfies Record<string, { officerId: string | null; officerRole: Role | null }>;
/** The kinds of case a rule opens to someone, his own being one of his role; a Developer holds none. */
const scope = (rule: typeof canReadCase, role: PermissionRole, delegations: Delegation[]) =>
  Object.entries(CASES)
    .filter(([kind]) => !(kind === 'own' && role === 'DEVELOPER'))
    .filter(([, item]) => rule(actor(role, delegations), item.officerId === me ? { officerId: me, officerRole: role } : item))
    .map(([kind]) => kind);

describe('Rôles et permissions (13/12/2026)', () => {
  it('give each row its four roles, and words to each kind of cell', () => {
    for (const item of rows) {
      expect(Object.keys(item.rights).sort(), item.action).toEqual([...PERMISSION_ROLES].sort());
      for (const role of PERMISSION_ROLES) {
        const { access, text } = item.rights[role];
        if (access === 'no') expect(text, `${item.action} · ${role}`).toBe('Non');
        if (access === 'delegated') expect(text, `${item.action} · ${role}`).toMatch(/par délégation$/iu);
        if (access === 'yes') expect(['Oui', 'Tous', 'Tout le cabinet'], `${item.action} · ${role}`).toContain(text);
        if (access === 'limited') expect(text, `${item.action} · ${role}`).not.toMatch(/^(Oui|Non)$/u);
      }
    }
    expect(new Set(rows.map((item) => item.action)).size).toBe(rows.length);
  });

  it('delegate only to the roles that receive a delegation of the Director', () => {
    for (const item of rows)
      for (const role of PERMISSION_ROLES)
        if (item.rights[role].access === 'delegated')
          expect(DELEGATE_ROLES.ADMINISTRATIVE.includes(role) || DELEGATE_ROLES.TECHNICAL.includes(role), `${item.action} · ${role}`).toBe(true);
  });

  it('agree with who reads and who acts on each kind of case', () => {
    const read = find('Voir les dossiers');
    const act = find('Traiter un dossier (relances, notes, appels)');
    expect(scope(canReadCase, 'DIRECTOR', [])).toEqual(Object.keys(CASES));
    expect(read.rights.DIRECTOR.text).toBe('Tous');
    expect(scope(canActOnCase, 'DIRECTOR', [])).toEqual(['own']);
    expect(act.rights.DIRECTOR.text).toBe('Ses dossiers');
    // The Responsable: his own, the officers' and the unassigned ones, never a Director's.
    expect(scope(canReadCase, 'COLLECTION_MANAGER', [])).toEqual(['own', 'officer', 'unassigned']);
    expect(scope(canActOnCase, 'COLLECTION_MANAGER', [])).toEqual(['own', 'officer', 'unassigned']);
    expect([read.rights.COLLECTION_MANAGER.text, act.rights.COLLECTION_MANAGER.text]).toEqual(['Équipe et sans gestionnaire', 'Équipe et sans gestionnaire']);
    expect(scope(canReadCase, 'CLAIMS_OFFICER', BOTH)).toEqual(['own']);
    expect(scope(canActOnCase, 'CLAIMS_OFFICER', BOTH)).toEqual(['own']);
    expect([read.rights.CLAIMS_OFFICER.text, act.rights.CLAIMS_OFFICER.text]).toEqual(['Ses dossiers', 'Ses dossiers']);
    // The Developer: nothing alone; with the administrative delegation, those of the Responsable, never a Director's (questions 275 and 410).
    expect(scope(canReadCase, 'DEVELOPER', ['TECHNICAL'])).toEqual([]);
    expect(scope(canReadCase, 'DEVELOPER', BOTH)).toEqual(['officer', 'manager', 'unassigned']);
    expect(scope(canActOnCase, 'DEVELOPER', BOTH)).toEqual(['officer', 'manager', 'unassigned']);
    for (const item of [read, act]) {
      expect(item.rights.DEVELOPER.access).toBe('delegated');
      expect(item.rights.DEVELOPER.detail).toBe('comme le Responsable, jamais ceux d’un Directeur');
    }
  });

  it('agree with the rules of the settings, the office, the billing and the reports to the creditor', () => {
    const rules: [string, (who: ReturnType<typeof actor>) => boolean][] = [
      ['Consulter les Paramètres techniques et le journal d’audit', canAccessTechnicalSettings],
      ['Paramètres du cabinet et seuil des échéanciers', administersOffice],
      ['Valider les modèles de documents', administersOffice],
      ['Inviter, désactiver ou changer le rôle d’un compte', administersOffice],
      ['Affecter les dossiers aux gestionnaires', administersOffice],
      ['Facturation et reversements', canAccessBilling],
      ['Comptabilité : commission mensuelle et banque', canAccessBilling],
      ['Registre des données personnelles (RGPD)', administersOffice],
      ['Rédiger et envoyer le rapport mensuel au créancier', writesCreditorReports],
    ];
    for (const [action, rule] of rules)
      for (const role of PERMISSION_ROLES) expect(find(action).rights[role].access, `${action} · ${role}`).toBe(expected(rule, role));
    // The technical delegation, to the Developer alone; what is never delegated, to the Director alone.
    const technical = find('Modifier la configuration technique (intégrations, secrets et clés, boîtes OVH, postes 3CX, maintenance)');
    expect(PERMISSION_ROLES.map((role) => technical.rights[role].access)).toEqual(['delegated', 'yes', 'no', 'no']);
    for (const action of [
      'Identifiants du cabinet, compte dédié et mode des courriers',
      'Donner ou retirer une délégation',
      'Effacer les données d’un débiteur (RGPD)',
    ])
      expect(PERMISSION_ROLES.map((role) => find(action).rights[role].access)).toEqual(['no', 'yes', 'no', 'no']);
  });

  it('count a single Responsable du recouvrement, several of each other role (07/12/2026)', () => {
    expect(UNIQUE_ROLES).toEqual(['COLLECTION_MANAGER']);
    expect(roleHolders('COLLECTION_MANAGER')).toBe('Un seul compte');
    expect(roleHolders('DIRECTOR')).toBe('Un ou plusieurs comptes');
    expect(roleHolders('DEVELOPER')).toBe('Un ou plusieurs comptes');
    expect(permissionsTable().description).toMatch(
      /^Plusieurs comptes peuvent avoir le rôle Directeur ou Développeur ; le Responsable du recouvrement est unique\./u,
    );
    // Each delegation names the roles that receive it.
    expect(DELEGATE_ROLES.TECHNICAL.map((role) => DELEGATION_SCOPES.TECHNICAL.to.includes(ROLE_LABELS[role]))).toEqual([true]);
    expect(DELEGATE_ROLES.ADMINISTRATIVE.map((role) => DELEGATION_SCOPES.ADMINISTRATIVE.to.includes(ROLE_LABELS[role]))).toEqual([true, true]);
  });

  it('serve the same matrix, flat, in the section of the settings', () => {
    const roles = firmGroups()
      .flatMap((group) => group.items)
      .find((item) => item.id === 'roles');
    expect(roles?.tables).toEqual([permissionsTable()]);
    expect(roles?.notes).toEqual([CREDITOR_NOTE]);
    const table = permissionsTable();
    expect(table.columns).toEqual(['Action', 'Développeur', 'Directeur', 'Responsable du recouvrement', 'Gestionnaire de créances']);
    expect(table.rows).toHaveLength(rows.length);
    for (const item of table.rows) expect(item).toHaveLength(5);
    expect(table.rows.find((item) => item[0] === 'Voir les dossiers')).toEqual([
      'Voir les dossiers',
      'Par délégation (comme le Responsable, jamais ceux d’un Directeur)',
      'Tous',
      'Équipe et sans gestionnaire',
      'Ses dossiers',
    ]);
  });
});
