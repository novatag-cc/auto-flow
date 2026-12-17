// Plain data transforms for the stored records, kept free of DOM and chrome.* so
// they can be tested with node (test/records.test.mjs). Used by the side panel UI (src/popup), the
// content scripts (autorun.js: autorunSteps; script.js: defaultSettings), the service worker (the
// picker's and the recorder's step edits) and the native host's merge. Classic script: the content
// scripts load it, the side panel injects it again before Play, Target and Record.
// Shape: flows = {pageKey: {flowId: flow}}, flow = {name, steps, created, disabled?, next?},
// step = {action: "click"|"fill"|"redirect", selector, value, delay, target?} (older steps are a bare selector
// string). A redirect's selector holds its address: a version before 1.7 finds no element for it and stops there,
// and keeps it when it saves the flow. next = {url, id}: the flow of another page this one continues in; those
// versions drop it when they save the flow. maxAttempts = {<attemptsKey>: n}, per flow. It sits beside the flows so a version before 1.6.9,
// which rewrites a flow without keys it doesn't know, can't drop it. Those versions saved it per site
// ({origin: n}): still the limit of the flows there without their own (flowAttempts).
// Flows are keyed by id inside their page rather than in a list, so the host's add-only
// merge folds the same flow from two profiles together instead of keeping two copies.
// Before 1.3 there was one flow per page: autos = {pageKey: [step, ...]}, disabled =
// {pageKey: true}. migrate() turns that into the page's flow "0"; it is applied on every
// write (and by the host's merge), so old records move over the first time anything is saved.
// Only function declarations at the top: the picker and the recorder inject this file again
// into pages that already have it as a content script, where a second const would throw.
// Types: types/model.d.ts.
// @ts-check

// Steps saved before actions existed are a bare selector string or {selector, delay}.
/** @param {StoredStep} step @returns {Step} */
function normalize(step) {
    if (typeof step === "string") step = {selector: step}
    return {action: "click", value: "", delay: 0, ...step}
}

// The records with every old-shape page moved into flows; autos and disabled come back
// empty so writing the result clears them. A page that already has flow "0" keeps it.
/** @param {Records} data @returns {MigratedRecords} */
function migrate(data) {
    const flows = {...data.flows}
    for (const [url, steps] of Object.entries(data.autos || {})) {
        if (flows[url]?.["0"]) continue
        /** @type {StoredFlow} */
        const flow = {steps, created: 0}
        if ((data.disabled || {})[url]) flow.disabled = true
        flows[url] = {...flows[url], "0": flow}
    }
    return {...data, flows, autos: {}, disabled: {}}
}

// Every flow, one entry each, by page then creation order; steps normalized.
/** @param {Records} data @returns {Flow[]} */
function listFlows(data) {
    const {flows} = migrate(data)
    return Object.keys(flows).sort().flatMap(url => Object.entries(flows[url])
        .map(([id, flow]) => {
            const next = linkedFlow(flows, flow.next)
            return {
                url, id,
                name: flow.name || "",
                steps: (flow.steps || []).map(normalize),
                disabled: !!flow.disabled,
                created: flow.created || 0,
                ...(next ? {next} : {}),
            }
        })
        .sort((a, b) => a.created - b.created))
}

// Where a flow's link leads now, or null when that flow is gone (deleted by a version before 1.7, or not in an
// imported file). Found by its id when its address changed without the link.
/** @param {Record<PageKey, StoredPage>} flows @param {FlowRef | undefined} link @returns {FlowRef | null} */
function linkedFlow(flows, link) {
    if (!link) return null
    const {url, id} = link
    if (flows[url]?.[id]) return {url, id}
    const moved = id === "0" ? undefined : Object.keys(flows).find(page => flows[page][id])
    return moved === undefined ? null : {url: moved, id}
}

