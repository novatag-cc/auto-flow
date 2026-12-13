// The translations' lookup, shared by the extension pages, the service worker and the content scripts.
// Dictionaries are registered with add(): the pages load src/i18n/<code>.json (lib/i18n.ts), the worker and
// the content scripts load src/messages.js, generated from the same files with only the keys they use
// ("onpage." and "shared.", plus each language's "_meta"; scripts/gen-i18n.mjs).
// A value is a string with {name} params, or, when its text depends on a number, an object of plural
// forms (Intl.PluralRules categories: one, few, many, other…) picked by the "count" param.
// A key missing in the language in use falls back to English, then to the key itself.
// Set on globalThis rather than declared, like overlay.js: injecting it again must not redeclare anything.
globalThis.autoFlowI18n = globalThis.autoFlowI18n || (() => {
    /** @type {Record<string, Record<string, any>>} */
    const dicts = {}
    let lang = "en"

    /** Adds (or completes) a language's dictionary. @param {string} code @param {Record<string, any>} dict */
    function add(code, dict) {
        dicts[code] = {...dicts[code], ...dict}
    }

    /** The language t() uses from now on; one without a dictionary means English. @param {string | undefined} code */
    function use(code) {
        lang = code && dicts[code] ? code : "en"
    }

    /** The languages with a dictionary, English first: {code, name (in that language), dir}. */
    function languages() {
        return Object.keys(dicts).filter(code => dicts[code]._meta)
            .sort((a, b) => a === "en" ? -1 : b === "en" ? 1 : a.localeCompare(b))
            .map(code => ({code, name: String(dicts[code]._meta.name), dir: dicts[code]._meta.dir === "rtl" ? "rtl" : "ltr"}))
    }

    /** "rtl" or "ltr" for the language in use. */
    const dir = () => dicts[lang]?._meta?.dir === "rtl" ? "rtl" : "ltr"

    /** The text of key in the language in use, with its {params} filled in (numbers formatted for it).
     * @param {string} key @param {Record<string, unknown>} [params] @returns {string} */
    function t(key, params = {}) {
        const from = dicts[lang]?.[key] !== undefined ? lang : "en"
        let value = dicts[from]?.[key]
        if (value === undefined) return key
        if (typeof value === "object") value = value[new Intl.PluralRules(from).select(Number(params.count))] ?? value.other
        return String(value).replace(/\{(\w+)\}/g, (whole, name) => name in params ? format(params[name], from) : whole)
    }
    /** @param {unknown} value @param {string} code */
    const format = (value, code) => typeof value === "number" ? new Intl.NumberFormat(code).format(value) : String(value)

    /** The language to start with for a browser in uiLanguage (chrome.i18n.getUILanguage()), among the
     * available codes: the same one, else the same base language (pt-PT gets pt if there is one), else
     * a variant of it (pt gets pt-BR, zh-TW zh-CN), else English.
     * @param {string | undefined} uiLanguage @param {string[]} available */
    function pick(uiLanguage, available) {
        const wanted = String(uiLanguage || "").replace("_", "-").toLowerCase()
        const base = wanted.split("-")[0]
        const find = (/** @type {(code: string) => boolean} */ test) => available.find(code => test(code.toLowerCase()))
        return find(code => code === wanted) || find(code => code === base) || find(code => code.split("-")[0] === base) || "en"
    }

    /** The language to use: the one Settings stored while Auto Flow still has it (bn and ur were dropped
     * in 1.6.1), else pick() for the browser's.
     * @param {unknown} stored @param {string | undefined} uiLanguage */
    function resolve(stored, uiLanguage) {
        const available = languages().map(l => l.code)
        return typeof stored === "string" && available.includes(stored) ? stored : pick(uiLanguage, available)
    }

    return {add, use, languages, dir, t, pick, resolve, get lang() { return lang }}
})()
