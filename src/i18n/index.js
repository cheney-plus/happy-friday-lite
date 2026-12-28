import { createI18n } from 'vue-i18n'

const modules = import.meta.glob('./locales/*/*.json', { eager: true })

const messages = {
  'zh-CN': {},
  'en-US': {}
}

for (const path in modules) {
  const match = path.match(/\.\/locales\/([^/]+)\/([^/]+)\.json$/)
  if (match) {
    const lang = match[1]
    const moduleName = match[2]
    messages[lang][moduleName] = modules[path].default || modules[path]
  }
}

// 初始语言跟随系统语言环境：中文环境用中文，其余环境回退英文
function detectBrowserLocale() {
  const candidates = typeof navigator !== 'undefined'
    ? [navigator.language, ...(navigator.languages || [])]
    : []
  const locale = candidates.find(Boolean) || ''
  return /^zh(?:$|[-_])/i.test(locale) ? 'zh-CN' : 'en-US'
}

export const initialLocale = detectBrowserLocale()

export const i18n = createI18n({
  legacy: false,
  locale: initialLocale,
  fallbackLocale: 'en-US',
  messages
})

if (typeof document !== 'undefined') {
  document.documentElement.setAttribute('lang', initialLocale)
}

export function setI18nLanguage(lang) {
  i18n.global.locale.value = lang
  document.documentElement.setAttribute('lang', lang)
}