// Every flow's link, through change (null: no link).
/** @param {Record<PageKey, StoredPage>} flows @param {(link: FlowRef) => FlowRef | null} change */
function mapLinks(flows, change) {
    return Object.fromEntries(Object.entries(flows).map(([url, page]) => [url, Object.fromEntries(Object.entries(page).map(([id, flow]) => {
        if (!flow?.next) return [id, flow]
        const {next, ...rest} = flow
        const to = change(next)
        return [id, to ? {...rest, next: to} : rest]
    }))]))
}

// Links a flow to the one it continues in; null takes the link away.
/** @param {Records} data @param {FlowRef} from @param {FlowRef | null} to @returns {RecordsPatch} */
function linkFlow(data, from, to) {
    const saved = migrate(data).flows[from.url]?.[from.id]
    if (!saved) return {}
    const {next, ...flow} = saved
    return withFlow(data, from.url, from.id, to ? {...flow, next: {url: to.url, id: to.id}} : flow)
}

// A new, empty flow at url, last of the flows that run on that page, which from continues in. Auto-run starts off.
/** @param {Records} data @param {FlowRef} from @param {PageKey} url @param {string} name @returns {{flow: FlowTarget, patch: RecordsPatch}} */
function addLinkedFlow(data, from, url, name) {
    const here = listFlows(data).filter(flow => flow.url === url || urlMatches(url, flow.url))
    const flow = {url, id: crypto.randomUUID(), name, created: Math.max(Date.now(), ...here.map(f => f.created + 1)), disabled: true}
    const added = withFlow(data, url, flow.id, {name, steps: [], created: flow.created, disabled: true})
    return {flow, patch: {...added, ...linkFlow({...data, ...added}, from, flow)}}
}

// The address a redirect step opens from page, or null when it isn't one it may open: a full http(s) address, or
// a path of the page's own site ("/cart").
/** @param {string} address @param {string} page @returns {string | null} */
function redirectUrl(address, page) {
    const text = address.trim()
    const full = /^https?:\/\//i.test(text)
    if (!full && !text.startsWith("/")) return null
    try {
        const url = new URL(text, page)
        return /^https?:$/.test(url.protocol) && !url.username && !url.password && (full || url.origin === new URL(page).origin) ? url.href : null
    } catch {
        return null
    }
}

// What the page's player needs to know of flows, by attemptsKey: name, for its messages; max attempts on that
// page; and the flow each continues in.
/** @param {Records} data @param {FlowRef[]} refs @param {string | null} [page] @returns {RunFlows} */
function runFlows(data, refs, page) {
    const all = listFlows(data)
    return Object.fromEntries(refs.flatMap(({url, id}) => {
        const flow = all.find(f => f.url === url && f.id === id)
        return flow ? [[attemptsKey(url, id), {
            name: flow.name, maxAttempts: flowAttempts(data.maxAttempts, flow, page), ...(flow.next ? {next: flow.next.url} : {}),
        }]] : []
    }))
}

// A flow's steps as a run plays them, each with where it is saved.
/** @param {Flow} flow @returns {RunStep[]} */
function runSteps(flow) {
    return flow.steps.map((step, index) => ({...step, source: {url: flow.url, id: flow.id, index}}))
}

// What runs on page load: the steps of every enabled flow matching the page, flow after
// flow in creation order, as one run. Each step
// carries source = {url, id, index}: the flow and position it came from, so a manual run
// can point the side panel at a failed step. skip: flows to leave out (locked ones, see vault.js).
/** @param {Records} data @param {string} pageUrl @param {(flow: Flow) => boolean} [skip] @returns {RunStep[]} */
function autorunSteps(data, pageUrl, skip = () => false) {
    return listFlows(data)
        .filter(flow => !flow.disabled && urlMatches(pageUrl, flow.url) && !skip(flow))
        .sort((a, b) => a.created - b.created) // stable: same-age flows keep page order
        .flatMap(runSteps)
}

