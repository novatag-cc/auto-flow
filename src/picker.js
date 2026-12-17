// Injected on demand from the side panel (after store.js, records-data.js, overlay.js and selector.js):
// highlights the element under the mouse, with its name, and, on click, hands a CSS selector for it to the side panel, whose
// card saves it. With no card waiting (the popup, a panel closed meanwhile) it is saved here, as a step of the
// flow in __autoFlowPickTarget.flow. Esc cancels.
(() => {
    if (window.__autoFlowPicking) return
    window.__autoFlowPicking = true
    // The panel shows Target on, and its Stop cancels, until over() says it ended.
    globalThis.autoFlowStop = cancel
    chrome.runtime.sendMessage({type: "play-started", which: "pick"}).catch(() => {})

    const target = window.__autoFlowPickTarget
    globalThis.autoFlowI18n.use(target.language) // the panel's language, for the toast
    const {outline, nameTag, t} = globalThis.autoFlowOverlay
    const highlight = outline(), tag = nameTag()
    const toast = globalThis.autoFlowOverlay.toast(t(target.action === "fill" ? "onpage.pickFill" : "onpage.pickClick"))
    toast.style.display = "none" // it and the outline show only while the mouse is over the page

    const {unique, selectorFor, eventTarget, controlFor, nameOf} = globalThis.autoFlowSelector
    // Clicks usually land on an icon or span inside the real control, or on the box around it.
    const picked = e => controlFor(eventTarget(e), target.action)

    function onLeave() {
        toast.style.display = "none"
        highlight.to(null)
        tag.to(null)
    }

    function onMove(e) {
        toast.style.display = ""
        if (e.target === toast) return
        const {el, found} = picked(e)
        highlight.to(el)
        const name = `\u2066${nameOf(el)}\u2069` // reads left to right in Arabic too
        tag.to(el, found ? name : t(target.action === "fill" ? "onpage.notField" : "onpage.notClickable", {name}))
    }

    // Swallow the whole press so the page never reacts to the picking click.
    function block(e) {
        e.preventDefault()
        e.stopImmediatePropagation()
    }

    function onClick(e) {
        block(e)
        if (e.target === toast) return
        const selector = selectorFor(picked(e).el)
        stop()
        if (!unique(selector)) return over(t("onpage.noUnique"))
        save(selector)
    }

    function onKey(e) {
        if (e.key !== "Escape") return
        block(e)
        cancel()
    }

    function cancel() {
        stop()
        over()
    }

    async function save(selector) {
        if (await chrome.runtime.sendMessage({type: "picked", selector}).catch(() => false) === true) return over()
        const step = {action: target.action, selector, value: target.value, delay: target.delay}
        // The popup saved the flow just before picking and sent the row's position in it
        // (-1 for a new row) and its old selector, which double-checks it in case the list
        // changed since. The service worker applies it (editSteps in records-data.js).
        try {
            await store.editSteps(target.flow, {step, at: target.index, was: target.selector})
            over()
        } catch (err) {
            over(t("onpage.pickFailed", {reason: err.message}))
        }
    }

    // Every way out of picking ends here: show what went wrong, if anything, and tell the panel or bring the
    // popup back (Chrome closed it the moment the page was clicked).
    function over(problem) {
        if (problem) {
            toast.textContent = problem
            toast.style.display = ""
            document.documentElement.append(toast)
        }
        setTimeout(() => toast.remove(), problem ? 3000 : 0)
        chrome.runtime.sendMessage({type: "play-ended", which: "pick"}).catch(() => {})
    }

    const pressEvents = ["pointerdown", "mousedown", "pointerup", "mouseup"]
    function stop() {
        onLeave()
        window.removeEventListener("mousemove", onMove, true)
        document.documentElement.removeEventListener("mouseleave", onLeave)
        window.removeEventListener("click", onClick, true)
        window.removeEventListener("keydown", onKey, true)
        pressEvents.forEach(t => window.removeEventListener(t, block, true))
        window.__autoFlowPicking = false
        globalThis.autoFlowStop = null
    }

    window.addEventListener("mousemove", onMove, true)
    document.documentElement.addEventListener("mouseleave", onLeave)
    window.addEventListener("click", onClick, true)
    window.addEventListener("keydown", onKey, true)
    pressEvents.forEach(t => window.addEventListener(t, block, true))
})()
