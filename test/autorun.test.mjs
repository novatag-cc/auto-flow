// When auto-run starts (src/autorun.js): on load and on a URL change without one, loaded in vm over
// a stubbed page. Usage: node --test test/autorun.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const settle = () => new Promise(r => setTimeout(r, 5))

// flows: the flow ids the worker answers, by URL.
async function load(flows, url) {
    const runs = []
    let changed
    const ctx = {
        window: {}, location: {href: url},
        navigation: {addEventListener: (type, fn) => { changed = fn }},
        chrome: {runtime: {sendMessage: async m => ({steps: (flows[m.url] || []).map(id => ({source: {url: "u", id}}))})}},
        autoFlowRun: async steps => { runs.push(steps.map(s => s.source.id).join()) },
    }
    vm.createContext(ctx)
    vm.runInContext(fs.readFileSync(new URL("../src/autorun.js", import.meta.url), "utf8"), ctx)
    await settle()
    return {ctx, runs, go: async (...urls) => { for (const u of urls) { ctx.location.href = u; changed() } await settle() }}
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
