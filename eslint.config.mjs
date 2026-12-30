import tseslint from 'typescript-eslint';

const browserSafeGlobs = [
  'packages/contracts/src/**/*.ts',
  'packages/timeline/src/**/*.ts',
  'packages/rig/src/**/*.ts',
  'packages/templates/src/**/*.ts',
  'packages/renderer/src/**/*.ts',
];

const nodeOnlyExceptions = [
  // Node-side Playwright host spike, worker, and preview server
  'packages/renderer/src/spike/**/*.ts',
  'packages/renderer/src/worker/**/*.ts',
  'packages/renderer/src/preview/**/*.ts',
];

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      'assets/dist/**',
      'out/**',
      '.cache/**',
      '**/*.test.ts',
      'vitest.config.ts',
    ],
  },
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: browserSafeGlobs,
    ignores: nodeOnlyExceptions,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*'],
              message: 'Browser-safe packages must not import Node built-in modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.mjs', '**/*.js'],
    ...tseslint.configs.disableTypeChecked,
  },
);
