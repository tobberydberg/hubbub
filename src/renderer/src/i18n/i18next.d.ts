import 'i18next'
import type { resources } from './resources'

// Keys are typed from the English strings: t('mail:compose.send') with a key that doesn't exist fails the
// typecheck.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    resources: (typeof resources)['en']
  }
}
