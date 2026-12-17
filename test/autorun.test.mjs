// When auto-run starts (src/autorun.js): on load and on a URL change without one, loaded in vm over
// a stubbed page. Usage: node --test test/autorun.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const settle = () => new Promise(r => setTimeout(r, 5))
const src = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")
const plain = v => JSON.parse(JSON.stringify(v))

// flows: the flow ids the worker answers, by URL.
// kept: the tab's sessionStorage.  reloaded: how the page was opened.  act: what a run does, given the attempts.
// play: the run itself, for one that lasts.
async function load(flows, url, {kept = {}, reloaded = false, act = () => {}, play, recording} = {}) {
    const runs = []
    const listeners = {}
    const ctx = {
        window: {}, addEventListener: (type, fn) => { listeners[type] = fn }, location: {href: url},
        navigation: {addEventListener: (type, fn) => { listeners[type] = fn }},
        performance: {now: () => 0, getEntriesByType: () => [{type: reloaded ? "reload" : "navigate"}]},
        sessionStorage: {getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = String(v) }, removeItem: k => { delete kept[k] }},
        chrome: {runtime: {sendMessage: async m => ({held: recording?.(m.url), steps: (flows[m.url] || []).map(id => ({source: {url: "u", id}}))})}},
        autoFlowRun: async (steps, options) => { runs.push(steps.map(s => s.source.id).join()); act(options.attempts); await play?.(steps, options, ctx) },
    }
    vm.createContext(ctx)
    for (const file of ["records-data.js", "autorun.js"]) vm.runInContext(src(file), ctx)
    await settle()
    const navigate = (userInitiated, sameDocument = false) => listeners.navigate({userInitiated, destination: {sameDocument}})
    const input = (type, own = false, isTrusted = true) => listeners[type]({type, own, isTrusted})
    return {ctx, runs, navigate, input, go: async (...urls) => { for (const u of urls) { ctx.location.href = u; listeners.currententrychange() } await settle() }}
}

test("runs on load, and on a URL change without a load", async () => {
    const {runs, go} = await load({"/": ["home"], "/login": ["login"]}, "/")
    assert.deepEqual(runs, ["home"])
    await go("/login")
    await go("/login") // the same URL again
    assert.deepEqual(runs, ["home", "login"])
    await go("/out")
    await go("/login")
    assert.deepEqual(runs, ["home", "login", "login"])
})

test("a flow covering both URLs doesn't run again", async () => {
    const {runs, go} = await load({"/a": ["all"], "/b": ["all", "b"]}, "/a")
    await go("/b")
    assert.deepEqual(runs, ["all", "b"])
})

test("a URL only passed through runs nothing", async () => {
    const {runs, go} = await load({"/x": ["x", "all"], "/y": ["all"]}, "/")
    await go("/x", "/y")
    assert.deepEqual(runs, ["all"])
})

test("nothing starts while a flow is played or recorded", async () => {
    const {ctx, runs, go} = await load({"/b": ["b"]}, "/a")
    ctx.window.__autoFlowPlaying = true
    await go("/b")
    assert.deepEqual(runs, [])
})

test("nothing starts where a recording is coming back after a reload, nor after its Stop, until the next load", async () => {
    let on = true
    const {runs, go} = await load({"/a": ["all"], "/a/b": ["all", "b"]}, "/a", {recording: () => on || undefined})
    assert.deepEqual(runs, [])
    on = false // stopped
    await go("/a/b")
    assert.deepEqual(runs, ["b"], "the flow of the page it was recorded on doesn't count as new")
})

test("the mark goes to the next document only when a flow made the page navigate, and is used once", async () => {
    const KEY = "__autoFlowRuns"
    const kept = {[KEY]: "3", theirs: "x"} // the site's count of 1.6.8: ignored
    let count
    const act = attempts => { count = attempts.count("a"); attempts.acted("a", true, Date.now()) }
    const open = reloaded => load({"/": ["a"]}, "/", {kept, reloaded, act})
    let page = await open(false)
    assert.deepEqual([count, KEY in kept], [0, false])
    page.navigate(false, true)
    assert.equal(KEY in kept, false, "the same document keeps its own count")
    page.navigate(false)
    assert.deepEqual(JSON.parse(kept[KEY]).counts, {a: 1})
    page = await open(true)
    assert.deepEqual([count, KEY in kept], [1, false])
    page.navigate(false)
    page.navigate(true)
    assert.equal(KEY in kept, false, "the user went elsewhere instead")
    kept[KEY] = "{broken"
    await open(true)
    assert.equal(count, 0)
    await open(true) // the flow acted without a navigation (it opened a menu), then F5
    assert.equal(count, 0)
    assert.equal(kept.theirs, "x")
})

test("a step's real click: the navigation after it is the flow's, unless the user did something since", async () => {
    const KEY = "__autoFlowRuns"
    const kept = {}
    const open = async () => {
        const page = await load({"/": ["a"]}, "/", {kept, act: attempts => attempts.acted("a", true, Date.now())})
        page.ctx.autoFlowClick = {own: e => e.own, last: true} // script.js, as it presses
        return page
    }
    // Chrome says userInitiated for a trusted click on a link or a form: the loop still adds up.
    for (const n of [1, 2, 3]) {
        const page = await open()
        page.input("pointerdown", true)
        page.navigate(true)
        assert.equal(JSON.parse(kept[KEY]).counts.a, n)
    }
    for (const type of ["pointerdown", "keydown"]) {
        const page = await open()
        page.input("pointerdown", true)
        page.input(type, false, false)
        assert.equal(page.ctx.autoFlowClick.last, true, "an event the page made up says nothing")
        page.input(type)
        page.navigate(true)
        assert.equal(KEY in kept, false, "the user's " + type)
    }
})

