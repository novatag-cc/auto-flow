// @ts-check
// The extension's service worker: storage for the content scripts, the Play state per tab,
// "Open flow to fix", the context menu and the decrypted steps a page's auto-run gets.
// Loads i18n.js and its dictionaries (messages.js), store.js, records-data.js and vault.js as classic scripts.
importScripts("i18n.js", "messages.js", "store.js", "records-data.js", "match.js", "vault.js")

// The language Settings chose ("settings.language"), for the badge's tooltip, the context menu and the
// errors sent to content scripts. Set on install, and on the first run after an update from a version
// without it or with one Auto Flow no longer has, to the browser's language when Auto Flow has it, else
// English (autoFlowI18n.resolve).
/** @param {unknown} language */
function applyLanguage(language) {
    autoFlowI18n.use(autoFlowI18n.resolve(language, chrome.i18n.getUILanguage()))
}
const languageRead = chrome.storage.local.get("settings")
    .then(r => applyLanguage(/** @type {LocalStorage} */ (r).settings?.language), () => {})
async function setDefaultLanguage() {
    const {settings = {}} = /** @type {LocalStorage} */ (await chrome.storage.local.get("settings"))
    const language = autoFlowI18n.resolve(settings.language, chrome.i18n.getUILanguage())
    if (language === settings.language) return
    await chrome.storage.local.set({settings: {...settings, language}})
    applyLanguage(language)
}
chrome.storage.onChanged.addListener((changes, area) => {
    const language = /** @type {Partial<Settings> | undefined} */ (changes.settings?.newValue)?.language
    if (area !== "local" || !changes.settings || language === autoFlowI18n.lang) return
    applyLanguage(language)
    makeMenu()
    refreshBadge()
})

// chrome.storage.local holds the vault key (vault.js): only the extension's pages and this worker
// may read it, not content scripts. Set on every start; content scripts get what they need from
// here (the "autorun" message) or from the side panel's Play.
chrome.storage.local.setAccessLevel?.({accessLevel: "TRUSTED_CONTEXTS"})
    .catch((/** @type {Error} */ err) => console.warn("Could not restrict local storage", err))

// Content scripts can't reach the native host, so they read and write through here.
// Writes run one at a time, each reading what the previous one wrote, so the picker, the
// recorder and other tabs can't drop each other's change.
/** @type {Promise<unknown>} */
let queue = Promise.resolve()
/** @param {() => Promise<unknown>} job */
function serial(job) {
    const run = queue.then(job)
    queue = run.catch(() => {})
    return run
}

// Only this extension's own pages and content scripts, with the payload each op needs.
// Returns what is wrong, or null. isObject and isStep come from records-data.js.
/** @param {any} message @param {chrome.runtime.MessageSender} sender @returns {string | null} */
function storeProblem(message, sender) {
    if (sender.id !== chrome.runtime.id) return "unknown sender"
    const {op, keys, obj, target, edit} = message
    if (op === "get") return keys == null || typeof keys === "string" || Array.isArray(keys) && keys.every(k => typeof k === "string") ? null : "bad keys"
    if (op === "set") return isObject(obj) ? null : "set needs an object"
    if (op === "edit-steps") return isObject(target) && typeof target.url === "string" && typeof target.id === "string"
        && isObject(edit) && (edit.clear === true || isStep(edit.step)) ? null : "bad step edit"
    return "unknown op"
}

// The picker's and the recorder's change to one flow (editSteps in records-data.js), read
// and written as one queued job. Answers the flow's step count after it.
/** @param {FlowTarget} target @param {StepEdit} edit */
async function editStoredSteps(target, edit) {
    let count = 0
    const data = await store.get()
    // A recording that starts the flow over may go elsewhere: the old link goes with the old steps.
    await store.set(changeSteps(edit.clear ? {...data, ...linkFlow(data, target, null)} : data, target, steps => {
        const next = editSteps(steps, edit)
        count = next.length
        return next
    }))
    return {count}
}

// An open side panel reads the records again: the local app's file has no change event.
function recordsChanged() {
    chrome.runtime.sendMessage({type: "records-changed"}).catch(() => {}) // nothing open
    refreshBadge()
}

// The toolbar icon says when this profile has locked flows or needs a key (lockBadge in vault.js), so
// it shows before the panel is opened. Read again on a start, after a save made here, when keys or
// flows change in storage, and when a page reports what it read (the shared file changed while it was
// open). Another profile's save to the shared file has no event while no page is open: switching tabs
// or windows reads again, at most once a minute (the "alarms" permission would be a new one).
/** @param {Pick<LockState, "lockedFlows" | "needsKey">} lock */
function showBadge(lock) {
    const {text, title} = lockBadge(lock)
    chrome.action.setBadgeText({text}).catch(() => {})
    chrome.action.setTitle({title}).catch(() => {})
}
async function readLocks() {
    const [data, {current, keys}] = await Promise.all([store.get(), readKeyring(), languageRead])
    await chrome.storage.session.set({badgeReadAt: Date.now()})
    showBadge(lockState(data, keys, !!current))
}
// One read at a time, and a burst of triggers (several storage changes) makes one more read, not many.
let badgeQueued = false
let badging = Promise.resolve()
function refreshBadge() {
    if (badgeQueued) return
    badgeQueued = true
    badging = badging.then(() => {
        badgeQueued = false
        return readLocks()
    }).catch(err => console.warn("Auto Flow: could not update the icon's badge", err))
}
const BADGE_EVERY = 60 * 1000
async function refreshBadgeNow() {
    const {badgeReadAt = 0} = /** @type {SessionStorage} */ (await chrome.storage.session.get("badgeReadAt"))
    if (Date.now() - badgeReadAt > BADGE_EVERY) refreshBadge()
}
chrome.action.setBadgeBackgroundColor({color: "#E8590C"}).catch(() => {})
chrome.action.setBadgeTextColor({color: "#FFFFFF"}).catch(() => {})
chrome.runtime.onStartup.addListener(refreshBadge)
chrome.runtime.onInstalled.addListener(refreshBadge)
chrome.tabs.onActivated.addListener(() => { refreshBadgeNow().catch(() => {}) })
chrome.windows.onFocusChanged.addListener(id => { if (id !== chrome.windows.WINDOW_ID_NONE) refreshBadgeNow().catch(() => {}) })
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && ("vaultKey" in changes || "oldKeys" in changes) || area === "sync" && ("keys" in changes || "flows" in changes)) refreshBadge()
})
chrome.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== chrome.runtime.id || sender.tab) return
    if (message?.type === "lock-state" && isObject(message.lock)) {
        showBadge(message.lock)
        chrome.storage.session.set({badgeReadAt: Date.now()}).catch(() => {})
    }
    if (message?.type === "autorun-changed") refreshBadge() // a page saved (maybe deleted locked flows)
})

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== "store") return
    const problem = storeProblem(message, sender)
    if (problem) return sendResponse({error: "Storage request refused: " + problem}) // a bug, never a user's doing
    if (message.op === "edit-steps" && message.edit.step?.action === "click" && sender.tab?.id != null) clicked.set(sender.tab.id, Date.now())
    const done = message.op === "get" ? store.get(message.keys)
        : serial(message.op === "set" ? () => store.set(message.obj) : () => editStoredSteps(message.target, message.edit))
    if (message.op !== "get") done.then(recordsChanged, () => {})
    done.then(data => sendResponse({data}), err => sendResponse({error: String(err?.message || err)}))
    return true // the answer is sent asynchronously
})

