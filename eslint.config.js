// @ts-check
const eslint = require('@eslint/js');
const { defineConfig } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

const FEATURE_CONTEXTS = [
  'family',
  'accounts',
  'ledger',
  'debt-planner',
  'recurring',
  'budget',
  'goals',
];

const crossFeatureBoundaryRules = FEATURE_CONTEXTS.map((ctx) => ({
  files: [`src/app/features/${ctx}/**/*.ts`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: FEATURE_CONTEXTS.filter((other) => other !== ctx).map((other) => ({
          group: [
            `**/features/${other}`,
            `**/features/${other}/**`,
            `../${other}`,
            `../${other}/**`,
            `../../${other}`,
            `../../${other}/**`,
            `../../../${other}`,
            `../../../${other}/**`,
            `../../../../${other}`,
            `../../../../${other}/**`,
            `../../../../../${other}`,
            `../../../../../${other}/**`,
          ],
          message: `ADR-0022: features/${ctx}/ must never import from sibling feature features/${other}/. Promote shared read-only contracts to shared/ or core/context/.`,
        })),
      },
    ],
  },
}));

module.exports = defineConfig([
  {
    ignores: ['libs/ui/**', 'dist/**', '.angular/**', '.ai/**'],
  },
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          prefix: 'app',
          style: 'camelCase',
        },
      ],
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          prefix: 'app',
          style: 'kebab-case',
        },
      ],
    },
  },
  {
    files: ['src/app/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/shared/**', '**/features/**'],
              message: 'ADR-0022: core/ must never import from shared/ or features/.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/app/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/features/**'],
              message: 'ADR-0022: shared/ must never import from features/.',
            },
          ],
        },
      ],
    },
  },
  ...crossFeatureBoundaryRules,
  // ADR-0024 / rules §5: pages, components and stores read through httpResource and write through
  // Promise-returning API methods. The TS variant of the rule is used so this restriction does not
  // replace the `no-restricted-imports` boundary rules above for the same files.
  {
    files: [
      'src/app/**/pages/**/*.ts',
      'src/app/**/components/**/*.ts',
      'src/app/**/stores/**/*.ts',
    ],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'rxjs',
              message:
                'ADR-0024: pages, components and stores must not import rxjs. Use httpResource for reads and await Promise-returning API methods for writes.',
            },
          ],
          patterns: [
            {
              group: ['rxjs/*'],
              message: 'ADR-0024: pages, components and stores must not import rxjs.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {},
  },
]);
