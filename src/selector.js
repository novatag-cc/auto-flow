// Selector helpers for the page: how many elements a selector matches, building one that matches only a
// given element, and which element that should be for the one under the mouse (controlFor). Content script (the player counts matches), and injected on demand
// with the picker and the recorder. The side panel's checkUnique (hooks/useFlowEditor.ts) keeps its own
// copy of count(): its function is serialized into the page and can't reach this file.
// Kept when already there, unless it is an older copy without controlFor() (a tab opened before the
// extension reloaded): this file holds no state, so replacing that one is safe.
globalThis.autoFlowSelector = globalThis.autoFlowSelector?.controlFor ? globalThis.autoFlowSelector : (() => {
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
        return found.filter(el => !el.closest("[data-auto-flow]")) // not Auto Flow's own bar (overlay.js)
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

    // What takes a click, and what can be filled.
    const CONTROLS = "button, a, input, select, textarea, label, summary, [onclick], " +
        ["button", "link", "menuitem", "menuitemcheckbox", "menuitemradio", "tab", "option", "checkbox", "radio", "switch"]
            .map(role => `[role=${role}]`).join(", ")
    const FIELDS = "input, textarea, select, [contenteditable]"
    const WRAP = 24   // px a wrapper may stick out around its control on each side
    const LIMIT = 200 // an element with more than this inside is a region of the page, not a wrapper

    // The page as rendered, shadow roots and slots included: an element's parent and its child nodes.
    const up = el => el.assignedSlot || el.parentElement || el.parentNode?.host || null
    function down(el) {
        const slotted = el.localName === "slot" ? el.assignedNodes() : []
        return [...(slotted.length ? slotted : (el.shadowRoot || el).childNodes)]
    }
    const visible = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible"

    /** The visible controls inside el, not counting one inside another: none, one, or two when there are more
     * (or too many elements to tell). */
    function controlsIn(el, controls) {
        const found = [], queue = down(el)
        for (let seen = 0; queue.length && found.length < 2;) {
            const node = queue.pop()
            if (node.nodeType !== 1) continue
            if (++seen > LIMIT) return [null, null]
            if (node.matches(controls) && visible(node)) found.push(node)
            else queue.push(...down(node).slice(0, LIMIT + 1))
        }
        return found
    }
    function wraps(el, control) {
        const w = el.getBoundingClientRect(), c = control.getBoundingClientRect()
        return Math.max(c.left - w.left, c.top - w.top, w.right - c.right, w.bottom - c.bottom) <= WRAP
    }
    /** The outermost element around el with the hand cursor, which is inherited; null without it, or when the
     * whole page has it. */
    function pointerAround(el) {
        const hand = node => getComputedStyle(node).cursor === "pointer"
        if (!hand(el)) return null
        for (let parent = up(el); parent && hand(parent); parent = up(parent)) el = parent
        return el === document.body || el === document.documentElement ? null : el
    }

    /** The element to save for the one under the mouse, and whether it looks like something to click (or to fill,
     * with action "fill"): the nearest control around it; else the only one inside it, when it is just its
     * wrapper; else, for a click, what has the hand cursor; else el itself.
     * path: a click's composedPath(). A control inside that the click didn't go through isn't taken. */
    function controlFor(el, action, path) {
        const controls = action === "fill" ? FIELDS : CONTROLS
        for (let node = el; node; node = up(node)) if (node.matches(controls)) return {el: node, found: true}
        const [control, another] = controlsIn(el, controls)
        if (control && !another && wraps(el, control))
            return path && !path.includes(control) ? {el, found: false} : {el: control, found: true}
        const pointer = action === "fill" ? null : pointerAround(el)
        return {el: pointer && another === undefined ? pointer : el, found: !!pointer}
    }

    const NAME = 40
    // The text el shows, up to a little over NAME characters. Never what is typed in a field or an editor.
    function textOf(el) {
        let text = ""
        const queue = [el]
        for (let seen = 0; queue.length && seen < LIMIT && text.length <= NAME; seen++) {
            const node = queue.shift()
            if (node.nodeType === 3) text = `${text} ${node.data}`.replace(/\s+/g, " ").trim()
            if (node.nodeType !== 1 || node.isContentEditable || node.matches(FIELDS + ", script, style, noscript")) continue
            const {display, visibility} = getComputedStyle(node)
            if (display !== "none" && visibility === "visible") queue.unshift(...down(node).slice(0, LIMIT))
        }
        return text
    }
    /** What to call el on the page: its tag and its label or text, e.g. button "Save". Never a field's value. */
    function nameOf(el) {
        const attr = name => el.getAttribute(name)?.replace(/\s+/g, " ").trim()
        const label = attr("aria-label") || (el.labels?.[0] && textOf(el.labels[0])) || textOf(el) || attr("placeholder") || attr("title") || ""
        const chars = [...label]
        return el.localName + (label && ` "${chars.length > NAME ? chars.slice(0, NAME).join("") + "…" : label}"`)
    }

    return {count, unique, query, selectorFor, eventTarget, controlFor, nameOf}
})()