// autorun.js on page load or URL change: the steps of the enabled flows saved for the page the
// message came from, decrypted, with each flow's name, max
// attempts and link, and the Settings page's values. Nothing while "Pause all auto-runs" is on.
/** @param {string} url */
async function autorunFor(url) {
    const {pausedAll, settings} = await chrome.storage.local.get(["pausedAll", "settings"])
    if (pausedAll) return {steps: []}
    const data = await store.get()
    const steps = await openRunSteps(data, url)
    return {steps, flows: runFlows(data, listFlows(data).filter(flow => urlMatches(url, flow.url)), url), settings}
}
// The page a content script's message is about. sender.url may stay at the URL that was loaded when the site
// changes it without a load, so the scripts send their own; only the same site's is taken, whatever runs in that page.
/** @param {any} message @param {chrome.runtime.MessageSender} sender */
function pageOf({url}, {url: loaded = ""}) {
    return URL.canParse(url) && URL.canParse(loaded) && new URL(url).origin === new URL(loaded).origin ? url : loaded
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== "autorun") return
    if (sender.id !== chrome.runtime.id || !sender.url || !/^https?:/.test(sender.url)) return sendResponse({steps: []})
    const url = pageOf(message, sender)
    const tabId = sender.tab?.id
    // A recording or a run about to go on in the page (bringBack, goOn) keeps auto-run off it. The page still learns
    // which flows are its own, without their steps, so none starts later as if the page were new.
    // arriving: the page is the one a linked flow was waiting for.
    const heldHere = async () => {
        const entry = tabId == null ? null : await playingIn(tabId)
        if (entry?.recording) return {held: true}
        const at = entry?.run && place(entry.run, await store.get())
        if (!at || at.over || at.free && !urlMatches(url, /** @type {PageKey} */ (at.page))) return null
        return {held: true, arriving: !!at.next && urlMatches(url, at.next.url)}
    }
    const answer = async () => {
        const held = tabId == null ? null : await inTab(tabId, heldHere)
        const reply = await autorunFor(url)
        if (held) return {...held, steps: reply.steps.map(({source}) => ({source}))}
        return tabId == null || !reply.steps.length ? reply : {...reply, counts: await seriesIn(tabId)}
    }
    answer().then(sendResponse, err => {
        console.warn("Auto Flow: auto-run failed", err)
        sendResponse({steps: []})
    })
    return true
})

// Auto-run's content scripts are registered only for the sites that need them (there is no static
// content script, though the extension has access to every site): one registration, "autorun", whose
// matches are the sites with an enabled flow. A site the user took away in Chrome's site access
// settings is left out until it is allowed again.
const AUTORUN_ID = "autorun"
const AUTORUN_JS = ["src/match.js", "src/records-data.js", "src/store.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/script.js", "src/autorun.js"]

// Reads from the store writes go to, or throws: sites missing from a fallback read (the local app
// not answering) would lose their registration.
/** @param {boolean} fresh register again whatever is listed @returns {Promise<void>} */
async function syncAutorunNow(fresh) {
    const data = await /** @type {() => Promise<Records>} */ (store.readForVault)()
    /** @type {string[]} */
    const matches = []
    for (const p of autorunSites(data)) if (await chrome.permissions.contains({origins: [p]})) matches.push(p)
    const [current] = await chrome.scripting.getRegisteredContentScripts({ids: [AUTORUN_ID]})
    if (fresh || String(current?.matches) !== String(matches)) {
        if (current) await chrome.scripting.unregisterContentScripts({ids: [AUTORUN_ID]})
        if (matches.length) await chrome.scripting.registerContentScripts([{id: AUTORUN_ID, js: AUTORUN_JS, matches, persistAcrossSessions: true}])
    }
    await chrome.storage.local.set({autorunSites: flowSites(data)})
}
// One sync at a time (they read and write the same registration), and errors only logged.
let syncing = Promise.resolve()
function syncAutorun(fresh = false) {
    syncing = syncing.then(() => syncAutorunNow(fresh)).catch(err => console.warn("Auto Flow: could not update auto-run", err))
    return syncing
}
// A flow's Auto-run switch asked for its site (PENDING_AUTORUN_KEY in the UI's lib/keys.ts) and the
// side panel closed while Chrome asked: once the access is granted, the flow's Auto-run is turned on here.
// A request older than a few minutes, or for a flow that isn't saved, is dropped.
/** @param {chrome.permissions.Permissions} added */
async function finishPendingAutorun(added) {
    const {pendingAutorun: pending} = /** @type {SessionStorage} */ (await chrome.storage.session.get("pendingAutorun"))
    if (!pending || Date.now() - pending.at > 5 * 60 * 1000 || !(added.origins || []).includes(pending.pattern)) return
    await chrome.storage.session.remove("pendingAutorun")
    await serial(async () => {
        const data = await store.get()
        const flow = migrate(data).flows[pending.url]?.[pending.id]
        if (!flow?.disabled) return
        const {disabled, ...on} = flow
        await store.set(withFlow(data, pending.url, pending.id, on))
        recordsChanged()
    })
}
chrome.runtime.onStartup.addListener(() => syncAutorun())
chrome.permissions.onAdded.addListener(added => finishPendingAutorun(added).catch(err => console.warn("Auto Flow: could not turn auto-run on", err)))
chrome.permissions.onAdded.addListener(() => syncAutorun())
chrome.permissions.onRemoved.addListener(() => syncAutorun())
// A save in an extension page (Auto-run switched, a flow or URL added, moved or deleted, an import), or flows that
// arrived through Chrome sync.
chrome.storage.onChanged.addListener((changes, area) => { if (area === "sync" && "flows" in changes) syncAutorun() })
chrome.runtime.onMessage.addListener((message, sender) => {
    if (message?.type === "autorun-changed" && sender.id === chrome.runtime.id && !sender.tab) syncAutorun()
})

// This profile's encryption key (vault.js ensureOwnKey): made on install whatever the records hold
// (sharing is always off then); on an update or a start only when it has none and its records use no
// key yet (otherwise it waits for one to be entered). Read from the store writes go to: with sharing
// wanted and the local app not answering, nothing is decided now; the next start tries again.
/** @param {boolean} install */
function makeKey(install) {
    return ensureOwnKey(() => /** @type {() => Promise<Records>} */ (store.readForVault)(), install)
        .catch((/** @type {Error} */ err) => console.warn("Auto Flow: could not make the encryption key", err))
}
chrome.runtime.onStartup.addListener(() => makeKey(false))

