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
    await store.set(changeSteps(await store.get(), target, steps => {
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
    const done = message.op === "get" ? store.get(message.keys)
        : serial(message.op === "set" ? () => store.set(message.obj) : () => editStoredSteps(message.target, message.edit))
    if (message.op !== "get") done.then(recordsChanged, () => {})
    done.then(data => sendResponse({data}), err => sendResponse({error: String(err?.message || err)}))
    return true // the answer is sent asynchronously
})

// autorun.js on page load or URL change: the steps of the enabled flows saved for the page the
// message came from, decrypted, with the site's max
// attempts and the Settings page's values. Nothing while "Pause all auto-runs" is on.
/** @param {string} url */
async function autorunFor(url) {
    const {pausedAll, settings} = await chrome.storage.local.get(["pausedAll", "settings"])
    if (pausedAll) return {steps: []}
    const data = await store.get()
    const steps = await openRunSteps(data, url)
    // The page's own site first; a wildcard flow's limit is saved under its wildcard site.
    const limits = data.maxAttempts || {}
    const maxAttempts = [new URL(url).origin, ...steps.map(step => originOf(step.source?.url ?? "") ?? "")].map(site => limits[site]).find(n => n)
    return {steps, maxAttempts, settings}
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== "autorun") return
    if (sender.id !== chrome.runtime.id || !sender.url || !/^https?:/.test(sender.url)) return sendResponse({steps: []})
    // sender.url may stay at the URL that was loaded when the site changes it without a load, so the
    // script sends its own; only the same site's is taken, whatever runs in that page.
    const url = URL.canParse(message.url) && new URL(message.url).origin === new URL(sender.url).origin ? message.url : sender.url
    autorunFor(url).then(sendResponse, err => {
        console.warn("Auto Flow: auto-run failed", err)
        sendResponse({steps: []})
    })
    return true
})

// Auto-run's content scripts are registered only for the sites the user allowed (there is no
// static content script and no access to all sites): one registration, "autorun", whose matches
// are the sites with an enabled flow that have their host permission. Same files and order as the
// static content script had. A site with no saved flow left gives its permission back; turning
// Auto-run off doesn't, since the flow can still be played from outside the panel.
const AUTORUN_ID = "autorun"
const AUTORUN_JS = ["src/match.js", "src/records-data.js", "src/store.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/script.js", "src/autorun.js"]

// The pure part of syncAutorun. wanted: the sites with an enabled flow (autorunSites); granted:
// those of them this profile has access to; used: the sites with any flow (flowSites); before: the
// sites kept at the last sync. matches: what to register; release: the sites to give back (no flow
// left); sites: the ones kept, for the next sync. A site without flows that covers one with flows
// (or the other way around) is kept until that one goes too: the access in use may be its own.
/** @param {string[]} wanted @param {string[]} granted @param {string[]} used @param {string[]} before */
function autorunPlan(wanted, granted, used, before) {
    const unused = before.filter(p => !used.includes(p))
    const shared = unused.filter(p => used.some(q => siteCovers(p, q) || siteCovers(q, p)))
    return {matches: wanted.filter(p => granted.includes(p)), release: unused.filter(p => !shared.includes(p)), sites: [...used, ...shared].sort()}
}

// Reads from the store writes go to, or throws: sites missing from a fallback read (the local app
// not answering) would look unused, and their access would be given back.
/** @param {boolean} fresh register again whatever is listed @returns {Promise<void>} */
async function syncAutorunNow(fresh) {
    const data = await /** @type {() => Promise<Records>} */ (store.readForVault)()
    const wanted = autorunSites(data)
    /** @type {string[]} */
    const granted = []
    for (const p of wanted) if (await chrome.permissions.contains({origins: [p]})) granted.push(p)
    const {autorunSites: before = []} = /** @type {LocalStorage} */ (await chrome.storage.local.get("autorunSites"))
    const {matches, release, sites} = autorunPlan(wanted, granted, flowSites(data), before)
    const [current] = await chrome.scripting.getRegisteredContentScripts({ids: [AUTORUN_ID]})
    if (fresh || String(current?.matches) !== String(matches)) {
        if (current) await chrome.scripting.unregisterContentScripts({ids: [AUTORUN_ID]})
        if (matches.length) await chrome.scripting.registerContentScripts([{id: AUTORUN_ID, js: AUTORUN_JS, matches, persistAcrossSessions: true}])
    }
    await chrome.storage.local.set({autorunSites: sites})
    if (release.length) await chrome.permissions.remove({origins: release}).catch(() => false)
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

// Up to 1.5.49 the extension had access to every site (required host permission "*://*/*"). On the
// update, that grant is given back once, unless a wildcard flow ("*" as its site) still needs it;
// flows with Auto-run on keep it on, and the notice asks for their sites (SiteAccessNotice). Until
// then they don't run by themselves.
async function releaseAllSites() {
    const {releasedAllSites} = await chrome.storage.local.get("releasedAllSites")
    if (releasedAllSites) return
    const all = ["*://*/*"]
    if (await chrome.permissions.contains({origins: all}) && !flowSites(await store.get()).includes(all[0]))
        await chrome.permissions.remove({origins: all})
    await chrome.storage.local.set({releasedAllSites: true})
}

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
    // even where "Not now" hid it. On an install there is nothing to give back.
    if (details.reason === "update") {
        chrome.storage.local.remove("autorunDismissed")
        releaseAllSites().catch(err => console.warn("Auto Flow: could not release site access", err)).then(() => syncAutorun(true))
    } else {
        chrome.storage.local.set({releasedAllSites: true})
        syncAutorun()
    }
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
// A manual run (Play), a recording or a pick in a tab: {which: "all" | "<url>\n<flowId>" | "record" | "pick"} under
// "playing:<tabId>" in session storage, which the panel reads (and follows) to show that tab locked.
// The runner reports its start and end (content scripts can't touch session storage); a closed
// tab, a reload or a navigation ends the run without a word, so those clear it here.
const playingKey = (/** @type {number} */ tabId) => `playing:${tabId}`
chrome.runtime.onMessage.addListener((message, sender) => {
    const tabId = sender.tab?.id
    if (tabId == null) return
    if (message?.type === "play-started") chrome.storage.session.set({[playingKey(tabId)]: {which: message.which}})
    if (message?.type === "play-ended") chrome.storage.session.remove(playingKey(tabId)).then(() => openInRead).then(() => {
        // The click that picked the element closed the popup.
        if (message.which === "pick" && openIn === "popup") openPopup(/** @type {chrome.tabs.Tab} */ (sender.tab).windowId)
    })
})
chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove(playingKey(tabId)))
// A load status also comes with same-page (SPA) navigations, where the run goes on: only clear
// the entry when the page no longer says it is playing (or can't be asked).
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
    if (!info.status) return
    const key = playingKey(tabId)
    if (!(await chrome.storage.session.get(key))[key]) return
    const playing = await chrome.scripting.executeScript({target: {tabId}, func: () => !!(window.__autoFlowPlaying || window.__autoFlowRecording || window.__autoFlowPicking)})
        .then(([r]) => r?.result, () => false)
    if (!playing) chrome.storage.session.remove(key)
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
// Neither returns or throws anything that could hold a step's value or a key.
/** @param {string} url */
async function flowsAt(url) {
    return listFlows(await store.get()).filter(flow => urlMatches(url, flow.url))
}