// Each change returns the keys to write back with store.set (whole top-level values).
/** @param {Records} data @param {PageKey} url @param {FlowId} id @param {StoredFlow | null} flow @returns {RecordsPatch & {flows: Record<PageKey, StoredPage>}} */
function withFlow(data, url, id, flow) {
    const patch = migrate(data)
    const page = {...patch.flows[url]}
    if (flow) page[id] = flow
    else delete page[id]
    if (Object.keys(page).length) patch.flows[url] = page
    else delete patch.flows[url]
    return {flows: patch.flows, autos: {}, disabled: {}}
}

// A flow that continued in a deleted one no longer does.
/** @param {Records} data @param {PageKey} url @param {FlowId} id */
function deleteFlow(data, url, id) {
    const {flows, ...rest} = withFlow(data, url, id, null)
    return {...rest, flows: mapLinks(flows, link => link.url === url && link.id === id ? null : link), ...dropAttempts(data, url, [id])}
}

// The max attempts without those of the given flows of url; nothing to write when they have none.
/** @param {Records} data @param {PageKey} url @param {FlowId[]} ids @returns {RecordsPatch} */
function dropAttempts(data, url, ids) {
    const keys = ids.map(id => attemptsKey(url, id)).filter(key => data.maxAttempts?.[key])
    if (!keys.length) return {}
    return {maxAttempts: Object.fromEntries(Object.entries(data.maxAttempts || {}).filter(([key]) => !keys.includes(key)))}
}

// The URL screen's Clear all: every flow saved under that exact key. Wildcard keys that
// also match the page belong to other pages too, so they stay.
/** @param {Records} data @param {PageKey} url @returns {RecordsPatch} */
function deleteUrl(data, url) {
    const {flows} = migrate(data)
    const ids = Object.keys(flows[url] || {})
    delete flows[url]
    return {flows: mapLinks(flows, link => link.url === url ? null : link), autos: {}, disabled: {}, ...dropAttempts(data, url, ids)}
}

// Puts flows in a new run order (order: [{url, id}], first runs first) by handing their
// creation times back out in that order. Times only ever go up from the smallest one, so
// flows outside the list keep their place relative to each other.
/** @param {Records} data @param {{url: PageKey, id: FlowId}[]} order @returns {RecordsPatch} */
function reorderFlows(data, order) {
    const patch = migrate(data)
    const times = order.map(({url, id}) => patch.flows[url]?.[id]?.created || 0).sort((a, b) => a - b)
    let previous = -Infinity
    order.forEach(({url, id}, i) => {
        const flow = patch.flows[url]?.[id]
        if (!flow) return
        const created = Math.max(times[i], previous + 1) // same-age flows (old records are all 0) get spread out
        patch.flows[url] = {...patch.flows[url], [id]: {...flow, created}}
        previous = created
    })
    return {flows: patch.flows, autos: {}, disabled: {}}
}

// What an editor's Save writes for one flow: its name, steps, enabled state and, when
// it was changed, its max attempts. A flow with no steps stays (Delete removes it), and so does its link.
/** @param {Records} data @param {PageKey} url @param {FlowId} id @param {EditorValues} values @returns {RecordsPatch} */
function applyEditor(data, url, id, {name, steps, enabled, created, maxAttempts}) {
    /** @type {StoredFlow} */
    const flow = {name, steps, created}
    if (!enabled) flow.disabled = true
    const next = migrate(data).flows[url]?.[id]?.next
    if (next) flow.next = next
    /** @type {RecordsPatch} */
    const patch = withFlow(data, url, id, flow)
    if (maxAttempts) patch.maxAttempts = {...data.maxAttempts, [attemptsKey(url, id)]: maxAttempts}
    return patch
}