// The toolbar icon's context menu. removeAll first: a reload runs onInstalled again and a duplicate id
// would throw; a new language makes it again.
function makeMenu() {
    chrome.contextMenus.removeAll(() => chrome.contextMenus.create({
        id: "open-records", title: autoFlowI18n.t("shared.manageRecords"), contexts: ["action"],
    }))
}

chrome.runtime.onInstalled.addListener(details => {
    if (details.reason === "install" || details.reason === "update") makeKey(details.reason === "install")
    // Before the menu, so it starts in that language.
    const language = setDefaultLanguage().catch(err => console.warn("Auto Flow: could not set the language", err))
    // Registrations don't survive an update, and the notice for sites without access shows again
    // even where "Not now" hid it.
    if (details.reason === "update") chrome.storage.local.remove("autorunDismissed")
    syncAutorun(details.reason === "update")
    language.then(() => languageRead).then(makeMenu)
})
// Opens the records page in a tab, or focuses it when it is already open.
chrome.contextMenus.onClicked.addListener(info => {
    if (info.menuItemId === "open-records") chrome.runtime.openOptionsPage()
})

// What the toolbar icon opens: the side panel, or the popup when Settings says so ("openIn"). While a
// popup is set Chrome opens it itself and onClicked doesn't fire. Set again on every start, since
// Chrome forgets it; openIn stays undefined until it was read.
/** @type {"panel" | "popup" | undefined} */
let openIn
/** @param {unknown} stored */
function applyOpenIn(stored) {
    openIn = stored === "popup" ? "popup" : "panel"
    chrome.action.setPopup({popup: openIn === "popup" ? "ui/options.html?popup" : ""})
        .catch((/** @type {Error} */ err) => console.warn("Could not set the popup", err))
}
const openInRead = chrome.storage.local.get("openIn").then(r => { if (!openIn) applyOpenIn(r.openIn) })
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.openIn) applyOpenIn(changes.openIn.newValue)
})

// The side panel, one per tab: it opens only in the tab whose icon was clicked, and works on that tab
// (its id is in the panel's URL). The click also gives access to the tab's page (activeTab) until
// it goes to another site; another click gives it again. Both calls start in the same tick as the
// click (or the page's message): sidePanel.open needs the user gesture, which an await would lose.
/** @param {number} tabId @returns {Promise<boolean>} whether it opened */
function openPanel(tabId) {
    chrome.sidePanel.setOptions({tabId, path: `ui/options.html?panel&tab=${tabId}`, enabled: true})
        .catch((/** @type {Error} */ err) => console.warn("Could not set the side panel", err))
    return chrome.sidePanel.open({tabId}).then(() => true, (/** @type {Error} */ err) => {
        console.warn("Could not open the side panel", err)
        return false
    })
}
/** @param {number} windowId @returns {Promise<boolean>} whether it opened */
function openPopup(windowId) {
    return chrome.action.openPopup({windowId}).then(() => true, (/** @type {Error} */ err) => {
        console.warn("Could not open the popup", err)
        return false
    })
}
// Tells the tab's panel to look at the tab again. Resolves to whether there is one open.
const refreshPanel = (/** @type {number} */ tabId) =>
    chrome.runtime.sendMessage({type: "panel-refresh", tabId}).then(answer => answer === true, () => false)
chrome.action.onClicked.addListener(tab => {
    if (tab.id == null) return
    const {id} = tab
    if (openIn === "popup") return openPopup(tab.windowId)
    openPanel(id).then(() => refreshPanel(id))
})
// A run (Play or auto-run), a recording or a pick in a tab: {which: "all" | "<url>\n<flowId>" | "record" | "pick"} under
// "playing:<tabId>" in session storage, which the panel reads (and follows) to show that tab locked.
// The runner reports its start and end (content scripts can't touch session storage).
// A recording and a run outlive their document: the entry also has what makes them go on in the next one
// (recording, run), until they end. Never a step's value: the steps are read and decrypted again there.
const playingKey = (/** @type {number} */ tabId) => /** @type {`playing:${number}`} */ (`playing:${tabId}`)
/** @param {number} tabId @returns {Promise<PlayingEntry | undefined>} */
async function playingIn(tabId) {
    const key = playingKey(tabId)
    return /** @type {SessionStorage} */ (await chrome.storage.session.get(key))[key]
}
// What changes a tab's entry or goes on with its run, one at a time.
/** @type {Map<number, Promise<unknown>>} */
const turns = new Map()
/** @template T @param {number} tabId @param {() => Promise<T>} job @returns {Promise<T>} */
function inTab(tabId, job) {
    const work = (turns.get(tabId) ?? Promise.resolve()).then(job)
    const quiet = work.then(() => {}, () => {}).then(() => { if (turns.get(tabId) === quiet) turns.delete(tabId) })
    turns.set(tabId, quiet)
    return work
}
const sameFlow = (/** @type {FlowRef} */ a, /** @type {FlowRef} */ b) => a.url === b.url && a.id === b.id
const refOf = (/** @type {FlowRef} */ {url, id}) => ({url, id})

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const tab = sender.tab, tabId = tab?.id
    if (!tab || tabId == null) return
    if (message?.type === "play-started") inTab(tabId, async () => {
        const {which, recording, flows} = message
        const tool = which === "record" || which === "pick"
        // A Play has its run from the panel or the debug port, and one going on after a load has it already.
        if (!tool && !flows && (await playingIn(tabId))?.run) return
        const kept = which === "record" && typeof recording?.flow?.url === "string" && typeof recording.flow.id === "string"
        const run = !tool && Array.isArray(flows) ? await autoRun(tabId, flows, pageOf(message, sender)) : null
        await chrome.storage.session.set({[playingKey(tabId)]: {which,
            ...(kept ? {recording: {flow: recording.flow, language: recording.language}} : {}), ...(run ? {run} : {})}})
    })
    if (message?.type === "play-ended") inTab(tabId, () => chrome.storage.session.remove(playingKey(tabId))).then(() => openInRead).then(() => {
        // The click that picked the element closed the popup.
        if (message.which === "pick" && openIn === "popup") openPopup(tab.windowId)
    })
    // Not in the tab's queue, where the run going on holds its place until the page loads.
    if (message?.type === "play-stop") chrome.storage.session.remove(playingKey(tabId))
    // A step failed: the page stays paused with the error, and a load from here on doesn't go on with the run.
    if (message?.type === "play-failed") inTab(tabId, async () => {
        const entry = await playingIn(tabId)
        if (entry?.run) await chrome.storage.session.set({[playingKey(tabId)]: {which: entry.which}})
    })
    // The site went to the linked flow's address without a load.
    if (message?.type === "play-arrived") lookAt(tabId, "loading")
    const answer = message?.type === "play-step" ? inTab(tabId, () => stepStarts(tabId, message.source))
        : message?.type === "play-redirect" ? inTab(tabId, () => redirect(tab, message.source, pageOf(message, sender)))
        : message?.type === "tab-loading" ? chrome.tabs.get(tabId).then(({status}) => status === "loading")
        : null
    if (!answer) return
    answer.then(sendResponse, err => {
        console.warn("Auto Flow: the run's step failed", err)
        sendResponse(null)
    })
    return true
})
chrome.tabs.onRemoved.addListener(tabId => {
    loads.delete(tabId)
    clicked.delete(tabId)
    chrome.storage.session.remove([playingKey(tabId), seriesKey(tabId)])
})
// A load status also comes with same-page (SPA) navigations, where the run goes on: only clear
// the entry when the page no longer says it is playing (or can't be asked). A recording and a run go on instead.
/** @type {Map<number, object>} the last load status seen of each tab that was recording */
const loads = new Map()
const pageIn = (/** @type {number} */ tabId) => chrome.scripting.executeScript({
    target: {tabId}, injectImmediately: true,
    func: () => ({url: location.href, busy: !!(window.__autoFlowPlaying || window.__autoFlowRecording || window.__autoFlowPicking)}),
}).then(([r]) => r?.result, () => null)
const pause = (/** @type {number} */ ms) => new Promise(resolve => { setTimeout(resolve, ms) })
chrome.tabs.onUpdated.addListener((tabId, {status}) => { if (status) lookAt(tabId, status) })
/** @param {number} tabId @param {string} status */
async function lookAt(tabId, status) {
    const entry = await playingIn(tabId)
    if (!entry) return
    if (entry.run) return inTab(tabId, () => goOnIn(tabId, status)).catch(err => console.warn("Auto Flow: the run couldn't go on", err))
    const load = {}
    if (entry.recording) loads.set(tabId, load)
    const page = await pageIn(tabId)
    if (page?.busy) return
    const end = () => chrome.storage.session.remove(playingKey(tabId))
    if (!entry.recording) return end()
    const {language} = entry.recording
    try {
        if (!page) throw new Error("the page can't be scripted")
        const recording = urlMatches(page.url, entry.recording.flow.url) ? entry.recording : await followRecording(tabId, page.url)
        if (recording) return await bringBack(tabId, recording, end, () => loads.get(tabId) === load)
        if (recording === undefined) return // stopped meanwhile
    } catch {
        if (status !== "complete") return // still loading
        // Reloaded again meanwhile: the next document's own status takes it from there.
        await pause(300)
        if (loads.get(tabId) !== load) return
    }
    await end()
    tell(tabId, "onpage.recordingStopped", language)
}

