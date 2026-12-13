// Selector helpers for the page: how many elements a selector matches, and building one that
// matches only a given element. Content script (the player counts matches), and injected on demand
// with the picker and the recorder. The side panel's checkUnique (hooks/useFlowEditor.ts) keeps its own
// copy of count(): its function is serialized into the page and can't reach this file.
// Kept when already there, unless it is an older copy without query() (a tab opened before the
// extension reloaded): this file holds no state, so replacing that one is safe.
globalThis.autoFlowSelector = globalThis.autoFlowSelector?.query ? globalThis.autoFlowSelector : (() => {
    // Some pages put their fields in a shadow DOM (login widgets often do), which querySelector
    // doesn't enter. A selector there reads "host >>> inner": the part after ">>>" is looked up in
    // the shadow root of what the part before it matched (open shadow roots only).
    const SHADOW = " >>> "
    function queryAll(selector, root = document) {
        let found = [root]
        for (const part of selector.split(SHADOW)) {
            found = found.flatMap(node => {
                const scope = node === root ? root : node.shadowRoot
                return scope ? [...scope.querySelectorAll(part)] : []
            })
        }
        return found
    }
    /** How many elements match selector; -1 when it isn't a valid CSS selector. */
    function count(selector) {
        try { return queryAll(selector).length } catch { return -1 }
    }
    const unique = selector => count(selector) === 1
    /** The one element selector matches, or null. */
    const query = selector => count(selector) === 1 ? queryAll(selector)[0] : null
    /** The element an event really happened on: events from a shadow DOM reach the page's
     * listeners retargeted to its host. */
    const eventTarget = e => e.composedPath?.()[0] instanceof Element ? e.composedPath()[0] : e.target

    // Prefer stable hooks (id, test ids, name, aria-label) and fall back to a
    // structural path; nth-of-type paths break when the page layout changes.
    function selectorFor(el) {
        // Inside a shadow DOM: the host's selector, then the element's within that shadow root.
        const root = el.getRootNode()
        if (root instanceof ShadowRoot) {
            const inner = selectorIn(el, root)
            return inner && selectorFor(root.host) + SHADOW + inner
        }
        return selectorIn(el, document)
    }
    function selectorIn(el, root) {
        const unique = selector => { try { return root.querySelectorAll(selector).length === 1 } catch { return false } }
        const path = []
        for (let node = el; node && node.nodeType === 1 && node !== document.documentElement; node = node.parentElement) {
            const tag = node.localName
            if (node.id && unique("#" + CSS.escape(node.id))) {
                path.unshift("#" + CSS.escape(node.id))
                return path.join(" > ")
            }
            for (const attr of ["data-testid", "data-test", "data-qa", "name", "aria-label", "title"]) {
                const value = node.getAttribute(attr)
                if (!value) continue
                const candidate = [`${tag}[${attr}="${CSS.escape(value)}"]`, ...path].join(" > ")
                if (unique(candidate)) return candidate
            }
            const classes = [...node.classList].filter(c => !/\d{3,}|^(hover|focus|active)/.test(c))
                .slice(0, 2).map(c => "." + CSS.escape(c)).join("")
            let part = tag + classes
            const sameTag = node.parentElement ? [...node.parentElement.children].filter(c => c.localName === tag) : []
            if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(node) + 1})`
            path.unshift(part)
            if (unique(path.join(" > "))) return path.join(" > ")
        }
        return path.join(" > ")
    }

    return {count, unique, query, selectorFor, eventTarget}
})()
