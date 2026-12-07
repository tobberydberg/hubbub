import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import i18next from 'eslint-plugin-i18next'

export default tseslint.config(
  { ignores: ['out/**', 'dist/**', 'node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: globals.node }
  },
  {
    // electron-builder hooks are loaded with require()
    files: ['scripts/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: { '@typescript-eslint/no-require-imports': 'off' }
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn'
    }
  },
  {
    // Text the user sees goes through t() (CONTRIBUTING.md → Translations): no words written straight into
    // JSX, nor into the attributes people read. Words without letters (" · ", "—"), single lower-case
    // tokens (ids, class names, protocol values) and calls that take ids are left alone.
    files: ['src/renderer/src/App.tsx', 'src/renderer/src/components/**/*.tsx'],
    plugins: { i18next },
    rules: {
      'i18next/no-literal-string': [
        'error',
        {
          mode: 'jsx-only',
          'jsx-attributes': {
            include: ['title', 'placeholder', 'aria-label', 'alt', 'label', 'sub', 'intro', 'description']
          },
          words: {
            exclude: [
              '[^\\p{L}]*',
              '[A-Z_-]+',
              '[a-z][a-zA-Z0-9_./:#-]*',
              '/[\\w./-]*',
              '\\p{Emoji}+',
              // Names of protocols, and examples
              'OpenPGP|S/MIME|SSL/TLS|STARTTLS',
              '[\\w.+-]+@example\\.com',
              'X-[A-Za-z-]+'
            ]
          },
          callees: {
            exclude: [
              't',
              'i18n(ext)?',
              'require',
              'addEventListener',
              'removeEventListener',
              'includes',
              'indexOf',
              'startsWith',
              'endsWith',
              'hasFeature',
              'useFeatureOn',
              'isOn',
              'querySelector',
              'querySelectorAll',
              'closest',
              'matches',
              'reportError',
              'log'
            ]
          },
          'should-validate-template': true
        }
      ]
    }
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }
      ]
    }
  }
)
