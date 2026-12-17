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
function loadWorker({openPopup = async () => {}, openPanel = async () => {}, panels = [], openIn, granted = [], tabs = [], run, uiLanguage = "en-US", settings, session = {}, attach = async () => {}, zoom = 1, script} = {}) {
    const listeners = {}
    const on = name => ({
        addListener: fn => (listeners[name] ||= []).push(fn),
        removeListener: fn => { listeners[name] = listeners[name].filter(f => f !== fn) },
    })
    const sync = {}, local = openIn ? {openIn} : {}
    const opened = [] // the addresses the worker opened
    const debug = [] // what the worker asked of chrome.debugger, in order
    if (settings) local.settings = settings
    const popups = [], popupSet = [], panelCalls = [], sent = [], registered = [], badges = [], menus = []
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
        debugger: {
            attach: async ({tabId}) => { debug.push(["attach", tabId]); await attach(tabId) },
            detach: async ({tabId}) => { debug.push(["detach", tabId]) },
            sendCommand: async ({tabId}, method, params) => { debug.push([method, tabId, params]) },
            onDetach: on("debuggerDetach"),
        },
        tabs: {
            getZoom: async () => zoom, query: async () => tabs, onCreated: on("tabCreated"),
            get: async id => ({id, status: "complete", ...tabs.find(t => t.id === id)}),
            update: async (id, change) => { opened.push([id, change.url]) },
            create: async options => { opened.push(options); return {id: 8, ...options} },
            onRemoved: on("tabRemoved"), onUpdated: on("tabUpdated"), onActivated: on("tabActivated"),
        },
        windows: {WINDOW_ID_NONE: -1, onFocusChanged: on("windowFocus")},
        scripting: {
            // A function runs right here: ctx has what it needs of the page (run).
            executeScript: async call => script ? script(call) : [{result: call.args ? call.func(...call.args) : false}],
            getRegisteredContentScripts: async ({ids}) => registered.filter(s => ids.includes(s.id)),
            registerContentScripts: async scripts => { registered.push(...scripts) },
            unregisterContentScripts: async ({ids}) => { registered.splice(0, Infinity, ...registered.filter(s => !ids.includes(s.id))) },
        },
        permissions: {
            contains: async ({origins}) => origins.every(o => granted.includes(o) || granted.includes("*://*/*")),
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
    runtime.connect = ({name, sender = {id: "self-id", tab: {id: 7}, frameId: 0}}) => {
        const ends = [0, 1].map(() => ({name, sender, message: [], gone: []}))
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
    return {send, sync, local, session, popups, popupSet, panelCalls, sent, ctx, listeners, registered, granted, fire, badges, menus, debug, opened}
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

// A tab being recorded: page is the document it shows now (url, busy: a recorder, a run or a pick is in it; dead: it
// can't be scripted), and did what the worker put in it, in order.
const RECORDED = {url: "https://a.com/form", id: "f", name: "F", created: 1, disabled: false}
const RECORDED_STEPS = [{action: "fill", selector: "#n", value: "secret", delay: 100}, {action: "click", selector: "#go", value: "", delay: 300}]
function recordedTab({flow = RECORDED, during} = {}) {
    const page = {url: "https://a.com/form?x=1", busy: false, dead: false}, did = []
    const w = loadWorker({async script({files, func, args}) {
        if (page.dead) throw new Error("Cannot access contents of the page")
        if (files) {
            did.push(files.at(-1))
            if (files.includes("src/recorder.js")) page.busy = true
            during?.(w)
        } else if (args) did.push(args[0])
        else if (/location\.href/.test(func)) return [{result: {url: page.url, busy: page.busy}}]
        else did.push("stop")
        return [{}]
    }})
    w.sync.flows = {[flow.url]: {f: {name: "F", created: 1, steps: RECORDED_STEPS}}}
    const start = async () => {
        await w.send({type: "play-started", which: "record", recording: {flow, language: "pt-BR"}})
        await settle()
    }
    const load = async () => { await w.fire("tabUpdated", 7, {status: "loading"}); await w.fire("tabUpdated", 7, {status: "complete"}) }
    return {w, page, did, start, load}
}

test("a recording comes back when its page reloads, once, with the steps so far and no values", async () => {
    const {w, page, did, start, load} = recordedTab()
    await start()
    const entry = plain(w.session)
    assert.deepEqual(entry, {"playing:7": {which: "record", recording: {flow: RECORDED, language: "pt-BR"}}})
    const last = w.send({type: "store", op: "edit-steps", target: RECORDED, edit: {step: {action: "click", selector: "#last", value: "", delay: 200}, mergeFill: true}})
    await load() // the click that reloaded the page is still being saved
    await last
    await until(() => did.length === 2)
    const steps = [["fill", "#n", 100], ["click", "#go", 300], ["click", "#last", 200]].map(([action, selector, delay]) => ({action, selector, delay}))
    assert.deepEqual(plain(did), [{flow: RECORDED, language: "pt-BR", steps}, "src/recorder.js"])
    assert.deepEqual(plain(w.session["playing:7"]), entry["playing:7"], "the panel stays locked")
    assert.equal(w.sync.flows[RECORDED.url].f.steps.length, 3, "nothing cleared")
    await load() // a same-page navigation: the recorder is still there
    assert.equal(did.length, 2)
    page.busy = false
    await load()
    assert.equal(did.length, 4, "a second reload")
})

test("on another address the recording goes on in a new flow there, linked from the one so far", async () => {
    const {w, page, did, start, load} = recordedTab()
    const saved = {name: "Saved", created: 50, steps: [RECORDED_STEPS[1]]}
    w.sync.flows["https://a.com/done"] = {saved}
    await start()
    page.url = "https://a.com/done?q=1"
    await load()
    await until(() => did.at(-1) === "src/recorder.js")
    const {next, ...a} = plain(w.sync.flows[RECORDED.url].f)
    assert.deepEqual([a.name, a.created, a.steps.map(s => s.selector)], ["F", 1, ["#n", "#go"]], "nothing cleared")
    const there = plain(w.sync.flows["https://a.com/done"])
    assert.deepEqual(there.saved, saved)
    assert.equal(next.url, "https://a.com/done")
    const made = there[next.id]
    assert.deepEqual([made.steps, made.disabled, made.created > 50, Object.keys(there).length], [[], true, true, 2], "one flow, at the end, Auto-run off")
    const {recording} = w.session["playing:7"]
    assert.deepEqual([recording.flow.id, recording.flow.url, recording.language], [next.id, next.url, "pt-BR"])
    assert.deepEqual(plain(did[0]).steps, [])

    // A page it only passes through gets no flow: the link goes to the next one.
    page.busy = false
    page.url = "https://a.com/end"
    await load()
    await until(() => did.filter(d => d === "src/recorder.js").length === 2)
    assert.deepEqual(Object.keys(w.sync.flows["https://a.com/done"]), ["saved"])
    const end = w.sync.flows[RECORDED.url].f.next
    assert.deepEqual([end.url, Object.keys(w.sync.flows["https://a.com/end"])], ["https://a.com/end", [end.id]])
})

test("a tab opened by the recorded click takes the recording; one the user opened doesn't", async () => {
    const run = async click => {
        const {w, page, did, start} = recordedTab()
        w.ctx.chrome.tabs.get = async id => ({id, status: "complete", url: page.url})
        await start()
        if (click) await w.send({type: "store", op: "edit-steps", target: RECORDED, edit: {step: {action: "click", selector: "#new", value: "", delay: 0}, mergeFill: true}})
        page.url = "https://a.com/popup"
        await w.fire("tabCreated", {id: 9, openerTabId: 7})
        await new Promise(r => setTimeout(r, 400))
        return {w, did}
    }
    const {w, did} = await run(true)
    assert.equal("playing:7" in w.session, false)
    assert.equal(w.session["playing:9"].recording.flow.url, "https://a.com/popup")
    assert.ok(did.includes("stop"), "the old tab isn't recorded any more")
    const own = await run(false)
    assert.deepEqual(Object.keys(own.w.session), ["playing:7"])
    assert.equal(own.w.sync.flows["https://a.com/popup"], undefined)
})

test("a wildcard flow's recording stays in it on its other pages", async () => {
    const wild = recordedTab({flow: {...RECORDED, url: "https://a.com/*"}})
    await wild.start()
    wild.page.url = "https://a.com/done"
    await wild.load()
    assert.equal(wild.did.at(-1), "src/recorder.js", "a wildcard flow's own page")
})

test("a recording doesn't come back once stopped, with its flow deleted, its tab closed or no access to the page", async () => {
    const stopping = recordedTab()
    await stopping.start()
    await stopping.w.send({type: "play-started", which: "record"}) // Stop, its last save still going
    await stopping.load()
    assert.deepEqual([stopping.did, plain(stopping.w.session)], [[], {}])

    const deleted = recordedTab()
    await deleted.start()
    deleted.w.sync.flows = {}
    await deleted.load()
    assert.deepEqual([deleted.did, plain(deleted.w.session)], [[], {}])

    const closed = recordedTab()
    await closed.start()
    await closed.w.fire("tabRemoved", 7)
    assert.deepEqual(plain(closed.w.session), {})

    const dead = recordedTab()
    await dead.start()
    dead.page.dead = true
    await dead.load()
    await until(() => !("playing:7" in dead.w.session))
    assert.deepEqual(dead.did, [])
})

test("reloaded again while it was coming back, the recording waits for the next document", async () => {
    const {w, page, did, start} = recordedTab()
    await start()
    page.dead = true // the first document is gone
    await w.fire("tabUpdated", 7, {status: "loading"})
    page.dead = false
    await w.fire("tabUpdated", 7, {status: "loading"})
    await new Promise(r => setTimeout(r, 400))
    assert.equal(did.at(-1), "src/recorder.js")
    assert.equal(w.session["playing:7"].which, "record")
})

test("the panel's Stop while the recorder is being put back ends it", async () => {
    const {w, did, start} = recordedTab({during: w => { delete w.session["playing:7"] }})
    await start()
    await w.fire("tabUpdated", 7, {status: "loading"})
    assert.equal(did.at(-1), "stop")
    assert.deepEqual(plain(w.session), {})
})

test("auto-run waits while a recording is on in the tab, and gets no values", async () => {
    const {w, start} = recordedTab()
    const ask = url => w.send({type: "autorun"}, {id: "self-id", url, tab: {id: 7, windowId: 3}})
    await start()
    const held = await ask("https://a.com/form")
    assert.equal(held.held, true)
    assert.deepEqual(held.steps.map(step => Object.keys(step)), [["source"], ["source"]])
    assert.equal((await ask("https://a.com/other")).held, true, "the recording is about to go on there")
    await w.send({type: "play-ended"})
    await settle()
    assert.deepEqual((await ask("https://a.com/form")).steps.map(s => s.value), ["secret", ""])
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
    w.sync.maxAttempts = {"https://a.com": 5, c: 1}
    // No key yet: plain values run as before, with each flow's attempts and the settings.
    assert.deepEqual((await w.send({type: "autorun"}, page)).steps.map(s => [s.selector, s.value]), [["#n", "Ana"], ["#ok", ""]])
    assert.deepEqual(await w.send({type: "autorun"}, page).then(r => [plain(r.flows), r.settings]), [{f: {name: "", maxAttempts: 5}, c: {name: "", maxAttempts: 1}}, {stepTimeout: 4}])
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
    // a.com's Auto-run off: unregistered.
    w.sync.flows["https://a.com/p"].f.disabled = true
    await w.send({type: "autorun-changed"}, {id: "self-id"})
    await settle()
    assert.deepEqual(plain(w.registered[0].matches), ["https://b.com/*"])
    // Every flow off: nothing registered.
    w.sync.flows = {"https://b.com/p": {g: flow(true)}}
    await w.fire("storageChanged", {flows: {}}, "sync")
    assert.deepEqual(plain(w.registered), [])
})

test("with access to every site, only the sites with Auto-run on are registered, after an update too", async () => {
    const w = loadWorker({granted: ["*://*/*"]})
    const on = {steps: [{action: "click", selector: "#x", value: "", delay: 0}], created: 1}
    w.sync.flows = {"https://a.com/p": {f: on}, "https://b.com/p": {g: {...on, disabled: true}}}
    await w.fire("onInstalled", {reason: "update", previousVersion: "1.6.4"})
    assert.deepEqual(plain(w.registered[0].matches), ["https://a.com/*"])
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

test("an unreadable shared store leaves the registration alone", async () => {
    const w = loadWorker({granted: ["https://a.com/*"]})
    w.local.migratedToShared = true
    w.local.autorunSites = ["https://a.com/*"]
    w.ctx.chrome.runtime.sendNativeMessage = async () => { throw new Error("no host") }
    w.registered.push({id: "autorun", matches: ["https://a.com/*"]})
    await w.fire("onStartup")
    await settle()
    assert.equal(w.registered.length, 1)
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
    w.sync.maxAttempts = {lock: 5}
    w.sync.flows["https://a.com/login"].f.steps[1].value = "s3cret" // left from when it was a fill
    w.sync.flows["https://a.com/login"].f.steps[1].extra = "s3cret"
    const list = plain(await w.ctx.autoFlowList(PAGE))
    const url = "https://a.com/login"
    const fill = {action: "fill", selector: "#pass", delay: 0, hasValue: true}
    const flows = found => [
        {id: "f", name: "Sign in", steps: 2, locked: false, url, autorun: false, maxAttempts: 3,
            details: [{...fill, ...found("#pass")}, {action: "click", selector: "#go", delay: 0, ...found("#go")}]},
        {id: "lock", name: "", steps: 1, locked: true, url, autorun: true, maxAttempts: 5, details: [{...fill, ...found("#pass")}]},
    ]
    assert.deepEqual(list, flows(() => ({})), "the page couldn't be asked")
    // With the page: how many elements each selector finds, and the tag of a single one.
    w.ctx.autoFlowSelector = {count: s => s === "#go" ? 1 : 2, query: () => ({localName: "button", value: "s3cret"})}
    const asked = plain(await w.ctx.autoFlowList(PAGE))
    assert.deepEqual(asked, flows(s => s === "#go" ? {matches: 1, tag: "button"} : {matches: 2, tag: null}))
    for (const secret of ["s3cret", "enc:v2", "OTHERKEY"]) assert.equal(JSON.stringify([list, asked]).includes(secret), false)
    w.ctx.location.href = "https://a.com/elsewhere"
    assert.deepEqual(plain(await w.ctx.autoFlowList(PAGE)), flows(() => ({})), "a tab that moved isn't asked")
    w.ctx.store.get = async () => { throw new Error("s3cret") }
    assert.equal(await w.ctx.autoFlowList(PAGE), null)
    assert.deepEqual(plain(await w.ctx.autoFlowPlay(PAGE, "f")), {end: "error"})
})

test("debug port play: reports how the run ended", async () => {
    const play = async (run, id = "f", options) => {
        const w = playable(run, options)
        const result = plain(await w.ctx.autoFlowPlay(PAGE, id))
        assert.equal(JSON.stringify(result).includes("s3cret"), false)
        assert.equal(w.listeners.onConnect.length, 1, "no port listener stays but the real click's")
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
    const w = playable((steps, o) => {
        w.send({type: "play-step", source: steps[1].source}).then(() => { o.onStep(1); w.ctx.leave() })
        return new Promise(() => {})
    })
    assert.deepEqual(plain(await w.ctx.autoFlowPlay(PAGE, "f")), {end: "done", ran: 2, total: 2}, "its last step made it go")
    assert.deepEqual(plain(w.session), {})
})

// Tabs a run goes through. pages: what each tab shows (url, busy: the player is in it, dead: no access); starts: each
// time the worker started the player, with the steps and options it got; told: the notices on the page.
const does = (selector, action = "click", value = "", more) => ({action, selector, value, delay: 0, ...more})
const A = "https://a.com/a", B = "https://a.com/b", C = "https://a.com/c"
function running(flows) {
    const pages = {7: {url: A}, 8: {url: "about:blank"}}, starts = [], told = []
    const w = loadWorker({async script({target: {tabId}, files, func, args}) {
        const page = pages[tabId]
        if (page.dead) throw new Error("Cannot access contents of the page")
        if (files) {
            await page.loading
            return [{}]
        }
        if (/__autoFlowEsc = /.test(func)) {
            page.esc = func
            return [{}]
        }
        if (!args) {
            if (/location\.href/.test(func)) return [{result: {url: page.url, busy: !!page.busy}}]
            page.busy = false
            return [{}]
        }
        if (args.length === 2) {
            told.push(args[1])
            return [{}]
        }
        const [, name, steps, options] = args
        page.busy = true
        page.port = name && w.ctx.chrome.runtime.connect({name, sender: {id: "self-id", tab: {id: tabId}, frameId: 0}})
        starts.push(plain({tabId, steps: steps.map(s => s.selector), done: options.done, next: options.next, manual: options.manual, counts: options.counts}))
        return [{result: "started"}]
    }})
    w.ctx.chrome.tabs.get = async id => ({id, status: "complete", url: pages[id].url})
    w.sync.flows = flows
    const from = tabId => ({id: "self-id", url: pages[tabId].url, tab: {id: tabId, windowId: 3, index: 0}})
    const act = (url, id, index, tabId = 7) => w.send({type: "play-step", source: {url, id, index}}, from(tabId))
    const go = async (url, tabId = 7) => {
        Object.assign(pages[tabId], {url, busy: false})
        await w.fire("tabUpdated", tabId, {status: "loading"})
        await w.fire("tabUpdated", tabId, {status: "complete"})
        await new Promise(r => setTimeout(r, 30))
    }
    const play = () => { w.session["playing:7"] = {which: A + "\na", run: {by: "play", flows: [{url: A, id: "a"}], counts: {}}} }
    return {w, pages, starts, told, act, go, play, from}
}
const linked = () => ({
    [A]: {a: {created: 1, disabled: true, steps: [does("#user", "fill", "s3cret"), does("#next")], next: {url: B, id: "b"}}},
    [B]: {
        last: {created: 3, steps: [does("#last")]},
        b: {created: 2, disabled: true, steps: [does("#b")]},
        first: {created: 1, steps: [does("#first")]},
        off: {created: 4, disabled: true, steps: [does("#off")]},
    },
})

test("a run goes on after a load at its next step, and keeps no value", async () => {
    const {w, starts, act, go, play} = running(linked())
    play()
    assert.equal(await act(A, "a", 0), true)
    assert.equal(JSON.stringify(w.session).includes("s3cret"), false)
    await go(A + "?again")
    assert.equal(starts.length, 1)
    assert.deepEqual([starts[0].done, starts[0].steps, starts[0].manual], [1, ["#user", "#next"], true], "the player leaves out the ones done")
    assert.ok(w.session["playing:7"].run, "the panel stays locked")
    assert.equal(await act(A, "other", 0), false, "a step that isn't the run's")
    const held = await w.send({type: "autorun", url: A}, {id: "self-id", url: A, tab: {id: 7}})
    assert.equal(held.held, true)
})

test("at the linked page: its auto-run flows and the linked one, in the list's order, once", async () => {
    const {w, starts, act, go, play} = running(linked())
    play()
    await act(A, "a", 1)
    await go(B)
    assert.deepEqual(starts.map(s => s.steps), [["#first", "#b", "#last"]])
    assert.equal(starts[0].done, 0)
    await act(B, "first", 0)
    await act(B, "b", 0)
    await go(B)
    assert.deepEqual([starts.length, starts[1].done], [2, 2], "reloaded: goes on with the last one")
    await act(B, "last", 0)
    await go(B)
    assert.equal(starts.length, 2)
    assert.equal("playing:7" in w.session, false, "over")
})

test("with auto-runs paused, only the linked flow runs at its page", async () => {
    const {w, starts, act, go, play} = running(linked())
    await w.ctx.chrome.storage.local.set({pausedAll: true})
    play()
    await act(A, "a", 1)
    await go(B)
    assert.deepEqual(starts.map(s => s.steps), [["#b"]])
})

test("another address: nothing runs there, the player waits for the right one", async () => {
    const {starts, act, go, play} = running(linked())
    play()
    await act(A, "a", 1)
    await go(C)
    assert.deepEqual(starts.map(s => [s.steps, s.next]), [[[], B]])
    const middle = running(linked())
    middle.play()
    await middle.act(A, "a", 0)
    await middle.go(C)
    assert.deepEqual(middle.starts.map(s => [s.steps, s.next]), [[[], A]], "in the middle of a flow too")
})

test("a deleted link, a deleted flow, no access, a failure and a Stop each end the run", async () => {
    const gone = running(linked())
    gone.play()
    delete gone.w.sync.flows[B].b
    await gone.act(A, "a", 1)
    await gone.go(B)
    assert.deepEqual([gone.starts, "playing:7" in gone.w.session], [[], false], "no link: over after its last step")

    const deleted = running(linked())
    deleted.play()
    await deleted.act(A, "a", 0)
    delete deleted.w.sync.flows[A]
    await deleted.go(A)
    assert.deepEqual([deleted.starts, deleted.told, "playing:7" in deleted.w.session], [[], ["onpage.runGone"], false])

    const dead = running(linked())
    dead.play()
    await dead.act(A, "a", 1)
    dead.pages[7].dead = true
    await dead.go("chrome-error://chromewebdata/")
    assert.equal("playing:7" in dead.w.session, false)
    assert.equal(dead.w.sent.some(m => m.type === "notice" && m.tabId === 7), true, "told in the panel")

    const failed = running(linked())
    failed.play()
    await failed.act(A, "a", 0)
    await failed.w.send({type: "play-failed"}, failed.from(7))
    await settle()
    assert.equal(failed.w.session["playing:7"].run, undefined)
    await failed.go(A)
    assert.deepEqual([failed.starts, "playing:7" in failed.w.session], [[], false])

    const stopped = running(linked())
    stopped.play()
    await stopped.act(A, "a", 1)
    await stopped.w.send({type: "play-ended"}, stopped.from(7))
    await stopped.go(B)
    assert.deepEqual([stopped.starts, "playing:7" in stopped.w.session], [[], false])
    const closed = running(linked())
    closed.play()
    await closed.w.fire("tabRemoved", 7)
    assert.equal("playing:7" in closed.w.session, false)
})

test("Esc on a page that is still loading ends the run that goes on there", async () => {
    const {w, pages, act, play, from} = running(linked())
    play()
    await act(A, "a", 1)
    let loaded, onKey
    pages[7] = {url: B, loading: new Promise(resolve => { loaded = resolve })}
    await w.fire("tabUpdated", 7, {status: "loading"})
    w.ctx.window.addEventListener = (type, fn, {signal}) => { onKey = e => signal.aborted || fn(e) }
    w.ctx.AbortController = AbortController
    const messages = []
    w.ctx.chrome.runtime.sendMessage = async message => { messages.push(plain(message)) }
    pages[7].esc()
    const key = key => onKey({key, preventDefault() {}, stopImmediatePropagation() {}})
    key("a")
    assert.deepEqual(messages, [])
    key("Escape")
    await w.send(messages[0], from(7))
    await settle()
    assert.equal("playing:7" in w.session, false, "at once, not when the page has loaded")
    loaded()
    await new Promise(r => setTimeout(r, 30))
    assert.equal("playing:7" in w.session, false)
})

test("the tab a linked flow's last step opened takes the run; one opened before doesn't", async () => {
    const {w, pages, starts, act, play} = running(linked())
    play()
    await act(A, "a", 0)
    pages[8].url = B
    await w.fire("tabCreated", {id: 8, openerTabId: 7})
    await new Promise(r => setTimeout(r, 400))
    assert.deepEqual([starts.length, "playing:7" in w.session], [0, true])
    await act(A, "a", 1)
    await w.fire("tabCreated", {id: 8, openerTabId: 7})
    await new Promise(r => setTimeout(r, 400))
    assert.deepEqual(starts.map(s => [s.tabId, s.steps]), [[8, ["#first", "#b", "#last"]]])
    assert.deepEqual(Object.keys(w.session).filter(k => k.startsWith("playing")), ["playing:8"])
})

test("a redirect opens the saved address only, here or in a new tab, and the flow goes on there", async () => {
    const flow = more => ({[A]: {a: {created: 1, steps: [does("/c?x=1", "redirect", "", more), does("#after")]}}})
    const ask = (r, message = {}) => r.w.send({type: "play-redirect", source: {url: A, id: "a", index: 0}, url: A, ...message}, r.from(7))
    const same = running(flow())
    same.play()
    assert.deepEqual(await ask(same, {selector: "https://evil.com"}), {ok: true})
    assert.deepEqual(same.w.opened, [[7, "https://a.com/c?x=1"]])
    await same.go(C + "?x=1")
    assert.deepEqual(same.starts.map(s => [s.done, s.steps]), [[1, ["/c?x=1", "#after"]]])
    const blank = running(flow({target: "blank"}))
    blank.play()
    blank.pages[8].url = C
    assert.deepEqual(await ask(blank), {moved: true})
    await new Promise(r => setTimeout(r, 30))
    assert.equal(blank.w.opened[0].openerTabId, 7)
    assert.deepEqual(blank.starts.map(s => [s.tabId, s.done]), [[8, 1]])
    const bad = running({[A]: {a: {created: 1, steps: [does("javascript:alert(1)", "redirect")]}}})
    bad.play()
    assert.deepEqual([await ask(bad), bad.w.opened], [null, []])
    const none = running(flow())
    assert.deepEqual([await ask(none), none.w.opened], [null, []], "a page with no run can't open anything")
})

test("flows that lead to each other: each start counts, into the next page's own auto-run too", async () => {
    const {w, starts, act, go, play} = running({
        [A]: {a: {created: 1, steps: [does("#a")], next: {url: B, id: "b"}}},
        [B]: {b: {created: 1, steps: [does("#b")], next: {url: A, id: "a"}}},
    })
    play()
    for (let i = 0; i < 2; i++) {
        await act(A, "a", 0)
        await go(B)
        await act(B, "b", 0)
        await go(A)
    }
    assert.deepEqual(starts.at(-1).counts, {a: 2, b: 2})
    await w.send({type: "play-ended"}, {id: "self-id", url: A, tab: {id: 7}})
    await settle()
    assert.deepEqual((await w.send({type: "autorun"}, {id: "self-id", url: A, tab: {id: 7}})).counts, {a: 2, b: 2})
})

test("an auto-run's page can only name its own enabled flows", async () => {
    const {w, from} = running(linked())
    await w.send({type: "play-started", which: "all", url: A, flows: [{url: A, id: "a"}, {url: B, id: "first"}]}, from(7))
    await settle()
    assert.deepEqual(plain(w.session["playing:7"].run.flows), [])
})

test("debug port play: the linked page on the same host or --host's; never another one", async () => {
    const other = "https://b.com/b"
    const play = async (target, host, finish) => {
        const flows = {[A]: {a: {created: 1, steps: [does("#a")], next: {url: target, id: "b"}}}, [target]: {b: {created: 1, steps: [does("#b")]}}}
        const r = running(flows)
        r.w.ctx.chrome.tabs.query = async () => [{id: 7, url: A}]
        const result = r.w.ctx.autoFlowPlay(A, "a", host)
        await until(() => r.starts.length === 1)
        await r.act(A, "a", 0)
        const {port} = r.pages[7]
        port.postMessage({ran: 1})
        port.disconnect()
        await r.go(target)
        if (finish) {
            await until(() => r.starts.length === 2)
            r.pages[7].port.postMessage({ran: 1})
            r.pages[7].port.postMessage({end: "done"})
        }
        return {result: plain(await result), starts: r.starts.length, session: Object.keys(r.w.session).filter(k => k.startsWith("playing"))}
    }
    const done = {end: "done", ran: 2, total: 2}
    assert.deepEqual(await play(B, undefined, true), {result: done, starts: 2, session: []})
    assert.deepEqual(await play(other, "b.com", true), {result: done, starts: 2, session: []})
    assert.deepEqual(await play(other), {result: {end: "other-host", ran: 1, total: 1}, starts: 1, session: []})
})

test("debug port play: a redirect to another host opens nothing", async () => {
    const r = running({[A]: {a: {created: 1, steps: [does("https://b.com/", "redirect")]}}})
    r.w.ctx.chrome.tabs.query = async () => [{id: 7, url: A}]
    const result = r.w.ctx.autoFlowPlay(A, "a")
    await until(() => r.starts.length === 1)
    assert.deepEqual(await r.w.send({type: "play-redirect", source: {url: A, id: "a", index: 0}, url: A}, r.from(7)), {moved: true})
    assert.deepEqual([plain(await result).end, r.w.opened], ["other-host", []])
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
    for (const type of ["autoFlowPlay", "autoFlowList", "play", "play-step", "play-redirect", "play-arrived", "play-failed"])
        assert.ok([null, false].includes(await w.send({type, url: PAGE, id: "f", source: {url: PAGE, id: "f", index: 0}})), type)
    await settle()
    assert.deepEqual([plain(w.session), w.opened], [{}, []])
    const manifest = JSON.parse(fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8"))
    assert.equal(manifest.externally_connectable, undefined)
})

test("auto-run on a wildcard flow: its own max attempts, else the page's site's, else the wildcard site's", async () => {
    const w = loadWorker()
    const page = {id: "self-id", url: "https://pr-1.a.com/x", tab: {id: 7, windowId: 3}}
    w.sync.flows = {"https://*.a.com/*": {f: {created: 1, steps: [{action: "click", selector: "#ok", value: "", delay: 0}]}}}
    w.sync.maxAttempts = {[new URL("https://*.a.com/*").origin]: 7}
    assert.equal((await w.send({type: "autorun"}, page)).flows.f.maxAttempts, 7)
    w.sync.maxAttempts["https://pr-1.a.com"] = 2
    assert.equal((await w.send({type: "autorun"}, page)).flows.f.maxAttempts, 2)
    w.sync.maxAttempts.f = 9
    assert.equal((await w.send({type: "autorun"}, page)).flows.f.maxAttempts, 9)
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

// The real click: a run's port in a tab, and what it answered.
function clickPort(w, tabId, sender = {}) {
    const port = w.ctx.chrome.runtime.connect({name: "real-click", sender: {id: "self-id", tab: {id: tabId}, frameId: 0, ...sender}})
    const replies = []
    let gone = false
    port.onMessage.addListener(m => replies.push(plain(m)))
    port.onDisconnect.addListener(() => { gone = true })
    return {port, replies, gone: () => gone, ask: async m => { port.postMessage(m); await settle(); return replies.at(-1) }}
}
const ops = w => w.debug.map(([op, tab]) => [op.replace("Input.dispatchMouseEvent", "mouse"), tab])

test("a run's real click: the sender's tab only, attached once, at the zoomed point, detached when the port closes", async () => {
    const w = loadWorker({zoom: 1.5})
    const run = clickPort(w, 7)
    assert.deepEqual(await run.ask({id: 1, op: "attach", tabId: 9}), {id: 1, ok: true, fresh: true})
    assert.deepEqual(plain(w.session), {"debugging:7": true})
    assert.deepEqual(await run.ask({id: 2, op: "attach"}), {id: 2, ok: true, fresh: false})
    await run.ask({id: 3, op: "move", x: 10, y: 20, tabId: 9})
    assert.deepEqual(await run.ask({id: 4, op: "press", x: 10, y: 20, method: "Runtime.evaluate"}), {id: 4, ok: true})
    assert.deepEqual(plain(w.debug), [["attach", 7], ...[
        {type: "mouseMoved"},
        {type: "mousePressed", button: "left", buttons: 1, clickCount: 1},
        {type: "mouseReleased", button: "left", buttons: 0, clickCount: 1},
    ].map(params => ["Input.dispatchMouseEvent", 7, {x: 15, y: 30, ...params}])])
    run.port.disconnect() // the run ended, the tab closed or went to another page
    await settle()
    assert.deepEqual([w.debug.at(-1), plain(w.session)], [["detach", 7], {}])
})

test("nobody else gets a real click, and nothing else can be asked", async () => {
    const w = loadWorker()
    for (const sender of [{id: "other"}, {tab: undefined}, {frameId: 3}]) {
        const port = clickPort(w, 7, sender)
        assert.equal(await port.ask({id: 1, op: "attach"}), undefined)
    }
    assert.deepEqual(w.debug, [])
    const run = clickPort(w, 7)
    assert.deepEqual(await run.ask({id: 1, op: "press", x: 1, y: 1}), {id: 1, error: "refused", unsent: true}, "not attached")
    await run.ask({id: 2, op: "attach"})
    for (const bad of [{op: "Runtime.evaluate", x: 1, y: 1}, {op: "press", x: "1", y: 1}, {op: "move", x: NaN, y: 1}, {op: "move", x: -1, y: 1}, {}])
        assert.equal((await run.ask({id: 3, ...bad})).error, "refused")
    assert.deepEqual(ops(w), [["attach", 7]])
})

test("runs in several tabs, or two in one, don't disturb each other; a refusal attaches nothing", async () => {
    const w = loadWorker({attach: async tabId => { if (tabId === 9) throw new Error("policy") }})
    const [a, b, again, refused] = [7, 8, 7, 9].map(id => clickPort(w, id))
    for (const run of [a, b, again]) await run.ask({id: 1, op: "attach"})
    assert.deepEqual(await refused.ask({id: 1, op: "attach"}), {id: 1, error: "refused", unsent: true})
    assert.deepEqual(plain(w.session), {"debugging:7": true, "debugging:8": true})
    a.port.disconnect()
    b.port.disconnect()
    await settle()
    assert.deepEqual(ops(w).filter(([op]) => op === "detach"), [["detach", 8]], "tab 7 still has a run")
    again.port.disconnect()
    await settle()
    assert.deepEqual([ops(w).at(-1), plain(w.session)], [["detach", 7], {}])
})

test("a port closed while Chrome was attaching still ends detached", async () => {
    let attached
    const w = loadWorker({attach: () => new Promise(r => { attached = r })})
    const run = clickPort(w, 7)
    await run.ask({id: 1, op: "attach"})
    run.port.disconnect()
    attached()
    await settle()
    assert.deepEqual([ops(w), plain(w.session)], [[["attach", 7], ["detach", 7]], {}])
})

test("Cancel in Chrome's notice ends that tab's runs' clicks, and a later run can attach again", async () => {
    const w = loadWorker()
    const [run, other] = [clickPort(w, 7), clickPort(w, 8)]
    await run.ask({id: 1, op: "attach"})
    await other.ask({id: 1, op: "attach"})
    await w.fire("debuggerDetach", {tabId: 7}, "canceled_by_user")
    assert.deepEqual([run.replies.at(-1), run.gone(), other.gone()], [{canceled: true}, true, false])
    assert.deepEqual(plain(w.session), {"debugging:8": true})
    assert.equal((await clickPort(w, 7).ask({id: 1, op: "attach"})).ok, true)
})

test("a tab left attached by a stopped worker is detached on the next start", async () => {
    const w = loadWorker({session: {"debugging:7": true, "playing:7": {which: "all"}}})
    await settle()
    assert.deepEqual([ops(w), plain(w.session)], [[["detach", 7]], {"playing:7": {which: "all"}}])
})

test("an attached tab nobody clicks in is let go after 20 s, and attached again for the next click", async () => {
    const w = loadWorker()
    let idle
    w.ctx.setTimeout = (fn, ms) => { if (ms === 20000) idle = fn }
    const run = clickPort(w, 7)
    await run.ask({id: 1, op: "attach"})
    idle()
    await settle()
    assert.deepEqual([ops(w).at(-1), plain(w.session)], [["detach", 7], {}])
    assert.equal((await run.ask({id: 2, op: "attach"})).fresh, true)
})
