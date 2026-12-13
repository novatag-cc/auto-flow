// How a manual run ends on a failed step (src/script.js), loaded in vm over a stubbed page: with
// onStep it returns the step and the reason; without it (the popup's Play) it waits for the user.
// Usage: node --test test/player.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const src = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")
const node = () => ({style: {}, append() {}, replaceChildren() {}, offsetTop: 0, offsetHeight: 22, textContent: ""})

// elements: what the page has, by selector.
function loadPlayer(elements) {
    const bar = {bar: node(), texts: [], set: t => bar.texts.push(t), setTip() {}, setPaused() {}, close() { bar.closed = true }, done(t) { bar.ended = t }}
    const ctx = {
        console: {log() {}, warn() {}}, setTimeout, clearTimeout, setInterval, clearInterval, performance,
        requestAnimationFrame: () => 0, cancelAnimationFrame() {}, window: {},
        MutationObserver: class { observe() {} disconnect() {} },
        document: {createElement: node, createTextNode: node, documentElement: {}},
        chrome: {runtime: {sendMessage: async () => ({})}},
        autoFlowSelector: {query: s => elements[s] || null, count: s => elements[s] ? 1 : 0},
        autoFlowOverlay: {
            bar: () => bar, stepRow: () => ({line: node(), mark: node(), time: node()}), textButton: node,
            clock: String, t: (key, params) => ctx.autoFlowI18n.t(key, params), reducedMotion: () => true, COLORS: {}, LIST: {visible: 4},
        },
    }
    ctx.globalThis = ctx
    vm.createContext(ctx)
    for (const file of ["i18n.js", "messages.js", "records-data.js", "script.js"]) vm.runInContext(src(file), ctx)
    return {ctx, bar}
}
const button = () => ({isConnected: true, getAttribute: () => null, clicks: 0, click() { this.clicks++ }})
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

test("without it, a failed step still waits for the user, and an auto-run still skips it", async () => {
    const {ctx, bar} = loadPlayer({"#a": button(), "#b": button()})
    const run = ctx.autoFlowRun(steps, {manual: true, settings})
    assert.equal(await Promise.race([run, new Promise(r => setTimeout(r, 150, "waiting"))]), "waiting")
    ctx.autoFlowStop()
    assert.equal(await run, "stopped")
    assert.equal(bar.closed, true)

    const elements = {"#a": button(), "#b": button()}
    const auto = loadPlayer(elements).ctx
    auto.sessionStorage = {getItem: () => null, setItem() {}, removeItem() {}}
    assert.equal(await auto.autoFlowRun(steps, {settings}), "done")
    assert.equal(elements["#b"].clicks, 1)
})

test("a value still encrypted never reaches the page", async () => {
    const {ctx} = loadPlayer({"#a": button()})
    const ran = []
    await ctx.autoFlowRun([{...steps[0], action: "fill", value: "enc:v2:K:i:d"}], {manual: true, settings, onStep: n => ran.push(n)})
    assert.deepEqual(ran, [])
})
