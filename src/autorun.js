// Content script: runs the enabled flows saved for this page as soon as it loads, one after another
// in creation order, and again when the site changes the URL without loading a page (single-page
// apps). The service worker picks them (autorunSteps in records-data.js), leaves out the ones this
// profile can't decrypt and decrypts the rest, so this page never sees the stored records or the
// key. It answers nothing while "Pause all auto-runs" is on; Play still works.
{
    const flowOf = step => step.source.url + "\n" + step.source.id
    let last = "" // the URL last looked at
    let here = new Set() // the flows of that URL
    let queue = Promise.resolve() // one at a time: a run still going ends before the next starts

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
        if (!steps.length || window.__autoFlowPlaying || window.__autoFlowRecording || window.__autoFlowPicking) return
        await autoFlowRun(steps, {maxAttempts: reply.maxAttempts, settings: reply.settings})
    }
    const next = () => { queue = queue.then(autorun).catch(() => {}) }
    next()
    globalThis.navigation?.addEventListener("currententrychange", next)
}