// The recording went to another address: a new flow there, linked from the one so far, takes the next steps.
// Resolves to it, to null when the flow so far is gone, and to undefined when the recording was stopped.
/** @param {number} tabId @param {string} url @returns {Promise<Recording | null | undefined>} */
function followRecording(tabId, url) {
    return /** @type {Promise<Recording | null | undefined>} */ (serial(async () => {
        const entry = await playingIn(tabId)
        const now = entry?.recording
        if (!entry || !now) return undefined
        if (urlMatches(url, now.flow.url)) return now // an earlier status of this load did it
        const data = await store.get()
        const saved = listFlows(data).find(flow => sameFlow(flow, now.flow))
        if (!saved) return null
        // An address it only passed through (nothing was recorded there) gets no flow.
        const passed = !!now.from && !saved.steps.length
        const gone = passed ? deleteFlow(data, saved.url, saved.id) : {}
        const rest = {...data, ...gone}
        const from = passed ? /** @type {FlowTarget} */ (now.from) : now.flow
        const page = pageKey(url)
        const {flow, patch} = passed && urlMatches(url, from.url) ? {flow: from, patch: {}}
            : addLinkedFlow(rest, from, page, autoFlowI18n.t("shared.flowName", {n: Object.keys(migrate(rest).flows[page] || {}).length + 1}))
        const next = {flow, language: now.language, ...(flow === from ? {} : {from})}
        await store.set({...gone, ...patch})
        await chrome.storage.session.set({[playingKey(tabId)]: {...entry, recording: next}})
        recordsChanged()
        return next
    }))
}

// A tab the recorded click opened, or the one the last step of a linked flow did: the recording or the run goes on
// there. Chrome also names an opener for a tab the user opens, so the recording needs a click of just before.
const CLICK_OPENS = 5000
/** @type {Map<number, number>} when a click was last recorded in each tab */
const clicked = new Map()
chrome.tabs.onCreated.addListener(async ({id: to, openerTabId: from}) => {
    if (to == null || from == null || !await playingIn(from)) return
    const clickedNow = () => Date.now() - (clicked.get(from) ?? 0) < CLICK_OPENS
    if (!clickedNow()) await pause(300) // the click's own message may still be on its way
    const recorded = clickedNow()
    if (!await isWebTab(to)) return
    await inTab(from, async () => {
        const entry = await playingIn(from)
        if (!entry || !(entry.recording ? recorded : entry.run && place(entry.run, await store.get())?.next)) return
        await moveTo(to, from, entry)
        await stopIn(from)
    }).catch(err => console.warn("Auto Flow: could not follow the new tab", err))
})
// Whether the tab shows or is opening a web page; it may start blank and get its address from the page that opened it.
/** @param {number} tabId */
async function isWebTab(tabId) {
    for (let i = 0; i < 25; i++) {
        const tab = await chrome.tabs.get(tabId).catch(() => null)
        if (!tab) return false
        if (/^https?:/.test(tab.pendingUrl || tab.url || "")) return true
        await pause(200)
    }
    return false
}
/** @param {number} to @param {number} from @param {PlayingEntry} entry */
async function moveTo(to, from, entry) {
    const agent = agents.get(entry.run?.id ?? "")
    if (agent) agent.tabId = to
    await chrome.storage.session.set({[playingKey(to)]: entry})
    await chrome.storage.session.remove(playingKey(from))
    lookAt(to, (await chrome.tabs.get(to).catch(() => null))?.status ?? "complete") // it may have loaded by now
}
// What runs in the page ends, like its own Stop.
const stopIn = (/** @type {number} */ tabId) => chrome.scripting.executeScript({target: {tabId}, func: () => { globalThis.autoFlowStop?.() }}).catch(() => {})

// The flows an auto-run started with, for the page it runs on: only those that may run there by themselves.
/** @param {number} tabId @param {unknown[]} refs @param {string} url @returns {Promise<Run>} */
async function autoRun(tabId, refs, url) {
    const here = listFlows(await store.get()).filter(flow => !flow.disabled && urlMatches(url, flow.url))
    const flows = refs.map(ref => here.find(flow => isObject(ref) && sameFlow(flow, /** @type {FlowRef} */ (ref)))).filter(/** @returns {f is Flow} */ f => !!f)
    return {by: "auto", flows: flows.map(refOf), counts: await seriesIn(tabId)}
}

