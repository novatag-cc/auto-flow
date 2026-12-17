// Injected on demand from the side panel (after store.js, records-data.js, overlay.js and selector.js):
// records what the user does on the page as steps of the flow in window.__autoFlowRecordTarget.flow.
// Clicks become "click" steps; a field becomes a "fill" step when it gets focus, with the value
// it has, updated as it changes. The page reacts normally. Each step is saved as soon as it happens, so a click
// that navigates away keeps everything recorded so far. Stop with the bar's button or Esc (the bar comes from overlay.js).
// When the page reloads, the service worker injects it again with the steps so far (bringBack there), and it goes on.
(() => {
    // One at a time: no recording while a flow plays (its clicks would be recorded) or twice.
    if (window.__autoFlowRecording || window.__autoFlowPlaying) return
    window.__autoFlowRecording = true

    const {flow, clear, language, steps: before} = window.__autoFlowRecordTarget
    globalThis.autoFlowI18n.use(language) // the panel's language, for the bar
    const {unique, selectorFor, eventTarget, controlFor} = globalThis.autoFlowSelector
    const {bar: openBar, stepRow, t, COLORS, LIST} = globalThis.autoFlowOverlay
    // Each step's delay is the time since the previous step, as the user took it (they may
    // have waited for something to load), rounded to 100 ms and at least 100 ms. The first
    // step has no previous one to measure from, so it gets the default delay from Settings
    // (firstDelay, sent by the panel). After a reload it is the time since the page could be recorded again.
    const MIN_DELAY = 100
    const firstDelay = window.__autoFlowRecordTarget.firstDelay ?? MIN_DELAY
    let lastAt = before ? performance.now() : null
    const delaySince = at => lastAt === null ? firstDelay : Math.max(MIN_DELAY, Math.round((at - lastAt) / 100) * 100)
    // A field becomes a fill step as soon as it gets focus (a click on it, on its label or on the
    // box around it, or Tab), with the value it already has (e.g. put there by the browser's
    // autofill). Typing then only updates that step's value when the field changes.
    let focusedAt = -1
    const watched = new WeakSet()
    // The focused element, inside shadow DOMs too (document.activeElement is only their host).
    function deepActive() {
        let el = document.activeElement
        while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
        return el || document.body
    }
    let count = 0
    let saving = Promise.resolve()
    let failed = "" // the last save that failed
    const fail = text => {
        failed = t("onpage.error", {reason: text})
        bar.set(failed)
    }

    const bar = openBar("", () => stop())
    // The panel shows this tab locked, and its Stop stops too, until the recording ends.
    globalThis.autoFlowStop = () => stop()
    const tell = message => chrome.runtime.sendMessage(message).catch(() => {})
    // recording: what the worker brings it back with after a reload. Back from one, the worker has it already.
    if (!before) tell({type: "play-started", which: "record", recording: {flow, language}})
    const show = () => bar.set(t("onpage.recording", {count}))
    show()
    // A recording replaces the flow's steps. The panel leaves that to the recorder, so the steps
    // are only cleared once it is running (a failed injection loses nothing), and first in line,
    // before any recorded step is saved.
    if (clear) saving = store.editSteps(flow, {clear: true})
        .catch(err => fail(t("onpage.cantClear", {reason: err.message})))

    // The recorded steps under the bar, the player's list in reverse: a row is added per step as
    // it is recorded, with its delay (mm:ss.mmm). 4 rows show; it scrolls, kept at the newest.
    const list = document.createElement("div")
    list.style.cssText = `display:none;max-height:${LIST.row * LIST.visible}px;overflow-y:auto;` +
        `font:${LIST.font};color:${COLORS.pending}`
    bar.bar.append(list)
    let lastRow = null
    function addRow(step, update) {
        const line = "✓ " + t(step.action === "fill" ? "onpage.stepFill" : "onpage.stepClick", {n: count, selector: step.selector})
        if (update && lastRow) { lastRow.text.textContent = line; return }
        const row = stepRow(line, step.delay)
        // Every step is green; the earlier ones dim.
        if (lastRow) lastRow.line.style.opacity = ".6"
        row.line.style.color = COLORS.done
        list.append(row.line)
        list.style.display = "block"
        list.scrollTop = list.scrollHeight
        lastRow = row
    }
    for (const step of before || []) {
        count++
        addRow(step)
    }
    if (before) show()

    // Text-like fields are recorded by their value, not by the click that focuses them.
    const TYPED = /^(text|email|password|search|tel|url|number|date|datetime-local|month|week|time|color|)$/
    const isTyped = el => el.matches("textarea, select") || (el.localName === "input" && TYPED.test(el.type))

    function add(step) {
        // Sent right away, as the page may be about to go; the service worker applies them one at a time, in
        // order, to the flow as saved (editSteps in records-data.js: editing the same field again only updates its value).
        saving = Promise.all([store.editSteps(flow, {step, mergeFill: true}), saving]).then(([{count: total}]) => {
            // The flow started empty, so its step count is the recorded count: unchanged means
            // the last fill was updated rather than a step added.
            const updated = total === count
            count = total
            addRow(step, updated)
            show()
        }).catch(err => fail(t("onpage.cantSaveStep", {reason: err.message})))
    }

    function selectorOf(el) {
        const selector = selectorFor(el)
        return unique(selector) ? selector : null
    }

    function onClick(e) {
        const target = eventTarget(e)
        if (!e.isTrusted || bar.bar.contains(target)) return
        const {el} = controlFor(target, "click", e.composedPath())
        if (isTyped(el)) return
        // A click that put the focus in a field (on a wrapper or label of a styled input, say)
        // was recorded as that field's fill by onFocus.
        if (performance.now() - focusedAt < 1000 && isTyped(deepActive())) return
        // A label's click is replayed by the browser on its control, which gets recorded instead.
        if (el.localName === "label" && el.control) return
        const selector = selectorOf(el)
        if (!selector) return
        const now = performance.now()
        add({action: "click", selector, value: "", delay: delaySince(now)})
        lastAt = now
    }

    // mergeFill (records-data.js) turns a fill of the field the last step already fills into an
    // update of its value, keeping its delay: focus then change make one step.
    function recordFill(e) {
        const el = eventTarget(e)
        if (!e.isTrusted || !(el instanceof Element) || !isTyped(el) || bar.bar.contains(el)) return
        const selector = selectorOf(el)
        if (!selector) return
        const now = performance.now()
        if (e.type === "focusin") {
            focusedAt = now
            // A shadow DOM keeps some events to itself: "change" never leaves it, and neither does
            // focus moving between two of its fields. Listen inside it too (focus, change and their
            // copies that also reach the window make the same step: mergeFill).
            const root = el.getRootNode()
            if (root instanceof ShadowRoot && !watched.has(root)) {
                watched.add(root)
                for (const type of ["focusin", "change"]) root.addEventListener(type, e => { if (!stopping) recordFill(e) }, true)
            }
        }
        add({action: "fill", selector, value: el.value, delay: delaySince(now)})
        lastAt = now
    }
    const onChange = recordFill
    const onFocus = recordFill

    let stopping = false
    let gone = false
    function unlisten() {
        stopping = true
        window.removeEventListener("click", onClick, true)
        window.removeEventListener("change", onChange, true)
        window.removeEventListener("focusin", onFocus, true)
    }
    async function stop() {
        if (stopping) return
        unlisten()
        // Without recording: a reload from here on doesn't bring it back. The panel stays locked until the last save.
        tell({type: "play-started", which: "record"})
        await saving
        if (gone) return
        window.removeEventListener("pagehide", leave)
        // It stays only to tell that a step wasn't saved; X (or Esc) closes it then.
        if (failed) bar.done(failed)
        else bar.close()
        window.__autoFlowRecording = false
        globalThis.autoFlowStop = null
        tell({type: "play-ended"})
    }
    // Nothing of it stays in a page Chrome may show again as it was (back/forward cache): the worker brings the
    // recording back there too, if it is still on.
    function leave() {
        gone = true
        unlisten()
        window.removeEventListener("pagehide", leave)
        bar.close()
        window.__autoFlowRecording = false
        globalThis.autoFlowStop = null
    }

    window.addEventListener("click", onClick, true)
    window.addEventListener("change", onChange, true)
    window.addEventListener("focusin", onFocus, true)
    window.addEventListener("pagehide", leave)
})()
