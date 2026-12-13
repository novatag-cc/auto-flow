// The service worker's message routing (src/service_worker.js), loaded in vm with a stubbed
// chrome: storage requests from content scripts, the manual run's session key and "Open flow
// to fix". Usage: node --test test/worker.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const src = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")
const plain = v => JSON.parse(JSON.stringify(v ?? null)) // vm objects come from another realm
const settle = async () => { for (let i = 0; i < 50; i++) await new Promise(setImmediate) }

// A storage area like chrome.storage.*: get(null | key | [keys]), set, remove.
function area(data) {
    return {
        get: async keys => keys == null ? {...data} : Object.fromEntries([].concat(keys).filter(k => k in data).map(k => [k, data[k]])),
        set: async o => { Object.assign(data, o) },
        remove: async keys => { for (const k of [].concat(keys)) delete data[k] },
    }
}

// granted: the host permissions this profile has (exact patterns; "*://*/*" covers every site).
// openIn: the setting; openPanel: sidePanel.open's stub; panels: the tabs with a side panel open.
// tabs: the open tabs (url only where this profile has access); run: the page's autoFlowRun stub.
// uiLanguage: the browser's UI language; settings: what Settings already holds.
function loadWorker({openPopup = async () => {}, openPanel = async () => {}, panels = [], openIn, granted = [], tabs = [], run, uiLanguage = "en-US", settings} = {}) {
    const listeners = {}
    const on = name => ({
        addListener: fn => (listeners[name] ||= []).push(fn),
        removeListener: fn => { listeners[name] = listeners[name].filter(f => f !== fn) },
    })
    const sync = {}, local = openIn ? {openIn} : {}, session = {}
    if (settings) local.settings = settings
    const popups = [], popupSet = [], panelCalls = [], sent = [], registered = [], removed = [], badges = [], menus = []
    // Every runtime.onX event the worker listens to, without listing them here.
    const runtime = new Proxy({id: "self-id", sendMessage: async message => {
        sent.push(message)
        if (message.type === "panel-refresh" && panels.includes(message.tabId)) return true
    }}, {
        get: (t, k) => k in t ? t[k] : typeof k === "string" && k.startsWith("on") ? (t[k] = on(k)) : undefined,
    })
    const chrome = {
        runtime,
        contextMenus: {removeAll: done => done(), create: item => { menus.push(item.title) }, onClicked: on("menu")},
        i18n: {getUILanguage: () => uiLanguage},
        action: {
            openPopup: async opts => { popups.push(opts); return openPopup(opts) },
            setPopup: async ({popup}) => { popupSet.push(popup) },
            setBadgeText: async ({text}) => { badges.push(text) },
            setTitle: async ({title}) => { badges.push(title) },
            setBadgeBackgroundColor: async () => {}, setBadgeTextColor: async () => {},
            onClicked: on("clicked"),
        },
        sidePanel: {
            setOptions: async opts => { panelCalls.push(["setOptions", opts]) },
            open: async opts => { panelCalls.push(["open", opts]); return openPanel(opts) },
        },
        tabs: {query: async () => tabs, onRemoved: on("tabRemoved"), onUpdated: on("tabUpdated"), onActivated: on("tabActivated")},
        windows: {WINDOW_ID_NONE: -1, onFocusChanged: on("windowFocus")},
        scripting: {
            // A function runs right here: ctx has what it needs of the page (run).
            executeScript: async ({func, args}) => [{result: args ? func(...args) : false}],
            getRegisteredContentScripts: async ({ids}) => registered.filter(s => ids.includes(s.id)),
            registerContentScripts: async scripts => { registered.push(...scripts) },
            unregisterContentScripts: async ({ids}) => { registered.splice(0, Infinity, ...registered.filter(s => !ids.includes(s.id))) },
        },
        permissions: {
            contains: async ({origins}) => origins.every(o => granted.includes(o) || granted.includes("*://*/*")),
            remove: async ({origins}) => { granted.splice(0, Infinity, ...granted.filter(g => !origins.includes(g))); removed.push(...origins); return true },
            onAdded: on("permissionsAdded"), onRemoved: on("permissionsRemoved"),
        },
        storage: {sync: area(sync), local: area(local), session: area(session), onChanged: on("storageChanged")},
    }
    const ctx = {chrome, console: {log() {}, warn() {}}, location: {protocol: "chrome-extension:"}, URL, crypto, TextEncoder, TextDecoder, btoa, atob, setTimeout, clearTimeout, window: {}, autoFlowRun: run}
    ctx.globalThis = ctx
    ctx.importScripts = (...files) => files.forEach(f => vm.runInContext(src(f), ctx))
    vm.createContext(ctx)
    vm.runInContext(src("service_worker.js"), ctx)

    // Delivers a message like chrome.runtime.sendMessage: the answer, or undefined when no
    // listener keeps the channel open.
    function send(message, sender = {id: "self-id", tab: {id: 7, windowId: 3}}) {
        return new Promise(resolve => {
            let open = false
            for (const fn of listeners.onMessage || []) if (fn(message, sender, resolve) === true) open = true
            if (!open) resolve(undefined)
        }).then(plain)
    }
    // Fires a chrome event the worker listens to (onInstalled, permissions.onAdded…) and lets its work
    // (stubbed, so only promise hops) finish.
    const fire = async (name, ...args) => {
        for (const fn of listeners[name] || []) fn(...args)
        await settle()
    }
    // The page's end of a port to the worker; leave() is the page navigating away.
    runtime.connect = ({name}) => {
        const ends = [0, 1].map(() => ({name, message: [], gone: []}))
        ends.forEach((end, i) => Object.assign(end, {
            onMessage: {addListener: fn => end.message.push(fn)},
            onDisconnect: {addListener: fn => end.gone.push(fn)},
            postMessage: m => ends[1 - i].message.forEach(fn => fn(m)),
            disconnect: () => ends[1 - i].gone.forEach(fn => fn()),
        }))
        for (const fn of listeners.onConnect || []) fn(ends[1])
        ctx.leave = ends[0].disconnect
        return ends[0]
    }
    return {send, sync, local, session, popups, popupSet, panelCalls, sent, ctx, listeners, registered, removed, granted, fire, badges, menus}
}

