import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { LocaleContext } from './context'
import { languages, readPreference, resolveLanguage, savePreference, type Preference } from './language'

function systemLocales() {
  return navigator.languages?.length ? navigator.languages : [navigator.language]
}

function load(): Preference {
  try {
    return readPreference(localStorage)
  } catch {
    return 'system'
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState(load)
  const [locales, setLocales] = useState(systemLocales)
  const language = resolveLanguage(choice, locales)

  useLayoutEffect(() => {
    document.documentElement.lang = language
  }, [language])

  useEffect(() => {
    const refresh = () => setLocales(systemLocales())
    window.addEventListener('languagechange', refresh)
    return () => window.removeEventListener('languagechange', refresh)
  }, [])

  function changeLanguage(value: Preference) {
    if (value === choice) return
    setChoice(value)
    try {
      savePreference(localStorage, value)
    } catch {
      // Restricted storage still permits an in-memory preference.
    }
  }

  return (
    <LocaleContext.Provider value={{ language, choice, changeLanguage, t: languages[language].messages }}>
      {children}
    </LocaleContext.Provider>
  )
}
