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
const ICON_PATHS = [{ name: '@tabler/icons-react', message: 'Use Icone (or the icon of Bouton) with a name of the catalogue, packages/ui/src/icons.ts.' }];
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
/** Mantine is gone since the lot `sans-mantine` (19/12/2026): shadcn/ui only, everywhere. */
const NO_MANTINE = {
  group: ['@mantine/*', '@gfazioli/mantine-*', 'mantine-*'],
  message: 'Mantine is replaced by shadcn/ui (19/12/2026): use or add a component of packages/ui built on packages/ui/src/shadcn.',
};

/** The screens take their controls from packages/ui, built on shadcn/ui: none of the browser's own (26/12/2026). */
const OWN_CONTROLS = [
  {
    selector: 'JSXOpeningElement[name.name=/^(button|select|textarea|details|dialog)$/]',
    message: 'Use packages/ui (Bouton, BoutonLibre, ChampChoix, Champ, Depliant, FenetreModale), built on shadcn/ui.',
  },
  {
    selector: 'JSXOpeningElement[name.name="input"] > JSXAttribute[name.name="type"][value.value=/^(checkbox|radio|range)$/]',
    message: 'Use Case, BoutonRadio or Curseur of packages/ui, built on shadcn/ui.',
  },
  {
    selector: 'ImportDeclaration[source.value=/^(radix-ui|@radix-ui\\u002F)/]',
    message: 'Radix stays inside packages/ui/src/shadcn: use a component of packages/ui.',
  },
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
    // Icons: Tabler only, and only through the catalogue of packages/ui (Icone, Bouton's icon) (18/12/2026). No Mantine.
    files: ['apps/{desktop,espace,partenaires,paiement}/src/**/*.{ts,tsx}', 'packages/ui/src/**/*.{ts,tsx}'],
    ignores: ['packages/ui/src/icons.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: ICON_PATHS, patterns: [ICON_PATTERNS, NO_MANTINE] }] },
  },
  {
    // The desktop application keeps the three buttons of its window frame and one box, drawn as those of the system.
    files: ['apps/{espace,partenaires,paiement}/src/**/*.tsx'],
    ignores: ['**/*.test.tsx'],
    rules: { 'no-restricted-syntax': ['error', ...OWN_CONTROLS] },
  },
  {
    // No Mantine anywhere else either (19/12/2026).
    files: ['**/*.{ts,tsx,mts,mjs}'],
    ignores: ['apps/{desktop,espace,partenaires,paiement}/src/**/*.{ts,tsx}', 'packages/ui/src/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [NO_MANTINE] }] },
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
            NO_MANTINE,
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
