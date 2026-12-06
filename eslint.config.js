import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

const forbidUncheckedParse = {
  selector: [
    "CallExpression[callee.property.name='parse']",
    ":not([callee.object.name='JSON'])",
    ":not([callee.object.name='Date'])",
    ":not([callee.object.name='Papa'])",
    ":not([callee.object.name='Number'][callee.property.name='parseInt'])",
    ":not([callee.object.name='Number'][callee.property.name='parseFloat'])",
  ].join(''),
  message:
    'Προτίμησε .safeParse() αντί για .parse() στα όρια εισόδου/εξόδου ώστε να διαχειρίζεσαι σφάλματα χωρίς uncaught exceptions.',
}

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'xlsx',
              message:
                "Μην κάνεις static import το 'xlsx' (φουσκώνει το initial bundle). Χρησιμοποίησε dynamic await import('xlsx') μόνο μέσα στον Excel parser.",
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name='select'][arguments.0.value='*']",
          message:
            "Απαγορεύεται το .select('*') γιατί φέρνει το βαρύ raw jsonb. Δήλωσε ρητά μόνο τις στήλες που χρειάζεται το component.",
        },
        forbidUncheckedParse,
      ],
    },
  },
  {
    files: ['api/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', forbidUncheckedParse],
    },
  },
])
