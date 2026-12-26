import { createContext, useContext } from 'react'
import type { Language, Preference } from './language'
import type { Messages } from './en'

interface Locale {
  language: Language
  choice: Preference
  changeLanguage: (choice: Preference) => void
  t: Messages
}

export const LocaleContext = createContext<Locale | null>(null)

export function useLocale() {
  const locale = useContext(LocaleContext)
  if (!locale) throw new Error('Missing LanguageProvider')
  return locale
}
