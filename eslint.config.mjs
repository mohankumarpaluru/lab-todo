import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores(['.next/**', 'node_modules/**', 'next-env.d.ts', '*.tsbuildinfo', '.data/**']),
  {
    rules: {
      // The approved Phase 1 interaction patterns sync local UI state inside effects
      // (menus, dialogs, optimistic drafts) and keep latest callbacks in refs.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      // Underscore-prefixed bindings are intentional discards (e.g. react-markdown's node prop).
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
])
