// The dictionaries in src/i18n/*.json: every language has every key English has (and no other), the
// same {params} and markup, the plural forms its language needs, the ASCII quotes the bar's error
// parser reads, its Chrome _locales folder, and src/messages.js is up to date. Then the lookup itself
// (src/i18n.js) and the language picked for a browser. Usage: node --test test/i18n.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import path from "node:path"
import vm from "node:vm"
import assert from "node:assert/strict"
import {OUTPUT, generate, readDictionaries} from "../scripts/gen-i18n.mjs"

const root = path.join(import.meta.dirname, "..")
const dicts = readDictionaries()
const {en} = dicts
const codes = Object.keys(dicts)
const forms = value => typeof value === "object" ? Object.values(value) : [value]
const params = value => [...new Set(forms(value).flatMap(text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1])))].sort()
const tags = value => forms(value).map(text => [...text.matchAll(/<\/?\w+\/?>/g)].map(m => m[0]).sort().join(" "))
// The words for "password" and "login" (the UI says passphrase and key), per language.
const BANNED = {
    en: /password|log ?in/i, "pt-BR": /senha|login/i, es: /contraseña|iniciar sesión/i, fr: /mot de passe|connexion/i,
    ru: /пароль|логин/i, "zh-CN": /密码|登录/, hi: /पासवर्ड|लॉग ?इन/, ar: /كلمة (المرور|السر)|تسجيل الدخول/,
    de: /passwort|kennwort|anmeld/i, it: /password|login/i, ja: /パスワード|ログイン/, ko: /비밀번호|패스워드|로그인/,
}

test("the twelve languages are there, and no others", () => {
    assert.deepEqual(codes.sort(), ["ar", "de", "en", "es", "fr", "hi", "it", "ja", "ko", "pt-BR", "ru", "zh-CN"])
})

for (const code of codes) test(`${code}: complete and consistent with English`, () => {
    const dict = dicts[code]
    assert.equal(typeof dict._meta?.name, "string", "_meta.name")
    assert.ok(["ltr", "rtl"].includes(dict._meta.dir), "_meta.dir is ltr or rtl")
    const keys = Object.keys(dict).filter(k => k !== "_meta")
    const base = Object.keys(en).filter(k => k !== "_meta")
    assert.deepEqual(base.filter(k => !(k in dict)), [], "missing keys")
    assert.deepEqual(keys.filter(k => !(k in en)), [], "keys English doesn't have")
    const needed = new Intl.PluralRules(code).resolvedOptions().pluralCategories
    for (const key of base) {
        const value = dict[key], english = en[key]
        if (typeof english === "object") {
            assert.equal(typeof value, "object", `${key}: plural forms`)
            for (const form of needed) assert.equal(typeof value[form], "string", `${key}: "${form}" form`)
            assert.deepEqual(Object.keys(value).filter(f => !needed.includes(f)), [], `${key}: forms ${code} doesn't use`)
        } else assert.equal(typeof value, "string", key)
        assert.deepEqual(params(value), params(english), `${key}: params`)
        for (const markup of tags(value)) assert.equal(markup, tags(english)[0], `${key}: markup`)
        for (const text of forms(value)) assert.doesNotMatch(text, BANNED[code] ?? /password/i, `${key}: say passphrase or key`)
    }
    for (const key of ["onpage.invalid", "onpage.many", "onpage.disabled", "onpage.none"])
        for (const text of forms(dict[key])) assert.ok(text.includes('"{selector}"'), `${key}: the selector in ASCII quotes`)
})