// A new address for every flow saved under from, as one patch: they join the ones saved under to, so
// nothing is left under from. A flow keeps its id, unless one under to already has it ("0", pre-1.3);
// ids = {id under from: id under to}. Each flow keeps its max attempts: one that had from's site's (saved
// before 1.6.9) gets it as its own, and that one is dropped once no flow is left on the site.
/** @param {Records} data @param {PageKey} from @param {PageKey} to @returns {{ids: Record<FlowId, FlowId>, patch: RecordsPatch}} */
function moveUrl(data, from, to) {
    const {flows} = migrate(data)
    const page = {...flows[to]}
    /** @type {Record<FlowId, FlowId>} */
    const ids = {}
    for (const [id, flow] of Object.entries(flows[from] || {})) {
        ids[id] = page[id] ? crypto.randomUUID() : id
        page[ids[id]] = flow
    }
    delete flows[from]
    if (Object.keys(page).length) flows[to] = page
    /** @type {RecordsPatch} */
    const patch = {flows: mapLinks(flows, link => link.url === from && ids[link.id] ? {url: to, id: ids[link.id]} : link), autos: {}, disabled: {}}
    const limits = {...data.maxAttempts}
    const site = originOf(from)
    const siteLimit = site && site !== originOf(to) ? limits[site] : undefined
    for (const [id, newId] of Object.entries(ids)) {
        const limit = limits[attemptsKey(from, id)] || siteLimit
        delete limits[attemptsKey(from, id)]
        if (limit) limits[attemptsKey(to, newId)] = limit
    }
    if (site && siteLimit && !Object.keys(flows).some(url => originOf(url) === site)) delete limits[site]
    if (canonical(limits) !== canonical(data.maxAttempts || {})) patch.maxAttempts = limits
    return {ids, patch}
}

// The picker and the recorder change one flow's steps on their own: change gets the
// saved steps (normalized) and returns the new list. target = {url, id, name, created,
// disabled}, used to recreate the flow if it was deleted meanwhile.
/** @param {Records} data @param {FlowTarget} target @param {(steps: Step[]) => Step[]} change @returns {RecordsPatch} */
function changeSteps(data, target, change) {
    const saved = migrate(data).flows[target.url]?.[target.id]
    /** @type {StoredFlow} */
    const flow = saved || {name: target.name, created: target.created, ...(target.disabled ? {disabled: true} : {})}
    return withFlow(data, target.url, target.id, {...flow, steps: change((flow.steps || []).map(normalize))})
}

// The picker's and the recorder's change to a flow's steps, as data rather than a function so
// the service worker can apply it in its own read-modify-write (functions can't be messaged).
// {clear}: no steps (a recording starts the flow over). {step, mergeFill}: the recorder appends
// step, or updates the last one when both fill the same field (keeping its delay). {step, at,
// was}: the picker puts step at index at, double-checked against the selector that row had
// (was) in case the list changed since; not found (or a new row, at -1), it is appended.
/** @param {Step[]} steps @param {StepEdit} edit @returns {Step[]} */
function editSteps(steps, {clear, step: maybeStep, mergeFill, at, was}) {
    if (clear) return []
    const step = /** @type {Step} */ (maybeStep) // every edit but clear has one (the worker checks)
    const last = steps[steps.length - 1]
    if (mergeFill && step.action === "fill" && last?.action === "fill" && last.selector === step.selector)
        return [...steps.slice(0, -1), {...step, delay: last.delay}]
    if (mergeFill) return [...steps, step]
    let i = at ?? -1
    if (i < 0 || steps[i]?.selector !== was) i = was ? steps.findIndex(s => s.selector === was) : -1
    return i >= 0 ? steps.map((s, j) => j === i ? step : s) : [...steps, step]
}

// The Settings page's defaults, for whatever the user didn't set (chrome.storage.local "settings").
// Here because every runtime that needs them loads this file: the side panel UI, the content scripts,
// and the Play on a tab without content scripts, where the side panel injects it before script.js.
// A function, not a const: see the top of this file.
/** @returns {Settings} */
function defaultSettings() {
    return {defaultDelay: 100, maxAttempts: 3, stepTimeout: 10} // ms, runs, seconds
}

