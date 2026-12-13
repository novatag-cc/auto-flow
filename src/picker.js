// Injected on demand from the side panel (after store.js, records-data.js, overlay.js and selector.js):
// highlights the element under the mouse and, on click, saves a CSS selector for it as a step of
// the flow in __autoFlowPickTarget.flow. Esc cancels.
(() => {
    if (window.__autoFlowPicking) return
    window.__autoFlowPicking = true
    // The panel shows this tab locked, and its Stop cancels, until flash() says it is over.
    globalThis.autoFlowStop = cancel
    chrome.runtime.sendMessage({type: "play-started", which: "pick"}).catch(() => {})

    const target = window.__autoFlowPickTarget
    globalThis.autoFlowI18n.use(target.language) // the panel's language, for the toast
    const {COLORS, t} = globalThis.autoFlowOverlay
    const box = document.createElement("div")
    box.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;" +
        `border:2px solid ${COLORS.accent};background:${COLORS.accentBg};border-radius:3px;display:none`
    document.documentElement.append(box)
    const toast = globalThis.autoFlowOverlay.toast(t(target.action === "fill" ? "onpage.pickFill" : "onpage.pickClick"))

    // Clicks usually land on an icon or span inside the real control.
    function clickable(el) {
        const control = target.action === "fill"
            ? "input, textarea, select, [contenteditable]"
            : "button, a, input, select, label, summary, [role=button], [role=link], [onclick]"
        return el.closest(control) || el
    }

    const {unique, selectorFor, eventTarget} = globalThis.autoFlowSelector

    function onMove(e) {
        if (e.target === toast) return
        const r = clickable(eventTarget(e)).getBoundingClientRect()
        Object.assign(box.style, {display: "block", top: r.top + "px", left: r.left + "px",
            width: r.width + "px", height: r.height + "px"})
    }

    // Swallow the whole press so the page never reacts to the picking click.
    function block(e) {
        e.preventDefault()
        e.stopImmediatePropagation()
    }

    function onClick(e) {
        block(e)
        if (e.target === toast) return
        const selector = selectorFor(clickable(eventTarget(e)))
        stop()
        if (!unique(selector)) return flash(t("onpage.noUnique"))
        save(selector)
    }

    function onKey(e) {
        if (e.key !== "Escape") return
        block(e)
        cancel()
    }

    function cancel() {
        stop()
        flash(t("onpage.pickCancelled"))
    }

    async function save(selector) {
        const step = {action: target.action, selector, value: target.value, delay: target.delay}
        // The panel saved the flow just before picking and sent the row's position in it
        // (-1 for a new row) and its old selector, which double-checks it in case the list
        // changed since. The service worker applies it (editSteps in records-data.js).
        try {
            await store.editSteps(target.flow, {step, at: target.index, was: target.selector})
            flash(t("onpage.pickSaved", {selector}))
        } catch (err) {
            flash(t("onpage.pickFailed", {reason: err.message}))
        }
    }

    // Every way out of picking ends here: show the outcome, and unlock the panel or bring the popup
    // back (Chrome closed it the moment the page was clicked).
    function flash(text) {
        toast.textContent = text
        document.documentElement.append(toast)
        setTimeout(() => toast.remove(), 3000)
        chrome.runtime.sendMessage({type: "play-ended", which: "pick"}).catch(() => {})
    }

    const pressEvents = ["pointerdown", "mousedown", "pointerup", "mouseup"]
    function stop() {
        window.removeEventListener("mousemove", onMove, true)
        window.removeEventListener("click", onClick, true)
        window.removeEventListener("keydown", onKey, true)
        pressEvents.forEach(t => window.removeEventListener(t, block, true))
        box.remove()
        window.__autoFlowPicking = false
        globalThis.autoFlowStop = null
    }

    window.addEventListener("mousemove", onMove, true)
    window.addEventListener("click", onClick, true)
    window.addEventListener("keydown", onKey, true)
    pressEvents.forEach(t => window.addEventListener(t, block, true))
})()
