// The player (src/script.js), loaded in vm over a stubbed page: how a run ends on a failed step (with onStep it
// returns the step and the reason; without it, it waits for the user), and the real click and its fallback.
// Usage: node --test test/player.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const src = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")
const node = () => ({style: {}, on: {}, addEventListener(type, fn) { this.on[type] = fn }, append() {}, replaceChildren() {}, offsetTop: 0, offsetHeight: 22, textContent: ""})

// The three ways a run starts; each resolves with the player's result.
const TRIGGERS = {
    play: {manual: true},
    agent: {manual: true, onStep() {}},
    autorun: {flows: {f: {name: "Login"}}},
}

// elements: what the page has, by selector. opened: the arguments each bar was opened with.
// worker(request, page): answers a run's real-click port; without it the port can't be opened.
function loadPlayer(elements, worker) {
    const opened = []
    const marks = []
    const passes = [], listeners = {}, ports = []
    const mark = {show: find => marks.push(find()), fade: () => marks.push("fade"), clear: () => marks.push("clear")}
    const rows = [], made = []
    const bar = {bar: node(), hovers: [], hover: find => bar.hovers.push(find && find()), mark, marks, texts: [], set: t => bar.texts.push(t), setTip() {}, setPaused() {}, pass(own) { passes.push(!!own) }, close() { bar.closed = true }, done(t) { bar.ended = t }}
    const ctx = {
        console: {log() {}, warn() {}}, setTimeout, clearTimeout, setInterval, clearInterval, performance,
        URL, location: {href: "https://a.com/"},
        requestAnimationFrame: () => 0, cancelAnimationFrame() {}, innerWidth: 800, innerHeight: 600,
        visualViewport: {offsetLeft: 0, offsetTop: 0, scale: 1, width: 800, height: 600},
        window: {
            addEventListener: (type, fn) => { (listeners[type] ||= new Set()).add(fn) },
            removeEventListener: (type, fn) => listeners[type]?.delete(fn),
        },
        MutationObserver: class { observe() {} disconnect() {} },
        document: {createElement: () => { const el = node(); made.push(el); return el }, createTextNode: text => { rows.push(text); return node() }, documentElement: {}},
        chrome: {runtime: {sendMessage: async () => ({}), connect: worker && (({name}) => {
            const on = {}
            const port = {
                name, closed: false, asked: [],
                onMessage: {addListener: fn => { on.message = fn }}, onDisconnect: {addListener: fn => { on.gone = fn }},
                disconnect() { port.closed = true },
                postMessage(m) {
                    port.asked.push(plain(m))
                    Promise.resolve(worker(m, page)).then(reply => reply && on.message({id: m.id, ...reply}))
                },
                tell: m => on.message(m), drop: () => on.gone(),
            }
            ports.push(port)
            return port
        })}},
        autoFlowSelector: {query: s => elements[s] || null, count: s => elements[s] ? 1 : 0},
        autoFlowOverlay: {
            bar: (...args) => { opened.push(args); return bar }, stepText: () => [], stepRow: () => ({line: node(), mark: node(), time: node()}), textButton: node,
            clock: String, t: (key, params) => ctx.autoFlowI18n.t(key, params), reducedMotion: () => true, COLORS: {wait: "amber"}, LIST: {visible: 4},
            scrollToView: el => { el.scrolls = (el.scrolls || 0) + 1 }, pointIn: el => el.point,
        },
    }
    ctx.globalThis = ctx
    vm.createContext(ctx)
    for (const file of ["match.js", "i18n.js", "messages.js", "records-data.js", "script.js"]) vm.runInContext(src(file), ctx)
    // A trusted mouse event on the page.
    const event = (type, x, y) => { for (const fn of listeners[type] || []) fn({type, isTrusted: true, clientX: x, clientY: y}) }
    const page = {ctx, bar, opened, passes, ports, event, listeners, rows, made}
    return page
}
// What the worker does when all goes well: the events reach the page.
const clicks = (m, page) => {
    if (m.op === "move") page.event("pointermove", m.x, m.y)
    if (m.op === "press") page.event("pointerdown", m.x, m.y)
    return {ok: true, fresh: m.op === "attach"}
}
const button = () => ({isConnected: true, getAttribute: () => null, clicks: 0, click() { this.clicks++ },
    point: {x: 20, y: 30}, getBoundingClientRect: () => ({left: 10, top: 20, width: 20, height: 20}), scrollIntoView() {}})
