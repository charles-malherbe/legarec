import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

/** A line of the log is a constant: what varies goes into the fields, which are a closed list. */
const CONSTANT_LOGS = [
  {
    selector:
      'CallExpression[callee.object.name=/logger$/i][callee.property.name=/^(debug|info|warn|error)$/] > :matches(TemplateLiteral[expressions.length>0], BinaryExpression)',
    message: 'A constant message, and the rest in the fields.',
  },
  {
    selector:
      'CallExpression[callee.object.property.name=/logger$/i][callee.property.name=/^(debug|info|warn|error)$/] > :matches(TemplateLiteral[expressions.length>0], BinaryExpression)',
    message: 'A constant message, and the rest in the fields.',
  },
];

/** What the platform alone decides. */
const ACTORS = [
  { selector: 'ImportExpression[source.value=/^(@prisma\\u002f|pg$|bullmq$|ioredis$)|generated\\u002fprisma/]', message: 'Use Database or Outbox.' },
  {
    selector: 'TemplateElement[value.raw=/set_config|\\b(re)?set\\s+(local\\s+|session\\s+)?(role\\b|session\\b|app\\.)/i]',
    message: 'Only Database.run() decides who is acting.',
  },
];

/** Who is acting was decided with the request: a transaction in the name of someone else is for the sign-in only. */
const OWN_TRANSACTIONS = [
  'CallExpression[callee.property.name="run"][callee.object.property.name=/database$/i]',
  'CallExpression[callee.property.name="run"][callee.object.name=/database$/i]',
  'NewExpression[callee.name="Database"]',
].map((selector) => ({ selector, message: 'Use Database.tx: the transaction of the request.' }));

