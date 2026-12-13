// The UI's texts: t() and rich() over src/i18n.js, with English always loaded (the fallback for a key a
// language lacks) and the list of languages from src/messages.js. The chosen language's own file is
// loaded by lib/language.ts before the UI renders. Runs in the extension pages (and in node for the tests).
import {Fragment, createElement} from "react"
import type {ReactNode} from "react"
import "../../i18n.js"
import "../../messages.js"
import en from "../../i18n/en.json" with {type: "json"}

const i18n = globalThis.autoFlowI18n
i18n.add("en", en)

/** The text of key in the language in use, with its {params}; count picks a plural form. */
export const t = (key: string, params?: Record<string, unknown>) => i18n.t(key, params)

type Tag = (children: ReactNode, key: number) => ReactNode
// The markup a text may hold: <b>, <code> and <br/>; a caller adds its own (a link, <a>).
const TAGS: Record<string, Tag> = {
    b: (children, key) => createElement("strong", {key}, children),
    code: (children, key) => createElement("code", {key, dir: "ltr"}, children),
    br: (_, key) => createElement("br", {key}),
}

/** t() for a text with markup and React nodes as params: the markup is read from the translation
 * first, so a param (a URL, say) is never taken for markup. */
export function rich(key: string, params: Record<string, ReactNode> = {}, tags: Record<string, Tag> = {}): ReactNode {
    const all = {...TAGS, ...tags}
    // t() with every param left as {name}, counts excepted (they pick the plural form and are formatted there).
    const counts = Object.fromEntries(Object.entries(params).filter(([, v]) => typeof v === "number"))
    const text = i18n.t(key, counts)
    let n = 0
    const fill = (part: string): ReactNode[] => part.split(/(\{\w+\})/).filter(Boolean).map(piece => {
        const name = /^\{(\w+)\}$/.exec(piece)?.[1]
        return name && name in params ? createElement(Fragment, {key: n++}, params[name]) : piece
    })
    const out: ReactNode[] = []
    const pattern = /<(\w+)\/>|<(\w+)>([^]*?)<\/\2>/g
    let last = 0
    for (let m; (m = pattern.exec(text));) {
        out.push(...fill(text.slice(last, m.index)))
        const name = m[1] ?? m[2]
        out.push(all[name] ? all[name](m[3] === undefined ? null : fill(m[3]), n++) : m[0])
        last = pattern.lastIndex
    }
    out.push(...fill(text.slice(last)))
    return out
}