// How many times each flow started (by attemptsKey) in a run that went through a link or a redirect, kept for the
// run the next load may start, so going round in circles through other pages reaches the limit too.
const SERIES = 10 * 1000
const seriesKey = (/** @type {number} */ tabId) => /** @type {`series:${number}`} */ (`series:${tabId}`)
/** @param {number} tabId @returns {Promise<Record<string, number>>} */
async function seriesIn(tabId) {
    const key = seriesKey(tabId)
    const series = /** @type {SessionStorage} */ (await chrome.storage.session.get(key))[key]
    return series && Date.now() - series.at < SERIES ? series.counts : {}
}

// Where a run is: its flows and steps on this page, how many are done, the flow it waits for (next) when the one
// that just ended continues elsewhere, the page it goes on in (null: any) and whether it may be left there (free):
// between two flows, or before it did anything, a page that goes elsewhere by itself just ends the run. Null when
// one of its flows, or the step it is at, is gone.
/** @param {Run} run @param {Records} data */
function place(run, data) {
    const all = listFlows(data)
    const flows = run.flows.map(ref => all.find(flow => sameFlow(flow, ref))).filter(/** @returns {f is Flow} */ f => !!f)
    const steps = flows.flatMap(runSteps)
    const {last} = run
    const done = last ? steps.findIndex(({source}) => source && sameFlow(source, last) && source.index === last.index) + 1 : 0
    if (flows.length < run.flows.length || last && !done) return null
    const after = steps[done]?.source
    const ended = last && !(after && sameFlow(after, last)) ? flows.find(flow => sameFlow(flow, last)) : undefined
    const next = ended?.next && all.find(flow => sameFlow(flow, /** @type {FlowRef} */ (ended.next)))
    const page = next ? next.url : ended || run.page === undefined ? after?.url ?? null : run.page
    return {steps, done, next, page, free: !next && (!!ended || !last && !run.linked), over: !next && done === steps.length}
}

// A step is about to act. Kept before it does, as the page may go away inside it: whatever happens next, it never
// runs twice. page: null after a redirect, whose flow goes on wherever it led.
/** @param {number} tabId @param {StepSource} source @param {null} [page] */
async function stepStarts(tabId, source, page) {
    const entry = await playingIn(tabId)
    const run = entry?.run
    if (!entry || !run || !isObject(source) || !run.flows.some(flow => sameFlow(flow, source))) return false
    const {url, id, index} = source
    const key = attemptsKey(url, id)
    const again = run.last && sameFlow(run.last, source) && run.last.index === index // a click tried another way
    const counts = index === 0 && !again ? {...run.counts, [key]: (run.counts[key] || 0) + 1} : run.counts
    /** @type {Run} */
    const next = {...run, counts, last: {url, id, index}}
    if (page === null) next.page = null
    else if (!run.last || !sameFlow(run.last, source)) delete next.page
    await chrome.storage.session.set({
        [playingKey(tabId)]: {...entry, run: next},
        ...(run.linked || page === null ? {[seriesKey(tabId)]: {at: Date.now(), counts}} : {}),
    })
    return true
}

// A redirect step: the address is read from the saved flow, never from the page's message. ok: the page is going
// there; moved: the run goes on in another tab, or is over.
/** @param {chrome.tabs.Tab} tab @param {StepSource} source @param {string} page */
async function redirect(tab, source, page) {
    const tabId = /** @type {number} */ (tab.id)
    const run = (await playingIn(tabId))?.run
    const flow = run && isObject(source) && listFlows(await store.get()).find(f => sameFlow(f, source))
    const step = flow && flow.steps[source.index]
    const url = step && step.action === "redirect" ? redirectUrl(step.selector, page) : null
    if (!run || !step || !url) return null
    if (!mayPlay(run, url)) {
        await endRun(tabId, {end: "other-host"})
        return {moved: true}
    }
    if (!await stepStarts(tabId, source, null)) return null
    if (step.target !== "blank") {
        await chrome.tabs.update(tabId, {url})
        return {ok: true}
    }
    const opened = await chrome.tabs.create({url, openerTabId: tabId, windowId: tab.windowId, index: tab.index + 1})
    const to = /** @type {number} */ (opened.id)
    await moveTo(to, tabId, /** @type {PlayingEntry} */ (await playingIn(tabId)))
    return {moved: true}
}

// A run started through the debug port stays on the hosts it was allowed: the local ones, the one it started on
// and the one named with --host (hostAllowed in agent/autoflow.mjs).
/** @param {Run} run @param {string} url */
function mayPlay(run, url) {
    if (run.by !== "agent") return true
    const {hostname, host} = new URL(url)
    return /^(localhost|127\.0\.0\.1|\[::1\]|.+\.(localhost|test))$/.test(hostname) || !!run.hosts?.includes(host)
}

/** @param {number} tabId @param {PlayResult} result @param {string} [notice] an i18n key, for the page or the panel */
async function endRun(tabId, result, notice) {
    const run = (await playingIn(tabId))?.run
    await chrome.storage.session.remove(playingKey(tabId))
    agents.get(run?.id ?? "")?.finish(result)
    if (notice) tell(tabId, notice)
}

// The tab shows another document (or address) while a run is on in it.
/** @param {number} tabId @param {string} status */
async function goOnIn(tabId, status) {
    try {
        // The page may move between the look at it and the start there.
        for (let i = 0; i < 5; i++) {
            const entry = await playingIn(tabId)
            if (!entry?.run) return
            const page = await pageIn(tabId)
            if (page?.busy) return
            if (!page) throw new Error("the page can't be scripted")
            if (await goOn(tabId, entry, entry.run, page.url) !== "tab-moved") return
        }
    } catch {
        // Gone again already, or not there yet: its own status comes.
        if (status !== "complete" || (await chrome.tabs.get(tabId).catch(() => null))?.status === "loading") return
        await endRun(tabId, {end: "no-access"}, "onpage.runNoPage")
    }
}