const steps = ["#a", "#missing", "#b"].map((selector, index) =>
    ({action: "click", selector, value: "", delay: 0, source: {url: "https://a.com", id: "f", index}}))
const settings = {stepTimeout: .02}
const plain = v => JSON.parse(JSON.stringify(v))

test("with onStep, a failed step ends the run with its number and reason", async () => {
    const elements = {"#a": button(), "#b": button()}
    const {ctx, bar} = loadPlayer(elements)
    const ran = []
    const result = await ctx.autoFlowRun(steps, {manual: true, settings, onStep: n => ran.push(n)})
    assert.deepEqual(plain(result), {end: "failed", step: 2, reason: 'no element matches "#missing"'})
    assert.deepEqual(ran, [1])
    assert.equal(elements["#b"].clicks, 0)
    assert.equal(bar.closed, true)
    assert.equal(ctx.window.__autoFlowPlaying, false)
})

test("the bar closes at the end with onStep, and stays after the popup's Play", async () => {
    const played = loadPlayer({"#a": button()})
    assert.equal(await played.ctx.autoFlowRun(steps.slice(0, 1), {manual: true, settings, onStep() {}}), "done")
    assert.equal(played.bar.closed, true)
    const byHand = loadPlayer({"#a": button()})
    await byHand.ctx.autoFlowRun(steps.slice(0, 1), {manual: true, settings})
    assert.equal(byHand.bar.closed, undefined)
    assert.equal(byHand.bar.ended, "Auto Flow: played 1 step")
})

test("a failed step pauses a Play and an auto-run the same way, until Stop frees the page", async () => {
    for (const [name, options] of Object.entries({play: TRIGGERS.play, autorun: TRIGGERS.autorun})) {
        const elements = {"#a": button(), "#b": button()}
        const {ctx, bar, opened} = loadPlayer(elements)
        const sent = []
        ctx.chrome.runtime.sendMessage = async m => { sent.push(m.type) }
        const run = ctx.autoFlowRun(steps, {...options, settings})
        assert.equal(await Promise.race([run, new Promise(r => setTimeout(r, 150, "waiting"))]), "waiting", name)
        assert.match(bar.texts.at(-1), /paused: step 2 of 3 failed$/)
        assert.equal(/^Login \(auto-run\)\n/.test(bar.texts.at(-1)), name === "autorun", "only an auto-run says it started by itself")
        assert.equal(typeof opened[0][2], "function", "Pause, and so the layer over the page")
        assert.equal(ctx.window.__autoFlowPlaying, true)
        ctx.autoFlowStop()
        assert.equal(await run, "stopped")
        assert.deepEqual([elements["#a"].clicks, elements["#b"].clicks, bar.closed, ctx.window.__autoFlowPlaying, ctx.autoFlowStop], [1, 0, true, false, null])
        assert.deepEqual(sent, ["play-started", "play-step", "play-failed", "play-ended"], "the panel is locked meanwhile")
    }
})

test("an auto-run's bar: none with nothing to run; it stays at the end; Stop ends the run before its next step", async () => {
    const none = loadPlayer({})
    await none.ctx.autoFlowRun([], {settings})
    assert.equal(none.opened.length, 0)
    const whole = loadPlayer({"#a": button()})
    assert.equal(await whole.ctx.autoFlowRun(steps.slice(0, 1), {...TRIGGERS.autorun, settings}), "done")
    assert.deepEqual([whole.bar.ended, whole.bar.closed], ["Auto Flow: auto-run finished, steps played: 1 of 1", undefined])
    const elements = {"#a": button(), "#b": button()}
    const {ctx, bar, opened} = loadPlayer(elements)
    const run = ctx.autoFlowRun([steps[0], {...steps[2], delay: 2000}], {flows: {f: {name: "Login"}}, settings})
    await new Promise(r => setTimeout(r, 20))
    assert.match(bar.texts.at(-1), /^Login \(auto-run\)\n.*step 2 of 2/)
    opened[0][1]() // Stop, X or Esc
    assert.equal(await run, "stopped")
    assert.deepEqual([elements["#a"].clicks, elements["#b"].clicks, bar.closed, bar.ended], [1, 0, true, undefined])
})

