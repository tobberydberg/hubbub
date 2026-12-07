import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import globals from 'globals'

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'chart/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }
      ],
      // Tokens, subjects and signatures must never reach the logs; everything goes through log.ts
      'no-console': 'error'
    }
  },
  {
    files: ['test/**', 'scripts/**'],
    rules: { 'no-console': 'off' }
  }
)