/** @param {number} tabId @param {PlayingEntry} entry @param {Run} run @param {string} url */
async function goOn(tabId, entry, run, url) {
    const data = await store.get()
    const at = place(run, data)
    if (!at) return endRun(tabId, {end: "flow-not-found"}, "onpage.runGone")
    const agent = agents.get(run.id ?? "")
    if (at.over) {
        if (agent) agent.ran = agent.total
        if (run.linked || run.page === null) await chrome.storage.session.set({[seriesKey(tabId)]: {at: Date.now(), counts: run.counts}})
        return endRun(tabId, {end: "done"})
    }
    if (!mayPlay(run, url)) return endRun(tabId, {end: "other-host"})
    const {next, page} = at
    let {steps, done} = at
    if (page !== null && !urlMatches(url, page)) {
        if (at.free) return endRun(tabId, {end: "navigated"})
        return playIn(tabId, url, run, [], {which: entry.which, done, next: page}) // waits for it, then says so
    }
    let {which} = entry
    const going = {...run}
    if (next) {
        const [{pausedAll}, {keys}] = await Promise.all([chrome.storage.local.get("pausedAll"), readKeyring()])
        if (isLockedFlow(next, keys)) return endRun(tabId, {end: "locked"}, "onpage.runLocked")
        // The page's own auto-run flows and the one the run continues in, in the list's order.
        const flows = listFlows(data).filter(flow => sameFlow(flow, next) || !pausedAll && !flow.disabled && urlMatches(url, flow.url) && !isLockedFlow(flow, keys))
            .sort((a, b) => a.created - b.created)
        Object.assign(going, {flows: flows.map(refOf), linked: true})
        delete going.last
        delete going.page
        steps = flows.flatMap(runSteps)
        done = 0
        which = `${next.url}\n${next.id}`
        if (agent) {
            agent.base = agent.ran = agent.total
            agent.total += steps.length
        }
        if (!steps.length) return endRun(tabId, {end: "done"})
    } else if (page === null) going.page = pageKey(url)
    if (agent) agent.ran = agent.base + done
    const flows = listFlows(data).filter(flow => going.flows.some(ref => sameFlow(flow, ref)))
    const opened = await openFlowSteps(going.flows.map(ref => /** @type {Flow} */ (flows.find(flow => sameFlow(flow, ref)))))
    if (opened.length !== steps.length) return endRun(tabId, {end: "locked"}, "onpage.runLocked")
    if (!await playingIn(tabId)) return // stopped meanwhile
    await chrome.storage.session.set({[playingKey(tabId)]: {which, run: going}})
    return playIn(tabId, url, going, opened, {which, done, flows: runFlows(data, going.flows, url)})
}

// Starts a run's steps in the page. Resolves to "started", "busy", or "tab-moved" when it shows another page by now.
/** @param {number} tabId @param {string} url @param {Run} run @param {RunStep[]} steps @param {Partial<RunOptions>} options */
async function playIn(tabId, url, run, steps, options) {
    const target = {tabId}
    const {settings} = /** @type {LocalStorage} */ (await chrome.storage.local.get("settings"))
    // The files below wait for the page to load, and the bar with them: until then, this is what hears Esc.
    await chrome.scripting.executeScript({target, injectImmediately: true, func: () => {
        window.__autoFlowEsc?.abort()
        window.__autoFlowEsc = new AbortController()
        window.addEventListener("keydown", e => {
            if (e.key !== "Escape") return
            e.preventDefault()
            e.stopImmediatePropagation()
            chrome.runtime.sendMessage({type: "play-stop"})
        }, {capture: true, signal: window.__autoFlowEsc.signal})
    }})
    await chrome.scripting.executeScript({target, files: ["src/match.js", "src/records-data.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/script.js"]})
    const [started] = await chrome.scripting.executeScript({
        target,
        func: (/** @type {string} */ url, /** @type {string | null} */ name, /** @type {RunStep[]} */ steps, /** @type {RunOptions} */ options) => {
            window.__autoFlowEsc?.abort()
            if (pageKey(location.href) !== pageKey(url)) return "tab-moved"
            if (window.__autoFlowRecording || window.__autoFlowPlaying || window.__autoFlowPicking) return "busy"
            if (!name) {
                globalThis.autoFlowRun(steps, {...options, attempts: globalThis.autoFlowAttempts})
                return "started"
            }
            const port = chrome.runtime.connect({name})
            port.onDisconnect.addListener(() => globalThis.autoFlowStop?.())
            globalThis.autoFlowRun(steps, {...options, onStep: ran => port.postMessage({ran})})
                .then(r => port.postMessage(typeof r === "string" ? {end: r} : r), () => port.postMessage({end: "error"}))
            return "started"
        },
        args: [url, run.id ? "play:" + run.id : null, steps, {...options, manual: run.by !== "auto", counts: run.counts, settings: settings || {}}],
    })
    // The panel's Stop, while there was nothing in the page to stop.
    if (started?.result === "started" && !await playingIn(tabId)) await stopIn(tabId)
    return started?.result || "error"
}

// The page reloaded while recording: the recorder goes on in the new document, with the steps so far (never their
// values). end: drops the entry. latest: whether no newer load status came, which does this again. The steps are
// read in the writes' queue, after the ones the old document sent.
/** @param {number} tabId @param {Recording} recording @param {() => Promise<void>} end @param {() => boolean} latest */
async function bringBack(tabId, {flow, language}, end, latest) {
    const data = /** @type {Records} */ (await serial(() => store.get()))
    const saved = listFlows(data).find(f => f.url === flow.url && f.id === flow.id)
    if (!saved) return end() // deleted meanwhile: the next step would bring it back
    const stopped = async () => !(await playingIn(tabId))?.recording
    if (await stopped() || !latest()) return
    const steps = saved.steps.map(({action, selector, delay}) => ({action, selector, delay}))
    await chrome.scripting.executeScript({
        target: {tabId},
        func: (/** @type {RecordTarget} */ target) => { window.__autoFlowRecordTarget = target },
        args: [{flow, language, steps}],
    })
    await chrome.scripting.executeScript({target: {tabId}, files: ["src/store.js", "src/records-data.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/recorder.js"]})
    // The panel's Stop, while there was no recorder to stop.
    if (await stopped()) await chrome.scripting.executeScript({target: {tabId}, func: () => { if (window.__autoFlowRecording) globalThis.autoFlowStop?.() }})
}

// Why a recording or a run ended by itself: on the page, else (no access to it, or it didn't load) in the tab's panel.
/** @param {number} tabId @param {string} key @param {string} [language] */
async function tell(tabId, key, language = autoFlowI18n.lang) {
    try {
        await chrome.scripting.executeScript({target: {tabId}, files: ["src/i18n.js", "src/messages.js", "src/overlay.js"]})
        await chrome.scripting.executeScript({
            target: {tabId},
            func: (/** @type {string} */ language, /** @type {string} */ key) => {
                globalThis.autoFlowI18n.use(language)
                globalThis.autoFlowOverlay.toast(globalThis.autoFlowOverlay.t(key), 5000)
            },
            args: [language, key],
        })
    } catch {
        chrome.runtime.sendMessage({type: "notice", tabId, text: autoFlowI18n.t(key)}).catch(() => {}) // no panel open
    }
}

// The steps' real clicks: a run (script.js) opens a port, and this worker debugs its tab (chrome.debugger)
// while any run there has one open, only to send the left click of a step at the point the run gives. The tab
// is the port's own, never one the page names, and no other debugger command can be asked for.
// Chrome shows a notice in every window meanwhile; Cancel there ends it, and that run goes on without.
const CLICK_IDLE = 20 * 1000 // less than the 30 s after which Chrome may stop a quiet worker
/** @typedef {{ports: Set<chrome.runtime.Port>, attached: boolean, work: Promise<unknown>, idle?: ReturnType<typeof setTimeout>}} ClickTab */
/** @type {Map<number, ClickTab>} */
const clickTabs = new Map()
const debuggingKey = (/** @type {number} */ tabId) => `debugging:${tabId}`
// Tabs a stopped worker left attached: Chrome keeps them so, and only session storage remembers.
const leftovers = chrome.storage.session.get(null).then(async all => {
    for (const key of Object.keys(all).filter(k => k.startsWith("debugging:"))) {
        await chrome.debugger.detach({tabId: Number(key.slice("debugging:".length))}).catch(() => {})
        await chrome.storage.session.remove(key)
    }
}).catch(() => {})