/** Icons: Tabler only, through Icone and the catalogue of packages/ui/src/icons.ts (18/12/2026). */
const ICON_PATHS = [
  { name: '@tabler/icons-react', message: 'Use Icone (or the icon of Bouton) with a name of the catalogue, packages/ui/src/icons.ts.' },
  { name: '@mantine/core', importNames: ['ActionIcon'], message: 'Use Bouton with iconOnly: its label becomes the aria-label.' },
];
const ICON_PATTERNS = {
  group: [
    'lucide-react',
    'react-icons',
    'react-icons/*',
    'react-feather',
    '@heroicons/*',
    '@phosphor-icons/*',
    '@fortawesome/*',
    '@mui/icons-material',
    '@mui/icons-material/*',
    '@radix-ui/react-icons',
    '@iconify/*',
  ],
  message: 'Tabler only, through Icone and the catalogue of packages/ui/src/icons.ts.',
};
/** Mantine is replaced by shadcn/ui (19/12/2026). */
const NO_MANTINE = {
  group: ['@mantine/*', '@gfazioli/mantine-*', 'mantine-*'],
  message: 'Mantine is replaced by shadcn/ui (19/12/2026): use or add a component of packages/ui built on packages/ui/src/shadcn.',
};
/** The files still drawn with Mantine (19/12/2026); remove each one as its lot moves it to shadcn/ui. */
const MANTINE_LEGACY = [
  'apps/espace/src/app/App.tsx',
  'apps/espace/src/app/spotlight.test.tsx',
  'apps/espace/src/features/billing/BillingCharts.tsx',
  'apps/espace/src/main.tsx',
  'apps/paiement/src/app/App.tsx',
  'apps/paiement/src/main.tsx',
  'apps/partenaires/src/app/App.tsx',
  'apps/partenaires/src/main.tsx',
  'packages/ui/src/Alerte.tsx',
  'packages/ui/src/AnneauRepartition.tsx',
  'packages/ui/src/Avatar.tsx',
  'packages/ui/src/Badge.tsx',
  'packages/ui/src/BandeauMaintenance.test.tsx',
  'packages/ui/src/BarreProgression.tsx',
  'packages/ui/src/BarresGroupees.tsx',
  'packages/ui/src/BarresMensuelles.tsx',
  'packages/ui/src/Bouton.tsx',
  'packages/ui/src/Champ.tsx',
  'packages/ui/src/ChampChoix.tsx',
  'packages/ui/src/ChampCode.tsx',
  'packages/ui/src/ChampDateHeure.tsx',
  'packages/ui/src/ChampNombre.tsx',
  'packages/ui/src/ChampTelephone.tsx',
  'packages/ui/src/Confirm.tsx',
  'packages/ui/src/DepotFichiers.tsx',
  'packages/ui/src/Differences.tsx',
  'packages/ui/src/EcranVerrouillage.tsx',
  'packages/ui/src/EditeurTexte.tsx',
  'packages/ui/src/FenetreModale.tsx',
  'packages/ui/src/Fenetres.tsx',
  'packages/ui/src/FormulaireConnexion.tsx',
  'packages/ui/src/GraphiquesActivite.tsx',
  'packages/ui/src/Indicateur.tsx',
  'packages/ui/src/Interrupteur.tsx',
  'packages/ui/src/Jauge.tsx',
  'packages/ui/src/ListeBarres.tsx',
  'packages/ui/src/MenuActions.tsx',
  'packages/ui/src/Onglets.tsx',
  'packages/ui/src/PageMaintenance.test.tsx',
  'packages/ui/src/Pagination.tsx',
  'packages/ui/src/PaletteRecherche.test.tsx',
  'packages/ui/src/PaletteRecherche.tsx',
  'packages/ui/src/Pastille.tsx',
  'packages/ui/src/Progression.tsx',
  'packages/ui/src/Reauthentification.tsx',
  'packages/ui/src/Sidebar.tsx',
  'packages/ui/src/Squelette.tsx',
  'packages/ui/src/Tableau.tsx',
  'packages/ui/src/Toast.tsx',
  'packages/ui/src/Topbar.tsx',
  'packages/ui/src/Tuile.tsx',
  'packages/ui/src/VisionneuseMoteur.tsx',
  'packages/ui/src/icons.test.tsx',
  'packages/ui/src/pages.test.tsx',
  'packages/ui/src/testing.tsx',
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'maquette/**',
      'kits/**',
      '.comparaisons/**',
      '.claude/worktrees/**',
      '**/mockServiceWorker.js',
      'apps/api/templates/**',
      'apps/api/src/generated/**',
      '**/*.generated.ts',
    ],
  },
  // Another checkout of the repository may live under .claude/worktrees: each one is its own root.
  { languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } } },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // CommonJS, loaded by `node --require` before anything else (scripts/nopreload.cjs): require is its way to import.
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: { require: 'readonly', process: 'readonly' } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        Buffer: 'readonly',
        document: 'readonly',
        Image: 'readonly',
        setTimeout: 'readonly',
      },
    },
  },
  {
    // Icons: Tabler only, and only through the catalogue of packages/ui (Icone, Bouton's icon) (18/12/2026). Mantine is
    // replaced by shadcn/ui lot by lot (19/12/2026): no new import of it, outside of the files still to move (`MANTINE_LEGACY`).
    files: ['apps/{espace,partenaires,paiement}/src/**/*.{ts,tsx}', 'packages/ui/src/**/*.{ts,tsx}'],
    ignores: ['packages/ui/src/icons.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: ICON_PATHS, patterns: [ICON_PATTERNS, NO_MANTINE] }] },
  },
  {
    // The files that still draw with Mantine: the list only shrinks, lot by lot, down to none (`lot/sans-mantine`).
    files: MANTINE_LEGACY,
    rules: { 'no-restricted-imports': ['error', { paths: ICON_PATHS, patterns: [ICON_PATTERNS] }] },
  },
  {
    files: ['apps/api/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-console': 'error', 'no-restricted-syntax': ['error', ...CONSTANT_LOGS] },
  },
  {
    // The enrichment service writes only constant messages, through its logger; the command line alone prints.
    files: ['apps/enrichment/src/**/*.ts'],
    ignores: ['**/*.test.ts', 'apps/enrichment/src/cli.ts'],
    rules: { 'no-console': 'error', 'no-restricted-syntax': ['error', ...CONSTANT_LOGS] },
  },
  {
    // One door to PostgreSQL: outside of the platform, only Database.run() and the transaction it opened.
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/platform/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          // What a route receives is checked: only the platform reads the request itself.
          paths: [{ name: '@nestjs/common', importNames: ['createParamDecorator'], message: 'Use @Body, @Query or @Param, with a schema.' }],
          patterns: [
            { group: ['**/generated/prisma/**', '@prisma/*', 'pg'], message: 'Use Database: one transaction, with the rights of its actor.' },
            { group: ['bullmq', 'ioredis'], message: 'Use Outbox: the task leaves with the transaction.' },
          ],
        },
      ],
      'no-restricted-properties': ['error', { property: '$queryRawUnsafe' }, { property: '$executeRawUnsafe' }],
      'no-restricted-syntax': ['error', ...CONSTANT_LOGS, ...ACTORS],
    },
  },
  {
    files: ['apps/api/src/modules/**/*.ts'],
    ignores: ['apps/api/src/modules/auth/**', '**/*.test.ts'],
    rules: { 'no-restricted-syntax': ['error', ...CONSTANT_LOGS, ...ACTORS, ...OWN_TRANSACTIONS] },
  },
);