test("content scripts read and write records through the worker", async () => {
    const w = loadWorker()
    const flows = {"https://a.com": {"0": {steps: ["#go"], created: 0}}}
    assert.deepEqual(await w.send({type: "store", op: "set", obj: {flows}}), {}) // {data: undefined}
    assert.deepEqual(w.sync.flows, flows, "without the native host the worker writes this profile's storage")
    assert.deepEqual(await w.send({type: "store", op: "get", keys: "flows"}), {data: {flows}})
    assert.deepEqual(await w.send({type: "store", op: "get"}), {data: {flows}})
})

test("a manual run keeps its tab's session key", async () => {
    const w = loadWorker()
    assert.equal(await w.send({type: "play-started", which: "all"}), null)
    await new Promise(setImmediate)
    assert.deepEqual(plain(w.session), {"playing:7": {which: "all"}})
    await w.send({type: "play-ended"})
    await new Promise(setImmediate)
    assert.deepEqual(plain(w.session), {})
    await w.send({type: "play-started", which: "all"}, {id: "self-id"}) // not from a tab: ignored
    await new Promise(setImmediate)
    assert.deepEqual(plain(w.session), {})
})

const PANEL_CALLS = [["setOptions", {tabId: 7, path: "ui/options.html?panel&tab=7", enabled: true}], ["open", {tabId: 7}]]

test("the icon opens the tab's side panel by default, in the click itself, and refreshes it", async () => {
    const w = loadWorker()
    for (const fn of w.listeners.clicked) fn({id: 7, windowId: 3})
    assert.deepEqual(plain(w.panelCalls), PANEL_CALLS, "no wait before sidePanel.open, or the gesture is lost")
    await settle()
    assert.deepEqual(plain(w.sent), [{type: "panel-refresh", tabId: 7}])
    assert.deepEqual(w.popupSet, [""])
    assert.deepEqual(w.popups, [])
})

test("Open Auto Flow in: the popup is set on start and as soon as the setting changes", async () => {
    const w = loadWorker({openIn: "popup"})
    await settle()
    assert.deepEqual(w.popupSet, ["ui/options.html?popup"])
    await w.fire("clicked", {id: 7, windowId: 3}) // clicked before the popup was set
    assert.deepEqual(plain(w.popups), [{windowId: 3}])
    assert.deepEqual(w.panelCalls, [])
    await w.fire("storageChanged", {openIn: {newValue: "panel"}}, "local")
    await w.fire("storageChanged", {openIn: {newValue: "popup"}}, "local")
    await w.fire("storageChanged", {openIn: {}}, "local") // removed: the default
    await w.fire("storageChanged", {openIn: {newValue: "popup"}}, "sync") // not this one
    assert.deepEqual(w.popupSet.slice(1), ["", "ui/options.html?popup", ""])
})

