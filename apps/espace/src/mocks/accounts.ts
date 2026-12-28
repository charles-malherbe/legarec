import { STANDARD_DISPLAY, type Session } from '@legarec/contracts';

const base = {
  directorName: 'Marie Dubreuil',
  activeDelegations: ['TECHNICAL', 'ADMINISTRATIVE'] as Session['activeDelegations'],
  twoFactorEnabled: false,
  preferences: {
    theme: 'system',
    density: 'comfortable',
    display: STANDARD_DISPLAY,
    displayChosen: false,
    menuCollapsed: false,
    menuClosedGroups: [],
  } as Session['preferences'],
};

/** Fictitious demonstration accounts; only used by MSW. */
export const ACCOUNTS: Session[] = [
  {
    ...base,
    userId: 'cl',
    firstName: 'Camille',
    lastName: 'Laurent',
    email: 'cl@legarec.fr',
    login: 'camille.laurent',
    role: 'COLLECTION_MANAGER',
    extension: '101',
  },
  { ...base, userId: 'hb', firstName: 'Hugo', lastName: 'Benali', email: 'hb@legarec.fr', login: 'hugo.benali', role: 'CLAIMS_OFFICER', extension: '102' },
  { ...base, userId: 'ad', firstName: 'Marie', lastName: 'Dubreuil', email: 'mdu@legarec.fr', login: 'marie.dubreuil', role: 'DIRECTOR', extension: null },
  {
    ...base,
    userId: 'dev',
    firstName: 'Nora',
    lastName: 'Petit',
    email: 'support@legarec.fr',
    login: 'nora.petit',
    role: 'DEVELOPER',
    extension: null,
    twoFactorEnabled: true,
  },
];
export const DEMO_PASSWORD = 'motdepasse12';