// Attaching and detaching a tab wait for each other.
/** @template T @param {ClickTab} tab @param {() => Promise<T>} job @returns {Promise<T>} */
function inTurn(tab, job) {
    const run = tab.work.then(job)
    tab.work = run.catch(() => {})
    return run
}
/** @param {number} tabId @param {ClickTab} tab @returns {Promise<boolean>} whether it wasn't attached yet */
const attachTab = (tabId, tab) => inTurn(tab, async () => {
    await leftovers
    if (tab.attached) return false
    if (!tab.ports.size) throw new Error("the run is over")
    await chrome.storage.session.set({[debuggingKey(tabId)]: true})
    try {
        await chrome.debugger.attach({tabId}, "1.3")
    } catch (err) {
        await chrome.storage.session.remove(debuggingKey(tabId))
        throw err
    }
    return tab.attached = true
})
/** @param {number} tabId @param {ClickTab} tab */
const detachTab = (tabId, tab) => inTurn(tab, async () => {
    clearTimeout(tab.idle)
    if (tab.attached) {
        tab.attached = false
        await chrome.debugger.detach({tabId}).catch(() => {}) // the tab closed
        await chrome.storage.session.remove(debuggingKey(tabId))
    }
    if (!tab.ports.size && clickTabs.get(tabId) === tab) clickTabs.delete(tabId)
})
/** @param {number} tabId @param {ClickTab} tab */
function detachWhenIdle(tabId, tab) {
    clearTimeout(tab.idle)
    if (tab.ports.size) tab.idle = setTimeout(() => detachTab(tabId, tab), CLICK_IDLE)
}

/** @param {number} tabId @param {ClickTab} tab @param {any} request @returns {Promise<{fresh?: boolean}>} */
async function clickWork(tabId, tab, {op, x, y}) {
    if (op === "attach") return {fresh: await attachTab(tabId, tab)}
    if (op !== "move" && op !== "press" || ![x, y].every(n => Number.isFinite(n) && n >= 0)) throw new Error("unknown click request")
    const zoom = await chrome.tabs.getZoom(tabId)
    if (!tab.attached) throw new Error("not attached")
    const send = (/** @type {object} */ params) =>
        chrome.debugger.sendCommand({tabId}, "Input.dispatchMouseEvent", {x: x * zoom, y: y * zoom, ...params})
    if (op === "move") await send({type: "mouseMoved"})
    else {
        // Both at once: a page busy with the press (a dialog) must still get the release. Sent: a failure from
        // here on doesn't tell whether it arrived.
        await Promise.all([
            send({type: "mousePressed", button: "left", buttons: 1, clickCount: 1}),
            send({type: "mouseReleased", button: "left", buttons: 0, clickCount: 1}),
        ]).catch(err => { throw Object.assign(err, {sent: true}) })
    }
    return {}
}

// Only this extension's own content scripts can open it (no onConnectExternal here), from a tab's page itself.
chrome.runtime.onConnect.addListener(port => {
    if (port.name !== "real-click") return
    const tabId = port.sender?.tab?.id
    if (port.sender?.id !== chrome.runtime.id || tabId == null || port.sender.frameId !== 0) return port.disconnect()
    const tab = clickTabs.get(tabId) || {ports: new Set(), attached: false, work: Promise.resolve()}
    clickTabs.set(tabId, tab)
    tab.ports.add(port)
    port.onMessage.addListener(request => {
        const answer = (/** @type {object} */ reply) => {
            if (tab.ports.has(port)) port.postMessage({id: request?.id, ...reply})
        }
        clickWork(tabId, tab, request || {}).then(reply => answer({ok: true, ...reply}), err => {
            console.warn("Auto Flow: no real click", err)
            answer({error: "refused", unsent: !err?.sent})
        }).then(() => detachWhenIdle(tabId, tab))
    })
    // The run ended, or its page is gone.
    port.onDisconnect.addListener(() => {
        tab.ports.delete(port)
        if (!tab.ports.size) detachTab(tabId, tab)
    })
})
chrome.debugger.onDetach.addListener(({tabId}, reason) => {
    const tab = tabId != null && clickTabs.get(tabId)
    if (!tab) return
    tab.attached = false
    chrome.storage.session.remove(debuggingKey(/** @type {number} */ (tabId)))
    if (reason !== "canceled_by_user") return
    // Closing the ports keeps the runs under way from attaching it again.
    for (const port of tab.ports) {
        port.postMessage({canceled: true})
        port.disconnect()
    }
    tab.ports.clear()
    detachTab(/** @type {number} */ (tabId), tab)
})

// "Open flow to fix" on a failed step: keep the fix request for the tab's panel or the popup (it reads
// and clears it) and open that. Answers {opened}; when it can't open, the page's bar asks the
// user to click the icon and the request waits for that.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== "fix-step") return
    // The run is over once the fix opens (the runner's own "play-ended" comes after the panel
    // has opened), so the panel must not find it locked.
    const tab = /** @type {chrome.tabs.Tab} */ (sender.tab) // fix-step comes from a page's runner
    const tabId = /** @type {number} */ (tab.id)
    const opening = openIn === "panel" ? openPanel(tabId) : null // right now, for the gesture
    chrome.storage.session.remove(playingKey(tabId))
        .then(() => chrome.storage.local.set({fixStep: {...message.fix, tabId, at: Date.now()}}))
        .then(() => openInRead)
        .then(async () => openIn === "popup" ? openPopup(tab.windowId) : await refreshPanel(tabId) || (opening ?? openPanel(tabId)))
        .then(opened => sendResponse({opened}), err => {
            console.warn("Could not open the flow to fix", err)
            sendResponse({opened: false})
        })
    return true
})

// List and play for a local script that drives this Chrome through its debug port (CDP), which
// evaluates autoFlowList(url) and autoFlowPlay(url, id) in this worker. Nothing else can reach them:
// keep them out of every message and port listener, or a page could start a flow.
// Neither returns or throws anything that could hold a step's value or a key: a listed step is built field
// by field, and says only whether a fill has a value.
/** @param {string} url */
async function flowsAt(url) {
    return listFlows(await store.get()).filter(flow => urlMatches(url, flow.url))
}