test("once the site moved, the flows that aren't for the new URL are left out", async () => {
    const elements = {"#a": button(), "#b": button()}
    const {ctx, bar} = loadPlayer(elements)
    await ctx.autoFlowRun([steps[0], steps[2]], {settings, applies: step => step.selector !== "#a"})
    assert.deepEqual([elements["#a"].clicks, elements["#b"].clicks, bar.ended], [0, 1, "Auto Flow: auto-run finished, steps played: 1 of 2"])
})

test("every trigger clicks for real: one port for the run, the element's point, closed at the end", async () => {
    for (const [name, options] of Object.entries(TRIGGERS)) {
        const elements = {"#a": button(), "#b": button()}
        const page = loadPlayer(elements, clicks)
        assert.equal(await page.ctx.autoFlowRun([steps[0], steps[2]], {...options, settings}), "done", name)
        assert.deepEqual([elements["#a"].clicks, elements["#b"].clicks], [0, 0], "no simulated click")
        assert.ok(elements["#a"].scrolls && elements["#b"].scrolls, "scrolled to")
        assert.equal(page.ports.length, 1)
        assert.deepEqual(page.ports[0].asked.map(({op, x, y}) => op === "attach" ? op : [op, x, y]),
            ["attach", ["move", 20, 30], ["press", 20, 30], "attach", ["move", 20, 30], ["press", 20, 30]])
        assert.deepEqual([page.ports[0].closed, page.passes.at(-1), page.ctx.autoFlowClick.last], [true, false, true])
        assert.deepEqual(page.rows, [], "nothing to say under the rows")
        assert.deepEqual(Object.values(page.listeners).map(l => l.size), [0, 0, 0])
    }
})

test("a pinch zoom moves the point to where the page is drawn", async () => {
    const page = loadPlayer({"#a": button()}, (m, p) => clicks(m.op === "attach" ? m : {op: m.op, x: 20, y: 30}, p))
    Object.assign(page.ctx.visualViewport, {offsetLeft: 10, offsetTop: 20, scale: 2})
    await page.ctx.autoFlowRun(steps.slice(0, 1), {manual: true, settings})
    assert.deepEqual(page.ports[0].asked.slice(1).map(m => [m.x, m.y]), [[20, 20], [20, 20]])
})

test("without a real click, every trigger uses one simulated click, and the row says why", async () => {
    const cases = {
        "didn't allow": m => m.op === "attach" ? {error: "refused", unsent: true} : assert.fail(),
        "covers the element": clicks,
        "isn't in view": () => assert.fail(),
        "didn't allow the real": (m, p) => m.op === "press" ? {error: "refused", unsent: true} : clicks(m, p),
        "covers the element, or": (m, p) => m.op === "move" ? (p.event("pointermove", 400, 400), {ok: true}) : clicks(m, p), // landed elsewhere
    }
    for (const [why, worker] of Object.entries(cases)) for (const [name, options] of Object.entries(TRIGGERS)) {
        const element = button()
        const page = loadPlayer({"#a": element}, worker)
        if (why === "covers the element") element.point = null
        if (why === "isn't in view") page.ctx.document.hidden = true
        assert.equal(await page.ctx.autoFlowRun(steps.slice(0, 1), {...options, settings}), "done", name)
        assert.equal(element.clicks, 1, why)
        assert.equal(page.rows.length, 1)
        assert.ok(page.rows[0].startsWith("Simulated click: ") && page.rows[0].includes(why), page.rows[0])
    }
})

