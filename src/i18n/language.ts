import { en } from './en.ts'
import { ko } from './ko.ts'
import { ja } from './ja.ts'

export const languages = {
  en: { name: 'English', messages: en },
  ko: { name: '한국어', messages: ko },
  ja: { name: '日本語', messages: ja },
}

export type Language = keyof typeof languages
export type Preference = Language | 'system'

export function preference(value: string | null): Preference {
  return value && Object.prototype.hasOwnProperty.call(languages, value) ? value as Language : 'system'
}

export function resolveLanguage(choice: Preference, locales: readonly string[]): Language {
  if (choice !== 'system') return choice
  for (const locale of locales) {
    const language = preference(locale.toLowerCase().split('-')[0])
    if (language !== 'system') return language
  }
  return 'en'
}

const key = 'analog-meter:language'

export function readPreference(storage: Pick<Storage, 'getItem'>) {
  return preference(storage.getItem(key))
}

export function savePreference(storage: Pick<Storage, 'setItem'>, value: Preference) {
  storage.setItem(key, value)
}