// A run that lasts until it is stopped; f is at the flow whose step it is.
const lasting = (at = 0) => (steps, {applies}, ctx) => new Promise(resolve => {
    for (const step of steps.slice(0, at + 1)) applies(step)
    ctx.autoFlowStop = resolve
})

test("the site moving ends the run going on or paused, and the new URL's flows play", async () => {
    const {runs, go} = await load({"/a": ["a", "both"], "/b": ["b", "both"]}, "/a", {play: lasting()})
    assert.deepEqual(runs, ["a,both"])
    await go("/b")
    assert.deepEqual(runs, ["a,both", "b,both"], "with the flow for both that it didn't get to")
})

test("a flow that is for the new URL too goes on, and holds that URL's flows; the old URL's are left out", async () => {
    let finish, left
    const {runs, go} = await load({"/a": ["all", "a"], "/b": ["all", "b"]}, "/a", {play: async (steps, {applies}) => {
        if (steps.length < 2) return
        applies(steps[0])
        await new Promise(r => { finish = r })
        left = steps[1] && applies(steps[1])
    }})
    await go("/b")
    assert.deepEqual(runs, ["all,a"])
    finish()
    await settle()
    assert.deepEqual([left, runs], [false, ["all,a", "b"]])
})

// The rule itself (attemptsTracker in records-data.js), with a clock of its own.
const rules = {}
vm.createContext(rules)
vm.runInContext(src("records-data.js"), rules)
// One document: opened at start from what the last one left; each key acts once, then the page leaves after ms.
const visit = (mark, start, {reloaded = true, acts = ["f"], after = 1000, byUser = false} = {}) => {
    const doc = rules.attemptsTracker(mark, {started: start, reloaded, now: start + 500})
    const counts = acts.map(key => doc.count(key))
    for (const key of acts) doc.acted(key, true, start + 1000)
    return {doc, counts, mark: doc.navigated(byUser, start + 1000 + after)}
}

test("only loads a flow caused count, and they add up until one that it didn't", () => {
    let last = visit(null, 0)
    for (const seen of [1, 2, 3]) {
        last = visit(last.mark, last.mark.at + 5)
        assert.deepEqual(last.counts, [seen])
    }
    assert.deepEqual(visit(null, 60000).counts, [0], "F5 and the address bar leave no mark")
    assert.equal(visit(last.mark, last.mark.at + 5, {byUser: true}).mark, null, "a click of the user")
    assert.equal(visit(last.mark, last.mark.at + 5, {after: 10001}).mark, null, "too long after the flow acted")
})

test("a mark whose navigation didn't happen is ignored, but a short way back from another site counts", () => {
    const {mark} = visit(null, 0) // e.g. the click started a download
    assert.deepEqual(visit(mark, mark.at + 5000).counts, [0], "then F5")
    assert.deepEqual(visit(mark, mark.at + 5000, {reloaded: false}).counts, [1])
    assert.deepEqual(visit(mark, mark.at + 11000, {reloaded: false}).counts, [0])
    for (const bad of [3, "x", {at: "x"}, {at: 60000, counts: {f: "x"}}]) assert.deepEqual(visit(bad, 60000).counts, [0])
})

test("flows count apart, and none is forgotten while the series goes on", () => {
    const both = visit(null, 0, {acts: ["f", "g"]}).mark
    const one = visit(both, both.at, {acts: ["g"]}).mark
    assert.deepEqual(plain(one.counts), {f: 1, g: 2})
    // A page in between, which moves on by itself, adds nothing and loses nothing.
    const wait = visit(one, one.at, {acts: []}).mark
    assert.deepEqual(plain(wait.counts), {f: 1, g: 2})
    const {doc} = visit(wait, wait.at, {acts: []})
    doc.reset("f")
    assert.deepEqual([doc.count("f"), doc.count("g")], [0, 2])
})

test("without a load: two flows sending each other back and forth reach the limit; the user moving on resets", () => {
    const doc = rules.attemptsTracker(null, {started: 0, reloaded: false, now: 0})
    let at = 1000
    for (let i = 0; i < 3; i++) for (const key of ["f", "g"]) {
        doc.acted(key, true, at)
        doc.acted(key, false, at + 10) // a second step of the same run
        doc.navigated(false, at + 20)
        doc.navigated(false, at + 30) // the site rewrites the URL again
        at += 1000
    }
    assert.deepEqual([doc.count("f"), doc.count("g")], [3, 3])
    doc.navigated(true, at)
    assert.deepEqual([doc.count("f"), doc.count("g")], [0, 0])
    doc.acted("f", true, at)
    doc.navigated(false, at + 1)
    doc.navigated(false, at + 20000)
    assert.equal(doc.count("f"), 0, "a later move no flow caused")
})