test("a pick's end brings the popup back, and leaves the side panel alone", async () => {
    for (const [openIn, popups] of [["popup", [{windowId: 3}]], [undefined, []]]) {
        const w = loadWorker({openIn})
        await w.send({type: "play-started", which: "pick"})
        await w.send({type: "play-ended"}) // Play or Record
        await settle()
        assert.deepEqual(plain(w.popups), [])
        await w.send({type: "play-ended", which: "pick"})
        await settle()
        assert.deepEqual(plain(w.popups), popups)
        assert.deepEqual(w.panelCalls, [])
    }
})

test("a step saved by the picker or the recorder tells the open panels", async () => {
    const w = loadWorker()
    await w.send({type: "store", op: "get"})
    assert.deepEqual(w.sent, [])
    await w.send({type: "store", op: "set", obj: {flows: {}}})
    assert.deepEqual(plain(w.sent), [{type: "records-changed"}])
})

const FIX = {url: "https://a.com", id: "0", index: 1, field: "selector", message: "not found"}
test("Open flow to fix ends the run, keeps the request and opens the side panel", async () => {
    const w = loadWorker()
    await settle()
    w.session["playing:7"] = {which: "all"}
    const answer = w.send({type: "fix-step", fix: FIX})
    assert.deepEqual(plain(w.panelCalls), PANEL_CALLS, "in the message itself, for its gesture")
    assert.deepEqual(await answer, {opened: true})
    assert.deepEqual(plain(w.session), {})
    const {at, ...kept} = w.local.fixStep
    assert.deepEqual(kept, {...FIX, tabId: 7})
    assert.equal(typeof at, "number")
    assert.deepEqual(w.popups, [])

    const noGesture = async () => { throw new Error("needs a user gesture") }
    const open = loadWorker({openPanel: noGesture, panels: [7]})
    assert.deepEqual(await open.send({type: "fix-step", fix: FIX}), {opened: true}, "the tab's panel is open already")
    const failing = loadWorker({openPanel: noGesture, panels: [8]})
    assert.deepEqual(await failing.send({type: "fix-step", fix: FIX}), {opened: false})
    assert.deepEqual(failing.local.fixStep.url, FIX.url, "the request waits for the user to click the icon")
})

test("Open flow to fix opens the popup when Settings says so", async () => {
    const w = loadWorker({openIn: "popup"})
    assert.deepEqual(await w.send({type: "fix-step", fix: FIX}), {opened: true})
    assert.equal(w.local.fixStep.tabId, 7)
    assert.deepEqual(plain(w.popups), [{windowId: 3}])
    assert.deepEqual(w.panelCalls, [])

    const failing = loadWorker({openIn: "popup", openPopup: async () => { throw new Error("no window") }})
    assert.deepEqual(await failing.send({type: "fix-step", fix: FIX}), {opened: false})
})

test("storage requests from elsewhere or with a bad payload are refused", async () => {
    const w = loadWorker()
    const refused = /^Storage request refused: /
    for (const [message, sender] of [
        [{type: "store", op: "get"}, {id: "other-extension", tab: {id: 1}}],
        [{type: "store", op: "get"}, {}],
        [{type: "store", op: "drop"}, undefined],
        [{type: "store", op: "get", keys: [1]}, undefined],
        [{type: "store", op: "set", obj: "x"}, undefined],
        [{type: "store", op: "set", obj: [1]}, undefined],
        [{type: "store", op: "edit-steps", target: {url: "u"}, edit: {clear: true}}, undefined],
        [{type: "store", op: "edit-steps", target: {url: "u", id: "0"}, edit: {step: {selector: 3}}}, undefined],
    ]) assert.match((await w.send(message, sender)).error, refused, JSON.stringify(message))
    assert.deepEqual(plain(w.sync), {}, "nothing written")
})

test("step edits from the picker and the recorder are applied one at a time", async () => {
    const w = loadWorker()
    const target = {url: "https://a.com", id: "f", name: "F", created: 1}
    const step = selector => ({action: "click", selector, value: "", delay: 0})
    w.sync.flows = {"https://a.com": {f: {name: "F", created: 1, steps: [step("#old")]}}}
    assert.deepEqual(await w.send({type: "store", op: "edit-steps", target, edit: {clear: true}}), {data: {count: 0}})
    // Sent together: without the queue both would read the same steps and one would be lost.
    const replies = await Promise.all(["#1", "#2", "#3"].map(s =>
        w.send({type: "store", op: "edit-steps", target, edit: {step: step(s), mergeFill: true}})))
    assert.deepEqual(replies, [{data: {count: 1}}, {data: {count: 2}}, {data: {count: 3}}])
    assert.deepEqual(plain(w.sync.flows), {"https://a.com": {f: {name: "F", created: 1, steps: [step("#1"), step("#2"), step("#3")]}}})
    await w.send({type: "store", op: "edit-steps", target, edit: {step: step("#picked"), at: 1, was: "#2"}})
    assert.deepEqual(plain(w.sync.flows["https://a.com"].f.steps).map(s => s.selector), ["#1", "#picked", "#3"])
})