// A flow's key in maxAttempts and in its auto-run's counts (attemptsTracker): its id, which no other flow has and an
// address change keeps. "0" (pre-1.3) is each old page's, so it takes the page too.
/** @param {PageKey} url @param {FlowId} id */
function attemptsKey(url, id) {
    return id === "0" ? url + "\n0" : id
}

// A flow's max attempts on a page (its own address when there is none): its own, else the one saved before
// 1.6.9 for the page's site, else for the flow's (a wildcard one). Undefined: the Settings default.
/** @param {Records["maxAttempts"]} limits @param {{url: PageKey, id: FlowId}} flow @param {string | null} [page] */
function flowAttempts(limits, {url, id}, page) {
    return [attemptsKey(url, id), originOf(page || url) ?? "", originOf(url) ?? ""].map(key => limits?.[key]).find(n => n)
}

// How many times in a row each flow's auto-run made the page load again (or the site move without a load),
// by attemptsKey. One tracker per document; autorun.js feeds it and keeps what navigated() returns in the
// tab for the next document. A load with any other cause (F5, the address bar, a click of the user) starts
// from 0. No code can tell for sure that a click made a page navigate: one the user didn't start, at most
// NEAR ms after the flow acted, is taken as its doing.
// mark: what the document before this one left, or null. started: when this one's navigation began.
// reloaded: it is a reload, not a move from another page. now: the time, like every other one here in ms.
/** @param {AttemptsMark | null} mark @param {{started: number, reloaded: boolean, now: number}} load @returns {AttemptsTracker} */
function attemptsTracker(mark, {started, reloaded, now}) {
    const NEAR = 10 * 1000
    // The marked navigation is this one when both began together. Later, it ended some other way (a download)
    // and a reload is the user's; a move from another page may be the way back from another site (a sign-in).
    const age = started - Number(mark?.at)
    const caused = Math.abs(age) < 2000 || !reloaded && age > 0 && age < NEAR
    /** @type {Record<string, number>} */
    let counts = caused ? {...mark?.counts} : {}
    /** @type {Map<string, {at: number, counted: boolean}>} */
    let acts = new Map()
    let lastCaused = now
    return {
        count: key => Number(counts[key]) || 0,
        // The flow is about to act. first: for the first time in this run, which counts once at most.
        // Without a first time here, it began in the document before this one and counted there.
        acted(key, first, at) { acts.set(key, {at, counted: !first && (acts.get(key)?.counted ?? true)}) },
        reset(key) { delete counts[key] },
        // The page is about to go somewhere. Returns the mark for the next document, or null when the series ends here.
        navigated(byUser, at) {
            if (byUser) acts = new Map()
            const recent = [...acts.entries()].filter(([, act]) => at - act.at <= NEAR)
            if (recent.length) lastCaused = at
            // Soon after such a load, the page moving on by itself (a "please wait" page, a site rewriting its
            // own URL as it starts) is still the same series, though no new attempt.
            if (byUser || at - lastCaused > NEAR) {
                counts = {}
                return null
            }
            for (const [key, act] of recent) if (!act.counted) {
                act.counted = true
                counts[key] = (Number(counts[key]) || 0) + 1
            }
            return {at, counts: {...counts}}
        },
    }
}

// The site a page key belongs to, or null for a wildcard key that isn't a URL.
/** @param {string} url @returns {string | null} */
function originOf(url) {
    try { return new URL(url).origin } catch { return null }
}

// The host permission a page key's auto-run needs, as a match pattern ("https://example.com/*"),
// or null when the key can't be one. Access is per site, so the path is dropped. A wildcard key keeps
// what a match pattern can say: "*" as the scheme (http and https), "*.example.com" (the domain and
// its subdomains) or "*" alone (every site) as the host. Any other "*" in the host is covered by the
// subdomains of its fixed domain ("https://pr-*.example.com" by "*.example.com"; urlMatches still
// decides which pages run); without one ("https://ex*.com/...") such a flow can't get auto-run.
/** @param {PageKey} key @returns {string | null} */
function sitePattern(key) {
    const m = /^(\*|https?):\/\/([^/]+)/.exec(key)
    if (!m) return null
    if (m[2] === "*" || /^(\*\.)?[^*]+$/.test(m[2])) return `${m[1]}://${m[2]}/*`
    const domain = fixedDomain(m[2])
    return domain && `${m[1]}://*.${domain}/*`
}

