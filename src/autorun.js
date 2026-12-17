// Content script: runs the enabled flows saved for this page as soon as it loads, one after another
// in creation order, and again when the site changes the URL without loading a page (single-page
// apps). The service worker picks them (autorunSteps in records-data.js), leaves out the ones this
// profile can't decrypt and decrypts the rest, so this page never sees the stored records or the
// key. It answers nothing while "Pause all auto-runs" is on; Play still works.
{
    // The flows' attempts in a row (attemptsTracker in records-data.js). The mark one document leaves for the
    // next is in sessionStorage: this tab and site only.
    const MARK_KEY = "__autoFlowRuns"
    const saved = sessionStorage.getItem(MARK_KEY)
    sessionStorage.removeItem(MARK_KEY)
    let mark = null
    try { mark = JSON.parse(saved) } catch {} // the page can write there too
    const attempts = attemptsTracker(mark, {
        started: Date.now() - performance.now(),
        reloaded: performance.getEntriesByType("navigation")[0]?.type === "reload",
        now: Date.now(),
    })
    globalThis.autoFlowAttempts = attempts // for an auto-run the worker goes on with here
    // A step's real click makes Chrome call the navigation after it the user's. It is the flow's, unless the
    // user clicked or typed something after it (autoFlowClick in script.js).
    for (const type of ["pointerdown", "keydown"]) globalThis.addEventListener(type, e => {
        const click = globalThis.autoFlowClick
        if (click && e.isTrusted && !click.own(e)) click.last = false
    }, true)
    // Chrome's own reload button, F5 and address bar don't fire it, so they leave no mark.
    globalThis.navigation?.addEventListener("navigate", e => {
        const next = attempts.navigated(e.userInitiated && !globalThis.autoFlowClick?.last, Date.now())
        if (e.destination.sameDocument) return // no next document: the counts stay here
        if (next) sessionStorage.setItem(MARK_KEY, JSON.stringify(next))
        else sessionStorage.removeItem(MARK_KEY)
    })

    const flowOf = step => step.source.url + "\n" + step.source.id
    let last = "" // the URL last looked at
    let here = new Set() // the flows of that URL
    let queue = Promise.resolve() // one at a time: a run still going ends before the next starts
    let playing = null // the flow the run is at
    let covered = null // the flows of the URL the site moved to meanwhile

    async function autorun() {
        const url = location.href
        if (url === last) return
        const reply = await chrome.runtime.sendMessage({type: "autorun", url})
        if (location.href !== url) return // moved on meanwhile: that change has its own call
        const before = here
        const all = reply?.steps || []
        last = url
        here = new Set(all.map(flowOf))
        // A flow that covers the URL left too (a wildcard) already ran there.
        const steps = all.filter(step => !before.has(flowOf(step)))
        // held: a recording or a run is about to go on here after a load (service_worker.js).
        if (!steps.length || reply.held || window.__autoFlowPlaying || window.__autoFlowRecording || window.__autoFlowPicking) return
        const started = new Set()
        playing = flowOf(steps[0])
        covered = null
        try {
            await autoFlowRun(steps, {flows: reply.flows, settings: reply.settings, counts: reply.counts, attempts, applies(step) {
                const flow = flowOf(step)
                if (covered && !covered.has(flow)) return false
                started.add(playing = flow)
                return true
            }})
        } finally { playing = null }
        // Cut short by the move: the flows it didn't get to still run on the new URL, if they cover it.
        if (covered) for (const step of steps) if (!started.has(flowOf(step))) here.delete(flowOf(step))
    }

    // The site moved without a load while a run was playing or paused: the run ends, unless the flow it is at is
    // for the new URL too (a wildcard one), which goes on.
    async function moved() {
        if (!playing) return
        const url = location.href
        const reply = url === last ? null : await chrome.runtime.sendMessage({type: "autorun", url})
        if (location.href !== url || !playing || reply?.arriving) return // where the linked flow goes on
        covered = reply && new Set((reply.steps || []).map(flowOf))
        if (covered && !covered.has(playing)) globalThis.autoFlowStop?.()
    }
    const next = () => {
        moved().catch(() => {})
        queue = queue.then(autorun).catch(() => {})
    }
    next()
    globalThis.navigation?.addEventListener("currententrychange", next)
}