test("no answer: to the move, it falls back; to the press, it never clicks again", async () => {
    const silent = op => (m, p) => m.op === op ? null : clicks(m, p)
    const moved = button(), pressed = button(), seen = button()
    const [a, b, c] = [loadPlayer({"#a": moved}, silent("move")), loadPlayer({"#a": pressed}, silent("press")),
        loadPlayer({"#a": seen}, (m, p) => { const reply = clicks(m, p); return m.op === "press" ? null : reply })]
    await Promise.all([a, b, c].map(page => page.ctx.autoFlowRun(steps.slice(0, 1), {manual: true, settings})))
    assert.deepEqual([moved.clicks, pressed.clicks, seen.clicks], [1, 0, 0])
    assert.match(a.rows[0], /didn't answer/)
    assert.match(b.rows[0], /didn't confirm/)
    assert.deepEqual(c.rows, [], "the page saw the press")
})

test("after a Cancel the rest of the run is simulated; the next run tries again", async () => {
    const elements = {"#a": button(), "#b": button()}
    let canceled = false
    const page = loadPlayer(elements, (m, p) => {
        if (canceled || m.op !== "move") return clicks(m, p)
        canceled = true
        p.ports[0].tell({canceled: true})
        p.ports[0].drop()
    })
    await page.ctx.autoFlowRun([steps[0], steps[2]], {manual: true, settings})
    assert.deepEqual([elements["#a"].clicks, elements["#b"].clicks, page.ports.length], [1, 1, 1])
    assert.ok(page.rows.length === 2 && page.rows.every(row => /canceled/.test(row)))
    await page.ctx.autoFlowRun(steps.slice(0, 1), {manual: true, settings})
    assert.deepEqual([elements["#a"].clicks, page.ports.length], [1, 2])
})

test("stopped while the real click was being prepared, nothing is clicked", async () => {
    const element = button()
    const page = loadPlayer({"#a": element}, (m, p) => { if (m.op === "move") p.ctx.autoFlowStop(); return clicks(m, p) })
    assert.equal(await page.ctx.autoFlowRun(steps.slice(0, 1), {manual: true, settings}), "stopped")
    assert.deepEqual([element.clicks, page.ports[0].asked.some(m => m.op === "press"), page.ports[0].closed], [0, false, true])
})

test("each flow of an auto-run has its own count and limit; one at its limit isn't played, the others are", async () => {
    const elements = {"#a": button(), "#b": button()}
    const counts = {f: 2, "https://a.com\n0": 2}, calls = []
    const {ctx, bar} = loadPlayer(elements)
    const attempts = {count: k => counts[k] ?? 0, acted: (k, first) => calls.push([k, first]), reset: k => calls.push([k, "reset"])}
    const step = (selector, id, index = 0) => ({action: "click", selector, value: "", delay: 0, source: {url: "https://a.com", id, index}})
    const flows = {f: {name: "One", maxAttempts: 2}, "https://a.com\n0": {name: "Old"}}
    const load = only => ctx.autoFlowRun(only, {flows, attempts, settings: {...settings, maxAttempts: 3}})
    await load([step("#a", "f"), step("#a", "f", 1), step("#b", "0"), step("#b", "0", 1)])
    assert.deepEqual([elements["#a"].clicks, elements["#b"].clicks], [0, 2])
    assert.equal(bar.ended, "Auto Flow: auto-run finished, steps played: 2 of 4\nOne: stopped after 2 attempts in a row. Reload the page to try again.")
    assert.deepEqual(calls, [["https://a.com\n0", true], ["https://a.com\n0", false]], "told before each action; the first one counts")
    counts["https://a.com\n0"] = 3
    await load([step("#a", "f"), step("#b", "0")])
    assert.equal(elements["#b"].clicks, 2)
    assert.match(bar.ended, /^One: .* 2 .*\nOld: .* 3 /)
    // A flow that fails before it did anything starts over, and the pause is no attempt.
    calls.length = 0
    const failing = load([step("#missing", "g"), step("#a", "h")])
    await new Promise(r => setTimeout(r, 100))
    ctx.autoFlowStop()
    assert.equal(await failing, "stopped")
    assert.deepEqual(calls, [["g", "reset"]], "and it holds the next flow")
    // Played by hand it never counts.
    calls.length = 0
    await ctx.autoFlowRun([step("#a", "f")], {manual: true, attempts, settings, onStep() {}})
    assert.deepEqual([calls, elements["#a"].clicks], [[], 1])
})

test("a value still encrypted never reaches the page", async () => {
    const {ctx} = loadPlayer({"#a": button()})
    const ran = []
    await ctx.autoFlowRun([{...steps[0], action: "fill", value: "enc:v2:K:i:d"}], {manual: true, settings, onStep: n => ran.push(n)})
    assert.deepEqual(ran, [])
})

test("the playing step's outline: waits for its element, moves on in one box, fades, and stays off once closed", async () => {
    const root = {children: [], append(el) { this.children.push(el); el.isConnected = true }}
    const frames = new Map()
    let id = 0
    const ctx = {
        setTimeout, clearTimeout, performance, innerWidth: 100, innerHeight: 100, matchMedia: () => ({matches: false}),
        requestAnimationFrame: f => { frames.set(++id, f); return id }, cancelAnimationFrame: i => frames.delete(i),
        document: {documentElement: root, createElement: () => ({style: {}, dataset: {}, isConnected: false,
            remove() { this.isConnected = false; root.children = root.children.filter(c => c !== this) }})},
    }
    ctx.globalThis = ctx
    vm.createContext(ctx)
    vm.runInContext(src("overlay.js"), ctx)
    const frame = () => { const all = [...frames.values()]; frames.clear(); all.forEach(f => f()) }
    const element = top => ({isConnected: true, scrolls: 0, scrollIntoView() { this.scrolls++ },
        getBoundingClientRect() { return {top, left: 0, width: 10, height: 10, right: 10, bottom: top + 10} }})
    const pause = ms => new Promise(r => setTimeout(r, ms))
    const a = element(5), b = element(500)
    let found = null
    const mark = ctx.autoFlowOverlay.marker()
    mark.show(() => found)
    assert.equal(root.children.length, 0, "not there yet")
    found = a
    await pause(110)
    frame()
    assert.equal(root.children[0].style.top, "5px")
    mark.fade()
    mark.show(() => b)
    assert.deepEqual([root.children.length, root.children[0].style.top, root.children[0].style.opacity, b.scrolls], [1, "500px", "1", 1])
    await pause(450)
    frame()
    assert.equal(root.children.length, 1, "the first step's fade doesn't end the second's outline")
    b.isConnected = false
    frame()
    assert.equal(root.children.length, 0, "gone with its element")
    mark.show(() => a)
    mark.fade()
    await pause(450)
    assert.deepEqual([root.children.length, frames.size], [0, 0], "faded, nothing left running")
    // A hovered row's element takes the outline's place; the step's comes back when the mouse leaves.
    const box = () => root.children.map(c => c.style.top)
    b.scrolls = 0
    mark.show(() => a)
    mark.hover(() => b)
    assert.deepEqual([box(), b.scrolls], [["5px"], 0], "the hovered one isn't in the page")
    b.isConnected = true
    mark.hover(() => b)
    assert.deepEqual([box(), b.scrolls], [["500px"], 0], "no scroll while a run goes on")
    mark.hover(() => b, true)
    assert.equal(b.scrolls, 1)
    mark.hover(() => null, true)
    assert.deepEqual(box(), ["5px"])
    mark.hover(() => b)
    mark.fade()
    await pause(450)
    frame()
    assert.deepEqual(box(), ["500px"], "the step's fade leaves it")
    mark.hover(null)
    assert.deepEqual([box(), frames.size], [[], 0])
    mark.hover(() => b)
    mark.show(() => a)
    mark.close()
    mark.hover(() => b)
    mark.show(() => a)
    assert.deepEqual([root.children.length, frames.size], [0, 0])
})

test("a step's line has its selector in bold, as text, in every language", () => {
    const ctx = {document: {createElement: tag => ({tag})}}
    ctx.globalThis = ctx
    vm.createContext(ctx)
    for (const file of ["i18n.js", "messages.js", "overlay.js"]) vm.runInContext(src(file), ctx)
    const {autoFlowI18n: i18n, autoFlowOverlay: overlay} = ctx
    const selector = 'a[title="<i>{n} $&"]'
    assert.equal(i18n.languages().length, 12)
    for (const {code} of i18n.languages()) for (const [action, key] of [["click", "onpage.stepClick"], ["fill", "onpage.stepFill"]]) {
        i18n.use(code)
        const [before, bold, after] = overlay.stepText(action, 2, selector)
        assert.deepEqual([bold.tag, bold.textContent], ["b", selector], code)
        assert.equal(before + selector + after, i18n.t(key, {n: 2, selector}), code)
    }
})

test("the row under the mouse outlines its element; a row sliding under a still mouse doesn't, until the run is over", async () => {
    const elements = {"#a": button(), "#b": button()}
    const {ctx, bar, made} = loadPlayer(elements)
    const run = ctx.autoFlowRun([steps[0], {...steps[2], delay: 60}], {manual: true, settings})
    const [a, b] = made.filter(el => el.on.mousemove)
    const view = made.find(el => el.on.mouseleave)
    a.on.mousemove()
    a.on.mousemove()
    b.on.mouseenter()
    assert.deepEqual(bar.hovers, [elements["#a"]])
    b.on.mousemove()
    view.on.mouseleave()
    assert.deepEqual(bar.hovers.slice(1), [elements["#b"], null])
    assert.equal(await run, "done")
    a.on.mouseenter()
    assert.equal(bar.hovers.at(-1), elements["#a"])
})

test("a click's point: inside the element as it is seen, through shadow roots, and never under something else", () => {
    const ctx = {visualViewport: {offsetLeft: 0, offsetTop: 0, width: 100, height: 100}, document: {}}
    ctx.globalThis = ctx
    vm.createContext(ctx)
    vm.runInContext(src("overlay.js"), ctx)
    const {pointIn} = ctx.autoFlowOverlay
    const rect = (left, top, right, bottom) => ({left, top, right, bottom})
    const el = {getClientRects: () => [rect(0, 0, 0, 0), rect(80, 10, 140, 30)]}
    const inner = {parentNode: el}, cover = {}
    ctx.document.elementFromPoint = () => inner
    assert.deepEqual(plain(pointIn(el)), {x: 90, y: 20}, "the part in view")
    ctx.document.elementFromPoint = x => x > 86 ? cover : inner
    assert.deepEqual(plain(pointIn(el)), {x: 85, y: 20}, "another point when the middle is covered")
    ctx.document.elementFromPoint = () => cover
    assert.equal(pointIn(el), null)
    const root = {}, host = {shadowRoot: root}
    const deep = {getRootNode: () => root, parentNode: el}
    Object.assign(root, {host, elementFromPoint: () => deep})
    ctx.document.elementFromPoint = () => host
    assert.ok(pointIn(el), "in a shadow root")
    assert.equal(pointIn({getClientRects: () => [rect(0, 200, 50, 220)]}), null, "out of view")
})

// What a run does about other pages. answers: the worker's, by message type; sent: every message it got.
function following(elements, answers = {}) {
    const page = loadPlayer(elements)
    const sent = []
    page.ctx.chrome.runtime.sendMessage = async m => { sent.push(plain(m)); return answers[m.type] }
    return {...page, sent, types: () => sent.map(m => m.type)}
}
const loose = (selector, id = "f", index = 0, more) => ({action: "click", selector, value: "", delay: 0, source: {url: "https://a.com", id, index}, ...more})

test("going on after a load, the steps done aren't run again, and the worker knows each step before it acts", async () => {
    const elements = {"#a": button(), "#b": button()}
    const {ctx, sent, bar} = following(elements)
    let told
    elements["#b"].click = function () { told = sent.filter(m => m.type === "play-step").length; this.clicks++ }
    await ctx.autoFlowRun([loose("#a"), loose("#b", "f", 1)], {manual: true, settings, done: 1})
    assert.deepEqual([elements["#a"].clicks, elements["#b"].clicks, told], [0, 1, 1])
    assert.equal(bar.ended, "Auto Flow: played 2 steps")
})

test("a linked flow's end waits for its page: there by itself it goes on, another address pauses with the error", async () => {
    const flows = {f: {name: "A", next: "https://a.com/b"}}
    const there = following({"#a": button(), "#b": button()})
    const run = there.ctx.autoFlowRun([loose("#a"), loose("#b", "g")], {manual: true, settings: {stepTimeout: 2}, flows})
    await new Promise(r => setTimeout(r, 50))
    there.ctx.location.href = "https://a.com/b?x=1"
    assert.equal(await run, "left")
    assert.deepEqual([there.types().at(-1), there.types().includes("play-ended"), there.bar.closed], ["play-arrived", false, true])

    const wrong = following({}, {"tab-loading": false})
    wrong.ctx.location.href = "https://a.com/c"
    const waiting = wrong.ctx.autoFlowRun([], {manual: true, settings, next: "https://a.com/b"})
    await new Promise(r => setTimeout(r, 250))
    assert.match(wrong.bar.texts.at(-1), /paused: expected https:\/\/a\.com\/b, opened https:\/\/a\.com\/c$/)
    wrong.ctx.autoFlowStop()
    assert.equal(await waiting, "stopped")
    assert.deepEqual(wrong.types().filter(t => t !== "tab-loading"), ["play-started", "play-failed", "play-ended"])
    const agent = following({}, {"tab-loading": false})
    const result = await agent.ctx.autoFlowRun([], {manual: true, settings, next: "https://a.com/b", done: 2, onStep() {}})
    assert.deepEqual(plain(result), {end: "failed", step: 3, reason: "expected https://a.com/b, opened https://a.com"})
})

test("the page going away ends the player without a word, and nothing more runs in it", async () => {
    const elements = {"#a": button(), "#b": button()}
    const {ctx, listeners, types} = following(elements)
    const run = ctx.autoFlowRun([loose("#a"), {...loose("#b", "f", 1), delay: 60}], {manual: true, settings})
    await new Promise(r => setTimeout(r, 20))
    for (const fn of listeners.pagehide) fn()
    assert.equal(await run, "left")
    await new Promise(r => setTimeout(r, 80))
    assert.deepEqual([elements["#b"].clicks, types()], [0, ["play-started", "play-step"]])
})

test("a redirect step: a bad address never reaches the worker; a page that doesn't open pauses", async () => {
    for (const address of ["javascript:alert(1)", "data:text/html,x", "file:///etc/hosts", "//evil.com/x", "#go"]) {
        const {ctx, types} = following({})
        const result = await ctx.autoFlowRun([loose(address, "f", 0, {action: "redirect"})], {manual: true, settings, onStep() {}})
        assert.deepEqual([result.end, types().includes("play-redirect")], ["failed", false], address)
    }
    const stuck = following({}, {"play-redirect": {ok: true}, "tab-loading": false})
    const result = await stuck.ctx.autoFlowRun([loose("/b", "f", 0, {action: "redirect"})], {manual: true, settings, onStep() {}})
    assert.deepEqual([result.step, result.reason], [1, "the page https://a.com/b didn't open"])
    const moved = following({}, {"play-redirect": {moved: true}})
    assert.equal(await moved.ctx.autoFlowRun([loose("/b", "f", 0, {action: "redirect"}), loose("#a", "f", 1)], {manual: true, settings}), "left")
    assert.equal(moved.types().includes("play-ended"), false)
})

test("the limit also stops a Play that came back to the same flow through other pages", async () => {
    const elements = {"#a": button()}
    const {ctx} = following(elements)
    const run = count => ctx.autoFlowRun([loose("#a")], {manual: true, settings: {...settings, maxAttempts: 3}, flows: {f: {name: "A"}}, counts: {f: count}, onStep() {}})
    assert.equal(await run(2), "done")
    const stopped = await run(3)
    assert.deepEqual([stopped.end, elements["#a"].clicks], ["failed", 1])
    assert.match(stopped.reason, /^A: stopped after 3 attempts/)
})