// The domain after the last "*" of a wildcard host ("pr-*.example.com" -> "example.com"), or null
// with fewer than two whole labels there (a whole TLD) or when it ends like an IP address.
/** @param {string} host @returns {string | null} */
function fixedDomain(host) {
    const domain = /\*[^.*]*\.([^*]+)$/.exec(host)?.[1]
    return domain && /^[^.:]+(\.[^.:]+)+(:\d+)?$/.test(domain) && !/\.\d+(:\d+)?$/.test(domain) ? domain : null
}

// The sites auto-run needs access to: one pattern per site with at least one enabled flow.
/** @param {Records} data @returns {string[]} */
function autorunSites(data) {
    return flowSites(data, null)
}

// The sites whose access the saved flows can use, Auto-run on or off (a flow is also played from
// outside the side panel, which needs it). page: only those of the flows that run on that page (none for
// null), plus every site with Auto-run on, which is what the side panel's notice asks for.
/** @param {Records} data @param {string | null} [page] @returns {string[]} */
function flowSites(data, page) {
    const flows = listFlows(data).filter(flow => page === undefined || !flow.disabled || page && urlMatches(page, flow.url))
    return [...new Set(flows.map(flow => sitePattern(flow.url)))].filter(/** @returns {p is string} */ p => !!p).sort()
}

// Folds extra into base without ever dropping or changing a record: lists are unioned
// (base order first, then new items; identical items once), objects are merged key by key,
// and where both hold a plain value base wins. Both sides are first moved to the multi-flow
// shape (migrate), so an old one-flow-per-page record folds into that page's first flow
// instead of beside it. Used by the native host (profiles folding into the shared file);
// Import uses importRecords instead, which never changes a flow that is already saved.
/** @param {Records} base @param {Records} extra @returns {MigratedRecords} */
function mergeRecords(base, extra) {
    const saved = migrate(base)
    const incoming = migrate(extra)
    return union(saved, {...incoming, flows: withoutMoved(incoming.flows, saved.flows)})
}

// The incoming flows without those saved under another address: ids are unique (but for "0", pre-1.3),
// so that is the same flow after its address changed, and adding it would bring the other address back.
/** @param {Record<PageKey, StoredPage>} incoming @param {Record<PageKey, StoredPage>} saved */
function withoutMoved(incoming, saved) {
    const ids = new Set(Object.values(saved).flatMap(page => Object.keys(page)))
    /** @type {Record<PageKey, StoredPage>} */
    const out = {}
    for (const [url, page] of Object.entries(incoming)) {
        const kept = Object.entries(page).filter(([id]) => id === "0" || saved[url]?.[id] || !ids.has(id))
        if (kept.length) out[url] = Object.fromEntries(kept)
    }
    return out
}

// Import: adds the flows the saved records lack, whole. A flow already saved (same page key
// and id) is kept exactly as it is, even when the file holds another version of it (or has it under
// the address it had before, see withoutMoved), so an import never appends or changes steps, nor its max attempts.
// Returns the keys to write; old one-flow-per-page records on either side are migrated first.
/** @param {Records} base @param {Records} extra @returns {MigratedRecords} */
function importRecords(base, extra) {
    const saved = migrate(base)
    const incoming = migrate(extra)
    const flows = {...saved.flows}
    for (const [url, page] of Object.entries(withoutMoved(incoming.flows, saved.flows))) flows[url] = {...page, ...flows[url]}
    const limits = {...incoming.maxAttempts}
    for (const [url, page] of Object.entries(saved.flows)) for (const id of Object.keys(page)) delete limits[attemptsKey(url, id)]
    return {flows, autos: {}, disabled: {}, maxAttempts: {...limits, ...saved.maxAttempts}}
}