test("auto-run gets the decrypted steps of the page it runs on, never the locked flows", async () => {
    const w = loadWorker()
    const page = {id: "self-id", url: "https://a.com/form?x=1", tab: {id: 7, windowId: 3}}
    const fill = (selector, value) => ({action: "fill", selector, value, delay: 0})
    const click = selector => ({action: "click", selector, value: "", delay: 0})
    w.sync.flows = {
        "https://a.com/form": {f: {created: 1, steps: [fill("#n", "Ana")]}, c: {created: 2, steps: [click("#ok")]}},
        "https://other.com": {o: {created: 3, steps: [click("#o")]}},
    }
    w.local.settings = {stepTimeout: 4}
    w.sync.maxAttempts = {"https://a.com": 5}
    // No key yet: plain values run as before, with the site's attempts and the settings.
    assert.deepEqual((await w.send({type: "autorun"}, page)).steps.map(s => [s.selector, s.value]), [["#n", "Ana"], ["#ok", ""]])
    assert.deepEqual(await w.send({type: "autorun"}, page).then(r => [r.maxAttempts, r.settings]), [5, {stepTimeout: 4}])
    // This profile's key: what is stored is encrypted, what the page gets is not.
    w.local.vaultKey = await w.ctx.createKey("ABCDEFGH", 1000)
    assert.deepEqual(await w.send({type: "store", op: "set", obj: {flows: w.sync.flows}}), {})
    assert.match(w.sync.flows["https://a.com/form"].f.steps[0].value, /^enc:v2:/, "the worker's writes encrypt")
    assert.deepEqual((await w.send({type: "autorun"}, page)).steps.map(s => s.value), ["Ana", ""])
    // Another key in its place (another profile's, say): the fill flow is locked and left out, the
    // click-only one still runs, and the locked flow can't be changed.
    w.local.vaultKey = await w.ctx.createKey("ABCDEFGJ", 1000)
    assert.deepEqual((await w.send({type: "autorun"}, page)).steps.map(s => s.selector), ["#ok"])
    const edit = {type: "store", op: "edit-steps", target: {url: "https://a.com/form", id: "f"}, edit: {step: fill("#x", "typed"), mergeFill: true}}
    assert.match((await w.send(edit)).error, /Locked flows can't be changed/)
    assert.equal(JSON.stringify(w.sync).includes("typed"), false)
    // Paused, from another extension, or from a page that isn't a web page: nothing.
    w.local.pausedAll = true
    assert.deepEqual(await w.send({type: "autorun"}, page), {steps: []})
    delete w.local.pausedAll
    assert.deepEqual(await w.send({type: "autorun"}, {...page, id: "other"}), {steps: []})
    assert.deepEqual(await w.send({type: "autorun"}, {...page, url: "chrome://settings"}), {steps: []})
})

test("a recorded value with no key yet makes the key silently and is stored encrypted", async () => {
    const w = loadWorker()
    w.sync.flows = {"https://a.com": {r: {created: 1, steps: []}}}
    const fill = {action: "fill", selector: "#n", value: "secret", delay: 0}
    const reply = await w.send({type: "store", op: "edit-steps", target: {url: "https://a.com", id: "r"}, edit: {step: fill, mergeFill: true}})
    assert.equal(reply.error, undefined)
    assert.match(w.local.vaultKey.code, /^[A-HJ-NP-Z2-9]{8}$/)
    assert.equal(w.sync.keys[w.local.vaultKey.id].salt, w.local.vaultKey.salt)
    assert.match(w.sync.flows["https://a.com"].r.steps[0].value, /^enc:v2:/)
    assert.equal(JSON.stringify(w.sync).includes("secret"), false)
    assert.equal(JSON.stringify(w.sync).includes(w.local.vaultKey.code), false, "the key is never synced")
})

// Waits for something the worker does in the background (the real 600000-round key derivation).
async function until(check) {
    for (let i = 0; i < 200 && !check(); i++) await new Promise(r => setTimeout(r, 20))
    assert.ok(check())
}

test("install makes this profile's key silently, even with flows synced in under another key", async () => {
    const w = loadWorker()
    w.sync.keys = {OTHERKEY: {salt: "OTHERKEYsalt", iterations: 1000, check: "x"}}
    w.sync.flows = {"https://a.com": {f: {created: 1, steps: [{action: "fill", selector: "#a", value: "enc:v2:OTHERKEY:i:d", delay: 0}]}}}
    await w.fire("onInstalled", {reason: "install"})
    await until(() => w.local.vaultKey)
    assert.match(w.local.vaultKey.code, /^[A-HJ-NP-Z2-9]{8}$/)
    assert.equal(w.local.vaultKey.id, w.local.vaultKey.salt.replace(/\+/g, "-").replace(/\//g, "_").slice(0, 8))
    assert.equal(JSON.stringify(w.sync).includes(w.local.vaultKey.code), false, "nothing written to the records")
})

test("install, and the first update without one, set the language from the browser's; a chosen one stays", async () => {
    for (const [ui, want] of [["pt-BR", "pt-BR"], ["pt-PT", "pt-BR"], ["zh-TW", "zh-CN"], ["ar-EG", "ar"], ["de-DE", "de"], ["nl-NL", "en"]]) {
        const w = loadWorker({uiLanguage: ui})
        await w.fire("onInstalled", {reason: "install"})
        assert.equal(w.local.settings?.language, want, ui)
        assert.equal(w.ctx.autoFlowI18n.lang, want)
    }
    const updated = loadWorker({uiLanguage: "ru", settings: {openIn: "popup"}})
    await updated.fire("onInstalled", {reason: "update", previousVersion: "1.5.99"})
    assert.deepEqual(plain(updated.local.settings), {openIn: "popup", language: "ru"}, "other settings kept")
    assert.equal(updated.menus.at(-1), updated.ctx.autoFlowI18n.t("shared.manageRecords"))
    assert.notEqual(updated.menus.at(-1), "Manage all records", "the menu is in the new language")
    const chosen = loadWorker({uiLanguage: "fr", settings: {language: "es"}})
    await chosen.fire("onInstalled", {reason: "update"})
    assert.equal(chosen.local.settings.language, "es")
    // bn and ur were dropped in 1.6.1: the browser's language replaces them, else English.
    for (const [stored, ui, want] of [["bn", "de-DE", "de"], ["ur", "ur-PK", "en"], ["bn", "bn-BD", "en"], ["xx", "ko-KR", "ko"]]) {
        const dropped = loadWorker({uiLanguage: ui, settings: {language: stored, openIn: "popup"}})
        await dropped.fire("onInstalled", {reason: "update", previousVersion: "1.6.0"})
        assert.deepEqual(plain(dropped.local.settings), {language: want, openIn: "popup"}, stored)
        assert.equal(dropped.ctx.autoFlowI18n.lang, want, stored)
        assert.ok(dropped.menus.at(-1), "the menu has a title")
    }
})

test("an update makes a key only when the records use none; otherwise the profile waits to adopt one", async () => {
    const waiting = loadWorker()
    waiting.sync.keys = {OTHERKEY: {salt: "OTHERKEYsalt", iterations: 1000, check: "x"}}
    waiting.sync.flows = {"https://a.com": {f: {created: 1, steps: [{action: "fill", selector: "#a", value: "enc:v2:OTHERKEY:i:d", delay: 0}]}}}
    await waiting.fire("onInstalled", {reason: "update"})
    await new Promise(r => setTimeout(r, 300))
    assert.equal(waiting.local.vaultKey, undefined)
    const fresh = loadWorker()
    fresh.sync.flows = {"https://a.com": {c: {created: 1, steps: [{action: "click", selector: "#a", value: "", delay: 0}]}}}
    await fresh.fire("onInstalled", {reason: "update"})
    await until(() => fresh.local.vaultKey)
})

test("the auto-run registration plan: granted sites registered, sites with no flow left given back", async () => {
    const {ctx} = loadWorker()
    const plan = (...args) => plain(ctx.autorunPlan(...args))
    const a = "https://a.com/*", b = "https://b.com/*", gone = "https://gone.com/*"
    assert.deepEqual(plan([a, b], [a], [a, b], []), {matches: [a], release: [], sites: [a, b]})
    assert.deepEqual(plan([a], [a], [a, b], [a, b, gone]), {matches: [a], release: [gone], sites: [a, b]}, "b.com has flows, all with Auto-run off")
    assert.deepEqual(plan([], [], [], []), {matches: [], release: [], sites: []})
    // Overlapping sites: neither goes while the other has flows, then both do.
    const wide = "https://*.a.com/*", narrow = "https://stg.a.com/*"
    assert.deepEqual(plan([], [], [narrow], [wide, narrow]), {matches: [], release: [], sites: [wide, narrow]})
    assert.deepEqual(plan([], [], [wide], [wide, narrow]), {matches: [], release: [], sites: [wide, narrow]})
    assert.deepEqual(plan([], [], [], [wide, narrow]), {matches: [], release: [wide, narrow], sites: []})
    assert.deepEqual(plan([], [], [b], [wide]), {matches: [], release: [wide], sites: [b]})
})

test("auto-run scripts follow the records and the granted sites", async () => {
    const w = loadWorker({granted: ["https://a.com/*"]})
    const flow = (disabled = false) => ({steps: [{action: "click", selector: "#x", value: "", delay: 0}], created: 1, ...(disabled ? {disabled} : {})})
    w.sync.flows = {"https://a.com/p": {f: flow()}, "https://b.com/p": {g: flow()}, "https://c.com/p": {h: flow(true)}}
    await w.fire("onInstalled", {reason: "install"})
    assert.deepEqual(plain(w.registered), [{id: "autorun", matches: ["https://a.com/*"], persistAcrossSessions: true,
        js: ["src/match.js", "src/records-data.js", "src/store.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/script.js", "src/autorun.js"]}])
    assert.deepEqual(plain(w.local.autorunSites), ["https://a.com/*", "https://b.com/*", "https://c.com/*"], "every site with flows")
    // b.com allowed (the notice's button): registered too.
    w.granted.push("https://b.com/*")
    await w.fire("permissionsAdded", {origins: ["https://b.com/*"]})
    assert.deepEqual(plain(w.registered[0].matches), ["https://a.com/*", "https://b.com/*"])
    // a.com's Auto-run off: unregistered, its access kept.
    w.sync.flows["https://a.com/p"].f.disabled = true
    await w.send({type: "autorun-changed"}, {id: "self-id"})
    await settle()
    assert.deepEqual(plain(w.registered[0].matches), ["https://b.com/*"])
    assert.deepEqual([plain(w.removed), w.granted.includes("https://a.com/*")], [[], true])
    // The last flow of a.com deleted: still unregistered and its access given back.
    delete w.sync.flows["https://a.com/p"]
    await w.send({type: "autorun-changed"}, {id: "self-id"})
    await settle()
    assert.deepEqual(plain(w.registered[0].matches), ["https://b.com/*"])
    assert.deepEqual(plain(w.removed), ["https://a.com/*"])
    // Every flow off: nothing registered, access kept.
    w.sync.flows = {"https://b.com/p": {g: flow(true)}}
    await w.fire("storageChanged", {flows: {}}, "sync")
    assert.deepEqual(plain(w.registered), [])
    assert.deepEqual(plain(w.removed), ["https://a.com/*", "https://c.com/*"], "c.com's last flow is gone too")
})

test("the update from all-sites access gives it back once and keeps flows on", async () => {
    const w = loadWorker({granted: ["*://*/*"]})
    const on = {steps: [{action: "click", selector: "#x", value: "", delay: 0}], created: 1}
    w.sync.flows = {"https://a.com/p": {f: on}, "https://b.com/p": {g: on}}
    await w.fire("onInstalled", {reason: "update", previousVersion: "1.5.49"})
    assert.deepEqual(plain(w.removed), ["*://*/*"])
    assert.deepEqual(plain(w.registered), [], "no site allowed yet: nothing runs by itself")
    assert.deepEqual(plain(w.local.autorunSites), ["https://a.com/*", "https://b.com/*"], "what the popup's notice asks for")
    assert.equal(w.sync.flows["https://a.com/p"].f.disabled, undefined, "Auto-run stays on")
    // A later update, after the user allowed every site again in chrome://extensions: left alone.
    w.granted.push("*://*/*")
    await w.fire("onInstalled", {reason: "update", previousVersion: "1.5.50"})
    assert.deepEqual(plain(w.removed), ["*://*/*"])
    assert.deepEqual(plain(w.registered[0].matches), ["https://a.com/*", "https://b.com/*"])
    // A wildcard flow for every site keeps the grant.
    const wild = loadWorker({granted: ["*://*/*"]})
    wild.sync.flows = {"*://*/*": {f: on}}
    await wild.fire("onInstalled", {reason: "update"})
    assert.deepEqual(plain(wild.removed), [])
})

test("an update registers auto-run again and brings the access notice back", async () => {
    const w = loadWorker({granted: ["https://a.com/*"]})
    w.sync.flows = {"https://a.com/p": {f: {steps: [{action: "click", selector: "#x", value: "", delay: 0}], created: 1}}}
    w.local.autorunDismissed = ["https://b.com/*"]
    w.registered.push({id: "autorun", matches: ["https://a.com/*"], stale: true})
    await w.fire("onInstalled", {reason: "update"})
    await settle()
    assert.equal(w.local.autorunDismissed, undefined)
    assert.equal(w.registered.length, 1)
    assert.equal(w.registered[0].stale, undefined)
})

test("an unreadable shared store gives no site's access back", async () => {
    const w = loadWorker({granted: ["https://a.com/*"]})
    w.local.migratedToShared = true
    w.local.autorunSites = ["https://a.com/*"]
    w.ctx.chrome.runtime.sendNativeMessage = async () => { throw new Error("no host") }
    await w.fire("onInstalled", {reason: "update"})
    await settle()
    assert.deepEqual(plain(w.removed), [])
    assert.deepEqual(plain(w.local.autorunSites), ["https://a.com/*"])
})

test("a switch's pending request turns the flow on once Chrome grants the site", async () => {
    const w = loadWorker()
    const off = {steps: [], created: 1, disabled: true}
    w.sync.flows = {"https://a.com/p": {f: off}}
    w.session.pendingAutorun = {url: "https://a.com/p", id: "f", pattern: "https://a.com/*", at: Date.now()}
    w.granted.push("https://a.com/*")
    await w.fire("permissionsAdded", {origins: ["https://b.com/*"]})
    assert.equal(w.sync.flows["https://a.com/p"].f.disabled, true, "another site: nothing")
    await w.fire("permissionsAdded", {origins: ["https://a.com/*"]})
    await new Promise(setImmediate)
    assert.equal(w.sync.flows["https://a.com/p"].f.disabled, undefined)
    assert.equal(w.session.pendingAutorun, undefined)
})

// autoFlowList and autoFlowPlay, which only a debug port client calls (evaluated in the worker).
const PAGE = "https://a.com/login?x=1"
function playable(run, {tabs = [{id: 7, url: PAGE}]} = {}) {
    const w = loadWorker({tabs, run})
    w.ctx.location.href = PAGE
    const step = (action, selector, value = "") => ({action, selector, value, delay: 0})
    w.sync.flows = {
        "https://a.com/login": {
            f: {name: "Sign in", created: 1, disabled: true, steps: [step("fill", "#pass", "s3cret"), step("click", "#go")]},
            lock: {created: 2, steps: [step("fill", "#pass", "enc:v2:OTHERKEY:i:d")]},
        },
        "https://other.com": {o: {created: 3, steps: [step("click", "#o")]}},
    }
    return w
}

test("debug port list: the page's flows with their lock, never a value", async () => {
    const w = playable()
    const list = plain(await w.ctx.autoFlowList(PAGE))
    assert.deepEqual(list, [{id: "f", name: "Sign in", steps: 2, locked: false}, {id: "lock", name: "", steps: 1, locked: true}])
    w.ctx.store.get = async () => { throw new Error("s3cret") }
    assert.equal(await w.ctx.autoFlowList(PAGE), null)
    assert.deepEqual(plain(await w.ctx.autoFlowPlay(PAGE, "f")), {end: "error"})
})

test("debug port play: reports how the run ended", async () => {
    const play = async (run, id = "f", options) => {
        const w = playable(run, options)
        const result = plain(await w.ctx.autoFlowPlay(PAGE, id))
        assert.equal(JSON.stringify(result).includes("s3cret"), false)
        assert.deepEqual(w.listeners.onConnect || [], [], "no port listener stays")
        return result
    }
    let got
    assert.deepEqual(await play(async (steps, o) => { got = [steps, o]; o.onStep(1); o.onStep(2); return "done" }), {end: "done", ran: 2, total: 2})
    assert.deepEqual(plain(got[0]).map(s => s.value), ["s3cret", ""], "the page gets the values, with Auto-run off too")
    assert.equal(got[1].manual, true)
    const failed = {end: "failed", step: 2, reason: "no element matches \"#go\""}
    assert.deepEqual(await play(async (_, o) => { o.onStep(1); return failed }), {...failed, ran: 1, total: 2})
    assert.deepEqual(await play(async () => "stopped"), {end: "stopped", ran: 0, total: 2})
    assert.deepEqual(await play(async () => { throw new Error("s3cret") }), {end: "error", ran: 0, total: 2})
    const never = () => assert.fail("must not run")
    assert.deepEqual(await play(never, "lock"), {end: "locked"})
    assert.deepEqual(await play(never, "o"), {end: "flow-not-found"}, "another page's flow")
    assert.deepEqual(await play(never, "f", {tabs: [{id: 7}]}), {end: "no-access"})
    assert.deepEqual(await play(never, "f", {tabs: [{id: 7, url: PAGE}, {id: 8, url: PAGE}]}), {end: "several-tabs"})
})

test("debug port play: a page that navigates away is done only when every step ran", async () => {
    for (const [ran, end] of [[1, "navigated"], [2, "done"]]) {
        const w = playable((_, o) => { o.onStep(ran); setImmediate(() => w.ctx.leave()); return new Promise(() => {}) })
        assert.deepEqual(plain(await w.ctx.autoFlowPlay(PAGE, "f")), {end, ran, total: 2})
    }
})

test("debug port play: nothing runs on a tab that moved or is busy", async () => {
    const w = playable(() => assert.fail("must not run"))
    w.ctx.location.href = "https://a.com/elsewhere"
    assert.deepEqual(plain(await w.ctx.autoFlowPlay(PAGE, "f")), {end: "tab-moved"})
    w.ctx.location.href = PAGE
    w.ctx.window.__autoFlowPlaying = true
    assert.deepEqual(plain(await w.ctx.autoFlowPlay(PAGE, "f")), {end: "busy"})
})

test("no message starts a play", async () => {
    const w = playable(() => assert.fail("must not run"))
    for (const type of ["autoFlowPlay", "autoFlowList", "play"])
        assert.equal(await w.send({type, url: PAGE, id: "f"}), null)
    await settle()
    const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"))
    assert.equal(manifest.externally_connectable, undefined)
})

test("auto-run on a wildcard flow: max attempts falls back to the wildcard site's, the page's own first", async () => {
    const w = loadWorker()
    const page = {id: "self-id", url: "https://pr-1.a.com/x", tab: {id: 7, windowId: 3}}
    w.sync.flows = {"https://*.a.com/*": {f: {created: 1, steps: [{action: "click", selector: "#ok", value: "", delay: 0}]}}}
    w.sync.maxAttempts = {[new URL("https://*.a.com/*").origin]: 7}
    assert.equal((await w.send({type: "autorun"}, page)).maxAttempts, 7)
    w.sync.maxAttempts["https://pr-1.a.com"] = 2
    assert.equal((await w.send({type: "autorun"}, page)).maxAttempts, 2)
    assert.deepEqual((await w.send({type: "autorun"}, {...page, url: "https://evil.com/x.a.com/y"})).steps, [])
})

// The toolbar icon's badge: set from what a page reports, and read by the worker itself on a start
// and on a tab switch (at most once a minute).
test("the icon's badge shows locked flows and a missing key, and clears", async () => {
    const LOCKED = "Auto Flow: some flows are locked. Open to enter the key or passphrase."
    const w = loadWorker()
    await w.send({type: "lock-state", lock: {lockedFlows: 2, needsKey: false, missing: ["AAAAAAAA"]}}, {id: "self-id"})
    assert.deepEqual(w.badges.splice(0), ["!", LOCKED])
    await w.send({type: "lock-state", lock: {lockedFlows: 0, needsKey: false, missing: []}}, {id: "self-id"})
    assert.deepEqual(w.badges.splice(0), ["", "Auto Flow"])
    await w.send({type: "lock-state", lock: {lockedFlows: 3, needsKey: false, missing: []}}, {id: "self-id", tab: {id: 1}})
    assert.deepEqual(w.badges, [], "a content script can't set it")

    // A flow sealed with a key this profile doesn't hold, in its own storage: a start reads it.
    const fill = {action: "fill", selector: "#p", value: "enc:v2:OTHERkey:aXYx:ZGF0YTE=", delay: 0}
    w.sync.flows = {"https://a.com/": {f: {created: 1, steps: [fill]}}}
    await w.fire("onStartup")
    assert.deepEqual(w.badges.slice(-2), ["!", LOCKED])
    w.badges.splice(0)
    await w.fire("tabActivated", {tabId: 1})
    assert.deepEqual(w.badges, [], "read less than a minute ago")
    w.session.badgeReadAt = 0
    delete w.sync.flows
    await w.fire("tabActivated", {tabId: 1})
    assert.deepEqual(w.badges.slice(-2), ["", "Auto Flow"])
})