test("every language has its _locales folder, and every folder a language", () => {
    const folders = fs.readdirSync(path.join(root, "_locales")).sort()
    assert.deepEqual(folders, codes.map(code => code.replace("-", "_")).sort())
    for (const folder of folders) {
        const messages = JSON.parse(fs.readFileSync(path.join(root, "_locales", folder, "messages.json"), "utf8"))
        assert.ok(messages.appName.message.startsWith("Auto Flow – "), `${folder}: the name starts with the brand`)
        assert.ok(messages.appName.message.length <= 75, `${folder}: Chrome's limit for a name`)
        assert.equal(messages.actionTitle.message, "Auto Flow", `${folder}: the toolbar tooltip is just the brand`)
        assert.ok(messages.appDescription.message && messages.actionTitle.message, folder)
        assert.ok(messages.appDescription.message.length <= 132, `${folder}: Chrome's limit for a description`)
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"))
    assert.equal(manifest.default_locale, "en")
    assert.equal(manifest.name, "__MSG_appName__")
})

test("src/messages.js is generated from the dictionaries (npm run build)", () => {
    assert.ok(fs.readFileSync(OUTPUT, "utf8") === generate(), "src/messages.js is stale: run npm run build")
})

function loadI18n() {
    const ctx = vm.createContext({Intl})
    for (const file of ["i18n.js", "messages.js"]) vm.runInContext(fs.readFileSync(path.join(root, "src", file), "utf8"), ctx)
    return ctx.autoFlowI18n
}

test("t: the language in use, English for what it lacks, plural forms, formatted numbers", () => {
    const i18n = loadI18n()
    const listed = i18n.languages().map(l => l.code)
    assert.equal(listed[0], "en")
    assert.deepEqual([...listed].sort(), [...codes].sort())
    assert.equal(i18n.t("onpage.played", {count: 1}), "Auto Flow: played 1 step")
    assert.equal(i18n.t("onpage.played", {count: 2}), "Auto Flow: played 2 steps")
    i18n.use("ru")
    assert.equal(i18n.lang, "ru")
    assert.notEqual(i18n.t("onpage.played", {count: 2}), i18n.t("onpage.played", {count: 5}), "few and many differ")
    i18n.add("ru", {"onpage.stop": undefined})
    assert.equal(i18n.t("onpage.stop"), "Stop", "a missing key falls back to English")
    assert.equal(i18n.t("no.such.key"), "no.such.key")
    i18n.use("fr")
    assert.match(i18n.t("onpage.stoppedAfter", {count: 1234}), /1 234|1 234/, "numbers in the language's format")
    i18n.use("ar")
    assert.equal(i18n.dir(), "rtl")
    i18n.use("xx")
    assert.equal(i18n.lang, "en", "an unknown language is English")
    assert.equal(i18n.dir(), "ltr")
})

test("the language for a browser: the same, its base, a variant of it, else English", () => {
    const {pick} = loadI18n()
    const available = codes
    const cases = {
        "pt-BR": "pt-BR", pt: "pt-BR", "pt-PT": "pt-BR", "pt_BR": "pt-BR", "zh-CN": "zh-CN", zh: "zh-CN", "zh-TW": "zh-CN",
        "en-US": "en", "en-GB": "en", "es-419": "es", es: "es", "fr-CA": "fr", ar: "ar", "ar-EG": "ar", hi: "hi", bn: "en",
        "ru-RU": "ru", ur: "en", "ur-PK": "en", de: "de", "de-AT": "de", "de-CH": "de", it: "it", "it-CH": "it", ja: "ja",
        "ja-JP": "ja", ko: "ko", "ko-KR": "ko", nl: "en", "": "en", [undefined]: "en",
    }
    for (const [ui, want] of Object.entries(cases)) assert.equal(pick(ui === "undefined" ? undefined : ui, available), want, ui)
    assert.equal(pick("pt-PT", [...available, "pt-PT"]), "pt-PT", "an exact match first")
    assert.equal(pick("pt-BR", ["en", "pt"]), "pt", "the base language")
})

test("a stored language Auto Flow no longer has (bn, ur) gives way to the browser's, else English", () => {
    const {resolve, t, use} = loadI18n()
    assert.equal(resolve("fr", "de-DE"), "fr", "a language it has stays")
    for (const gone of ["bn", "ur", "xx", "", undefined, null, 3]) {
        assert.equal(resolve(gone, "ja-JP"), "ja", String(gone))
        assert.equal(resolve(gone, "bn-BD"), "en", String(gone))
        assert.equal(resolve(gone, undefined), "en", String(gone))
    }
    use(resolve("ur", "ur-PK"))
    assert.equal(t("onpage.played", {count: 2}), "Auto Flow: played 2 steps", "English texts, never blank")
})