/** @param {string} url @returns {Promise<FlowInfo[] | null>} */
async function autoFlowList(url) {
    try {
        const [flows, {keys}, {maxAttempts}, local] = await Promise.all([flowsAt(url), readKeyring(), store.get(), chrome.storage.local.get("settings")])
        const limit = /** @type {LocalStorage} */ (local).settings?.maxAttempts || defaultSettings().maxAttempts
        const found = await findInTab(url, flows.map(flow => flow.steps.map(step => step.selector)))
        return flows.map((flow, i) => ({
            id: flow.id, name: flow.name, steps: flow.steps.length, locked: isLockedFlow(flow, keys),
            url: flow.url, autorun: !flow.disabled, maxAttempts: flowAttempts(maxAttempts, flow, url) || limit,
            details: flow.steps.map((step, j) => ({
                action: step.action, selector: step.selector, delay: step.delay, ...(step.target ? {target: step.target} : {}),
                ...(step.action === "fill" ? {hasValue: !!step.value} : {}),
                ...(found && step.action !== "redirect" ? {matches: found[i][j].matches, tag: found[i][j].tag} : {}),
            })),
        }))
    } catch {
        return null
    }
}

// What each selector (by flow, by step) finds now in the one tab open at url: how many elements (-1: not a
// valid selector) and, for exactly one, its tag. Null without that tab, access to it or an answer in time.
/** @param {string} url @param {string[][]} selectors @returns {Promise<{matches: number, tag: string | null}[][] | null>} */
async function findInTab(url, selectors) {
    const look = async () => {
        const [tab, ...more] = (await chrome.tabs.query({})).filter(t => t.url === url)
        if (!tab || more.length) return null
        const target = {tabId: /** @type {number} */ (tab.id)}
        await chrome.scripting.executeScript({target, injectImmediately: true, files: ["src/selector.js"]})
        const [found] = await chrome.scripting.executeScript({
            target, injectImmediately: true,
            func: (/** @type {string} */ url, /** @type {string[][]} */ selectors) => {
                const {count, query} = globalThis.autoFlowSelector
                return location.href !== url ? null : selectors.map(flow => flow.map(selector => {
                    const matches = count(selector)
                    return {matches, tag: matches === 1 ? query(selector)?.localName ?? null : null}
                }))
            },
            args: [url, selectors],
        })
        return found?.result || null
    }
    // A page stuck on a dialog never answers.
    return Promise.race([look().catch(() => null), new Promise(resolve => { setTimeout(resolve, 3000, null) })])
}

/** Plays one flow in the tab open at url, with the flows it continues in, and resolves when the run ends. It stays on
 * that URL's host, the local ones and host.
 * @param {string} url @param {FlowId} id @param {string} [host] @returns {Promise<PlayResult>} */
function autoFlowPlay(url, id, host) {
    return playAt(url, id, host).catch(() => ({end: "error"}))
}
// The runs whose caller waits here, by run id: the tab each is in now, and how many steps ran of the ones so far
// (base: those of the pages before this one).
/** @type {Map<string, {tabId: number, ran: number, base: number, total: number, finish: (result: PlayResult) => void}>} */
const agents = new Map()
// Ended from outside the page (the panel's Stop between two documents, the tab closed). The page's own result comes first.
chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "session") return
    for (const [key, {oldValue, newValue}] of Object.entries(changes)) {
        const agent = !newValue && key.startsWith("playing:") && agents.get(/** @type {PlayingEntry} */ (oldValue)?.run?.id ?? "")
        if (agent && key === playingKey(agent.tabId)) setTimeout(() => agent.finish({end: "stopped"}), 500)
    }
})

const PLAY_TIMEOUT = 5 * 60 * 1000
/** @param {string} url @param {FlowId} id @param {string} [host] @returns {Promise<PlayResult>} */
async function playAt(url, id, host) {
    const data = await store.get()
    const [flow, ...others] = listFlows(data).filter(f => f.id === id && urlMatches(url, f.url))
    if (!flow) return {end: "flow-not-found"}
    if (others.length) return {end: "several-flows"} // "0" (pre-1.3) on this page and on a wildcard
    const total = flow.steps.length
    if (!total) return {end: "no-steps"}
    const steps = await openFlowSteps([flow])
    if (!steps.length) return {end: "locked"}
    // A tab's url only shows with access to its site (the caller already knows the tab is open).
    const [tab, ...more] = (await chrome.tabs.query({})).filter(t => t.url === url)
    if (!tab) return {end: "no-access"}
    if (more.length) return {end: "several-tabs"}
    const tabId = /** @type {number} */ (tab.id)
    const entry = await playingIn(tabId)
    if (entry?.recording || entry?.run) return {end: "busy"} // also between two documents

    /** @type {Run} */
    const run = {by: "agent", id: crypto.randomUUID(), hosts: [new URL(url).host, ...(host ? [host] : [])], flows: [refOf(flow)], counts: {}}
    const runId = /** @type {string} */ (run.id)
    const agent = {tabId, ran: 0, base: 0, total, finish: (/** @type {PlayResult} */ _) => {}}
    const ended = new Promise(/** @param {(result: PlayResult) => void} resolve */ resolve => { agent.finish = resolve })
    agents.set(runId, agent)
    // Each page of the run reports over a port it opens: one that goes away closes it, and closing it
    // here (timeout) stops the run.
    /** @type {chrome.runtime.Port | undefined} */
    let port
    const onConnect = (/** @type {chrome.runtime.Port} */ p) => {
        const from = p.sender?.tab?.id
        if (p.name !== "play:" + runId || from !== agent.tabId) return
        port = p
        p.onMessage.addListener(m => {
            if (from !== agent.tabId || m.end === "left") return // the run goes on elsewhere
            if (m.end) agent.finish(m.step ? {...m, step: Math.min(agent.base + m.step, agent.total)} : m)
            else agent.ran = agent.base + m.ran
        })
        // Its last step made the page go: nothing more to wait for. Else the next page goes on (goOnIn).
        p.onDisconnect.addListener(() => inTab(from, async () => {
            const now = (await playingIn(from))?.run
            if (now?.id !== runId || !place(now, await store.get())?.over) return
            agent.ran = agent.total
            agent.finish({end: "done"})
        }))
    }
    chrome.runtime.onConnect.addListener(onConnect)
    const timer = setTimeout(() => agent.finish({end: "timeout"}), PLAY_TIMEOUT)
    try {
        const which = `${flow.url}\n${id}`
        await chrome.storage.session.set({[playingKey(tabId)]: {which, run}})
        const started = await inTab(tabId, () => playIn(tabId, url, run, steps, {which, flows: runFlows(data, run.flows, url)}))
        if (started !== "started") return {end: started}
        const result = await ended
        return {...result, ran: agent.ran, total: agent.total}
    } finally {
        clearTimeout(timer)
        agents.delete(runId)
        chrome.runtime.onConnect.removeListener(onConnect)
        port?.disconnect()
        if ((await playingIn(agent.tabId))?.run?.id === runId) await chrome.storage.session.remove(playingKey(agent.tabId))
    }
}
