/**
 * ReproWeb Agent — ESLint 9 Flat Config with Strict FSD 2.1 Layer Boundaries
 *
 * Enforces unidirectional dependencies:
 *   app  ->  pages  ->  widgets  ->  features  ->  entities  ->  shared
 */
export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'public/**'],
  },
  {
    files: ['src/shared/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(entities|features|widgets|pages|app)(/|$)',
              message: 'FSD: shared/* must not import entities, features, widgets, pages, or app.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/entities/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(features|widgets|pages|app)(/|$)',
              message: 'FSD: entities/* must not import features, widgets, pages, or app.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/features/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(widgets|pages|app)(/|$)',
              message: 'FSD: features/* must not import widgets, pages, or app.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/widgets/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(widgets|pages|app)(/|$)',
              message: 'FSD: widgets/* must not import other widgets, pages, or app.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/pages/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)app(/|$)',
              message: 'FSD: pages/* must not import app/*.',
            },
          ],
        },
      ],
    },
  },
];