/** @param {string} url @returns {Promise<{id: FlowId, name: string, steps: number, locked: boolean}[] | null>} */
function autoFlowList(url) {
    return Promise.all([flowsAt(url), readKeyring()]).then(([flows, {keys}]) => flows.map(flow =>
        ({id: flow.id, name: flow.name, steps: flow.steps.length, locked: isLockedFlow(flow, keys)})), () => null)
}

/** Plays one flow in the tab open at url, and resolves when the run ends.
 * @param {string} url @param {FlowId} id @returns {Promise<PlayResult>} */
function autoFlowPlay(url, id) {
    return playAt(url, id).catch(() => ({end: "error"}))
}

const PLAY_TIMEOUT = 5 * 60 * 1000
/** @param {string} url @param {FlowId} id @returns {Promise<PlayResult>} */
async function playAt(url, id) {
    const [flow, ...others] = (await flowsAt(url)).filter(f => f.id === id)
    if (!flow) return {end: "flow-not-found"}
    if (others.length) return {end: "several-flows"} // "0" (pre-1.3) on this page and on a wildcard
    const total = flow.steps.length
    if (!total) return {end: "no-steps"}
    // The flow alone and enabled (Play ignores Auto-run), so the locks and values work as in an auto-run.
    const steps = await openRunSteps({flows: {[flow.url]: {[id]: {steps: flow.steps}}}}, url)
    if (!steps.length) return {end: "locked"}
    // A tab's url only shows with access to its site (the caller already knows the tab is open).
    const [tab, ...more] = (await chrome.tabs.query({})).filter(t => t.url === url)
    if (!tab) return {end: "no-access"}
    if (more.length) return {end: "several-tabs"}
    const target = {tabId: /** @type {number} */ (tab.id)}
    const {settings} = /** @type {LocalStorage} */ (await chrome.storage.local.get("settings"))

    // The run reports over a port it opens: a page that navigates away closes it, and closing it
    // here (timeout) stops the run.
    const name = "play:" + crypto.randomUUID()
    let ran = 0
    /** @type {chrome.runtime.Port | undefined} */
    let port
    /** @type {(result: PlayResult) => void} */
    let finish = () => {}
    const ended = new Promise(/** @param {(result: PlayResult) => void} resolve */ resolve => { finish = resolve })
    const onConnect = (/** @type {chrome.runtime.Port} */ p) => {
        if (p.name !== name) return
        port = p
        p.onMessage.addListener(m => m.end ? finish(m) : ran = m.ran)
        p.onDisconnect.addListener(() => finish({end: ran === total ? "done" : "navigated"}))
    }
    chrome.runtime.onConnect.addListener(onConnect)
    const timer = setTimeout(() => finish({end: "timeout"}), PLAY_TIMEOUT)
    try {
        await chrome.scripting.executeScript({target, files: ["src/records-data.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/script.js"]})
        const [started] = await chrome.scripting.executeScript({
            target,
            func: (/** @type {string} */ url, /** @type {string} */ name, /** @type {RunStep[]} */ steps, /** @type {PlayWhich} */ which, /** @type {Partial<Settings>} */ settings) => {
                if (location.href !== url) return "tab-moved"
                if (window.__autoFlowRecording || window.__autoFlowPlaying || window.__autoFlowPicking) return "busy"
                const port = chrome.runtime.connect({name})
                port.onDisconnect.addListener(() => globalThis.autoFlowStop?.())
                globalThis.autoFlowRun(steps, {manual: true, which, settings, onStep: ran => port.postMessage({ran})})
                    .then(r => port.postMessage(typeof r === "string" ? {end: r} : r), () => port.postMessage({end: "error"}))
                return "started"
            },
            args: [url, name, steps, `${flow.url}\n${id}`, settings || {}],
        })
        if (started?.result !== "started") return {end: started?.result || "error"}
        return {...await ended, ran, total}
    } finally {
        clearTimeout(timer)
        chrome.runtime.onConnect.removeListener(onConnect)
        port?.disconnect()
    }
}