// Whether data has the stored records shape, old or new, so an imported file can't write
// anything else: a plain object whose flows (after migrate) hold flow objects with a list
// of steps, and whose maxAttempts holds positive whole numbers.
/** @param {unknown} data @returns {data is Records} */
function isRecords(data) {
    if (!isObject(data)) return false
    if (["flows", "autos", "disabled", "maxAttempts"].some(key => key in data && !isObject(data[key]))) return false
    if (!Object.values(data.autos || {}).every(Array.isArray)) return false
    if (!Object.values(data.maxAttempts || {}).every(n => Number.isInteger(n) && n > 0)) return false
    return Object.values(migrate(data).flows).every(page => isObject(page) && Object.values(page).every(flow =>
        isObject(flow) && (flow.name === undefined || typeof flow.name === "string")
        && (flow.next === undefined || isObject(flow.next) && typeof flow.next.url === "string" && typeof flow.next.id === "string")
        && (flow.steps === undefined || Array.isArray(flow.steps) && flow.steps.every(isStep))))
}

// A saved step: a bare selector (old records) or a step object with a known action.
/** @param {unknown} step @returns {step is StoredStep} */
function isStep(step) {
    if (typeof step === "string") return true
    return isObject(step) && typeof step.selector === "string" && [undefined, "click", "fill", "redirect"].includes(step.action)
        && [undefined, "blank"].includes(step.target)
}

/** @param {any} base @param {any} extra @returns {any} */
function union(base, extra) {
    if (base === undefined) return extra
    if (Array.isArray(base) && Array.isArray(extra)) {
        const seen = new Set(base.map(canonical))
        return [...base, ...extra.filter(item => !seen.has(canonical(item)) && seen.add(canonical(item)))]
    }
    if (isObject(base) && isObject(extra)) {
        const out = {...base}
        for (const key of Object.keys(extra)) out[key] = union(base[key], extra[key])
        return out
    }
    return base
}

/** @param {unknown} v @returns {v is Record<string, any>} */
function isObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v)
}

// JSON with sorted keys, so {a, b} and {b, a} count as the same step.
/** @param {unknown} v */
function canonical(v) {
    return JSON.stringify(v, (_, x) => isObject(x) ? Object.fromEntries(Object.entries(x).sort()) : x)
}

// Encrypted fill values (vault.js) as plain data, here because the native host needs them too.
// A sealed value is "enc:v2:<keyId>:<iv>:<data>"; keyId names the key it was sealed with, and the
// records' keys = {keyId: {salt, iterations, check}} hold a verifier for every key a value uses.
// Before 1.5.62 the records held one vault = {v: 1, salt, iterations, check} and values were
// "enc:v1:<iv>:<data>", all sealed with that vault's key.

