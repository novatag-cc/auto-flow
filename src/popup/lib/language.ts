// Loads the language Settings chose (settings.language) and sets the page's lang and dir. Every
// src/i18n/<code>.json is found by the build (a new file is a new language); only the chosen one is
// loaded, English is always there (lib/i18n.ts). Runs in the extension pages.
import "./i18n.ts"

const i18n = globalThis.autoFlowI18n
const files = import.meta.glob<Record<string, unknown>>(["../../i18n/*.json", "!../../i18n/en.json"], {import: "default"})

/** The language to show: the stored choice while Auto Flow has it, else what the worker would pick for this browser. */
export const languageOf = (settings: Partial<Settings>) => i18n.resolve(settings.language, chrome.i18n.getUILanguage())

/** Loads code's dictionary (English when there is none) and applies it to the page. */
export async function applyLanguage(code: string) {
    const load = files[`../../i18n/${code}.json`]
    if (load) i18n.add(code, await load())
    i18n.use(code)
    document.documentElement.lang = i18n.lang
    document.documentElement.dir = i18n.dir()
}
