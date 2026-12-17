// The recorder across a reload (src/recorder.js), loaded in vm over a stubbed page: what it keeps, what it
// sends and what it leaves behind. Usage: node --test test/recorder.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const src = fs.readFileSync(new URL("../src/recorder.js", import.meta.url), "utf8")
const plain = v => JSON.parse(JSON.stringify(v))
const settle = () => new Promise(r => setTimeout(r, 5))
const flow = {url: "https://a.com", id: "f", name: "F", created: 1, disabled: false}
const before = [{action: "fill", selector: "#n", delay: 100}, {action: "click", selector: "#reload", delay: 300}]

// saved: how many steps the flow has. Its saves wait for release() when hold is set.
function page({saved = 0, hold = false} = {}) {
    const listeners = {}, sent = [], edits = [], rows = [], bars = []
    let now = 5000, release = () => {}
    const held = hold ? new Promise(r => { release = r }) : null
    class Element {}
    class ShadowRoot {}
    const ctx = {
        Element, ShadowRoot,
        addEventListener: (type, fn) => (listeners[type] ||= new Set()).add(fn),
        removeEventListener: (type, fn) => listeners[type]?.delete(fn),
        performance: {now: () => now},
        document: {activeElement: null, body: {matches: () => false, localName: "body"}, createElement: () => ({style: {}, append() {}})},
        chrome: {runtime: {sendMessage: async m => { sent.push(plain(m)) }}},
        store: {editSteps: async (_, edit) => {
            edits.push(plain(edit))
            await held
            return {count: edit.clear ? saved = 0 : ++saved}
        }},
        autoFlowI18n: {use() {}},
        autoFlowSelector: {
            unique: () => true, selectorFor: el => el.selector, eventTarget: e => e.target, controlFor: el => ({el}),
        },
        autoFlowOverlay: {
            COLORS: {}, LIST: {}, t: (key, params) => [key, params?.count ?? params?.n].join(" "),
            stepRow: (text, delay) => { rows.push([text, delay]); return {line: {style: {}}, text: {}} },
            bar: (_, onStop) => {
                const bar = {open: true, text: "", onStop, bar: {contains: () => false, append() {}}, set: text => { bar.text = text }, close: () => { bar.open = false }, done() {}}
                bars.push(bar)
                return bar
            },
        },
    }
    ctx.window = ctx
    vm.createContext(ctx)
    const fire = (type, event = {}) => { for (const fn of [...listeners[type] || []]) fn(event) }
    return {
        ctx, sent, edits, rows, bars, release: () => release(), fire,
        record: target => { ctx.__autoFlowRecordTarget = {flow, language: "en", ...target}; vm.runInContext(src, ctx) },
        click: (selector, at) => {
            now = at
            fire("click", {isTrusted: true, composedPath: () => [], target: Object.assign(new Element(), {selector, localName: "button", matches: () => false})})
        },
        listening: () => Object.values(listeners).reduce((n, set) => n + set.size, 0),
    }
}

test("a recording starts by clearing the flow and tells the worker what brings it back", async () => {
    const p = page({saved: 2})
    p.record({clear: true, firstDelay: 700})
    p.click("#a", 9000)
    await settle()
    assert.deepEqual(p.sent, [{type: "play-started", which: "record", recording: {flow, language: "en"}}])
    assert.deepEqual(p.edits.map(e => e.clear || [e.step.selector, e.step.delay]), [true, ["#a", 700]])
})

test("back after a reload, it shows the steps so far, clears nothing and counts the first delay from its start", async () => {
    const p = page({saved: 2})
    p.record({steps: before})
    assert.deepEqual(p.rows, [["✓ onpage.stepFill 1", 100], ["✓ onpage.stepClick 2", 300]])
    assert.equal(p.bars[0].text, "onpage.recording 2")
    assert.deepEqual([p.sent, p.edits], [[], []])
    p.click("#b", 6240) // it started at 5000
    p.click("#c", 6250)
    await settle()
    assert.deepEqual(p.edits.map(e => [e.step.selector, e.step.delay]), [["#b", 1200], ["#c", 100]])
    assert.equal(p.bars[0].text, "onpage.recording 4")
    p.record({steps: before})
    assert.equal(p.bars.length, 1, "only one at a time")
})

test("a step is sent at once, even while the one before is being saved", async () => {
    const p = page({hold: true})
    p.record({})
    p.click("#a", 6000)
    p.click("#reload", 6500)
    assert.deepEqual(p.edits.map(e => e.step.selector), ["#a", "#reload"])
    p.release()
    await settle()
    assert.deepEqual(p.rows.map(([text]) => text), ["✓ onpage.stepClick 1", "✓ onpage.stepClick 2"])
})

test("Stop says first that a reload must not bring it back, then that it is over", async () => {
    const p = page({hold: true})
    p.record({})
    p.click("#a", 6000)
    p.ctx.autoFlowStop()
    assert.deepEqual(p.sent.slice(1), [{type: "play-started", which: "record"}])
    p.release()
    await settle()
    assert.deepEqual(p.sent.at(-1), {type: "play-ended"})
    assert.deepEqual([p.bars[0].open, p.ctx.__autoFlowRecording, p.listening()], [false, false, 0])
})

test("a page left leaves no recorder or bar behind, should Chrome show it again as it was", async () => {
    const p = page({saved: 2})
    p.record({steps: before})
    p.fire("pagehide")
    assert.deepEqual([p.bars[0].open, p.ctx.__autoFlowRecording, p.ctx.autoFlowStop, p.listening()], [false, false, null, 0])
    assert.deepEqual(p.sent, [], "the recording isn't over")
    p.record({steps: before})
    assert.equal(p.bars[1].open, true, "the worker can bring it back there")

    const stopping = page({hold: true})
    stopping.record({})
    stopping.click("#a", 6000)
    stopping.ctx.autoFlowStop()
    stopping.fire("pagehide")
    stopping.release()
    await settle()
    assert.equal(stopping.sent.some(m => m.type === "play-ended"), false, "a late end could be taken for the next recording's")
})