// A key's id: the first 8 characters of its salt (random, public, base64url so it never holds ":").
/** @param {string} salt */
function keyIdOf(salt) {
    return salt.replace(/\+/g, "-").replace(/\//g, "_").slice(0, 8)
}

// The id of the key a sealed value names, or null (plain, or an enc:v1 value with no vault to name it).
/** @param {unknown} value */
function sealedKeyId(value) {
    const m = typeof value === "string" ? /^enc:v2:([^:]+):/.exec(value) : null
    return m ? m[1] : null
}

// Each fill value in the flows and autos (pre-1.3) of data, through change; the other keys of
// data are left out, so the result can be written as it is. change may return the same value.
/** @param {RecordsPatch} data @param {(value: string) => string} change @returns {RecordsPatch} */
function mapFills(data, change) {
    /** @param {StoredStep[] | undefined} steps */
    const mapSteps = steps => steps && steps.map(step =>
        typeof step === "object" && step.action === "fill" && typeof step.value === "string" && step.value
            ? {...step, value: change(step.value)} : step)
    /** @type {RecordsPatch} */
    const out = {}
    if (data.flows) {
        out.flows = {}
        for (const [url, page] of Object.entries(data.flows)) {
            /** @type {StoredPage} */
            const flows = {}
            for (const [id, flow] of Object.entries(page || {})) flows[id] = flow?.steps ? {...flow, steps: mapSteps(flow.steps)} : flow
            out.flows[url] = flows
        }
    }
    if (data.autos) {
        out.autos = {}
        for (const [url, steps] of Object.entries(data.autos)) out.autos[url] = /** @type {StoredStep[]} */ (mapSteps(steps))
    }
    return out
}

// The ids of the keys data's values are sealed with.
/** @param {RecordsPatch} data */
function referencedKeyIds(data) {
    /** @type {Set<string>} */
    const ids = new Set()
    mapFills(data, value => {
        const id = sealedKeyId(value)
        if (id) ids.add(id)
        return value
    })
    return ids
}

// The records in the keys shape. A legacy vault becomes the verifier of its key, and every enc:v1
// value is relabeled enc:v2 with that key's id: the same ciphertext, so nothing is decrypted and no
// key is needed. vault itself stays in the result, so a writer knows to clear it (vault: null).
// Without a vault (or after the move) the records come back as they are.
/** @template {Records} T @param {T} data @returns {T} */
function upgradeKeys(data) {
    const vault = data.vault
    if (!isObject(vault) || typeof vault.salt !== "string") return data
    const id = keyIdOf(vault.salt)
    const relabel = (/** @type {string} */ value) => value.startsWith("enc:v1:") ? "enc:v2:" + id + ":" + value.slice(7) : value
    const relabeled = mapFills(data, relabel)
    const verifier = {salt: vault.salt, iterations: vault.iterations, check: relabel(vault.check)}
    return {...data, ...relabeled, keys: {...data.keys, [id]: data.keys?.[id] || verifier}}
}

// The verifiers records needs: one for each key its values use, taken from the first of sources
// that has it. A verifier no value uses is dropped; one a value still uses never is, as long as a
// source has it. Two sources disagreeing about a key (same id, another salt or round count) throw,
// so a write can never swap the verifier of a key in use for another one.
/** @param {RecordsPatch} records @param {(Record<string, Verifier> | null | undefined)[]} sources @returns {Record<string, Verifier>} */
function resolveKeys(records, sources) {
    /** @type {Record<string, Verifier>} */
    const keys = {}
    for (const id of referencedKeyIds(records)) {
        const found = sources.map(s => s?.[id]).filter(/** @returns {v is Verifier} */ v => isObject(v))
        if (!found.length) continue // its key is lost: the flow stays locked (and can be deleted)
        if (found.some(v => v.salt !== found[0].salt || v.iterations !== found[0].iterations))
            // The native host loads this file without i18n.js: English there.
            throw new Error(globalThis.autoFlowI18n?.t("shared.keysConflict") ?? "Two different keys have the same id; nothing was saved")
        keys[id] = {salt: found[0].salt, iterations: found[0].iterations, check: found[0].check}
    }
    return keys
}

// Set on globalThis: the bundled side panel UI and the native host import this file as a
// module, where declarations aren't global.
Object.assign(globalThis, {
    normalize, migrate, listFlows, autorunSteps, linkFlow, addLinkedFlow, redirectUrl, runFlows, runSteps, deleteFlow, deleteUrl, reorderFlows, applyEditor, moveUrl, changeSteps, editSteps, originOf,
    mergeRecords, importRecords, isRecords, isStep, defaultSettings, sitePattern, fixedDomain, autorunSites, flowSites, attemptsKey, flowAttempts, attemptsTracker,
    keyIdOf, sealedKeyId, mapFills, referencedKeyIds, upgradeKeys, resolveKeys,
})
