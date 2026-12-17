// Checks the record transforms (src/records-data.js) and the storage wrapper's
// fallback rules (src/store.js) with stubbed chrome APIs. Usage: node test/records.test.mjs
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const src = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")
const plain = v => JSON.parse(JSON.stringify(v)) // vm objects come from another realm

// records-data.js
const r = vm.createContext({URL, crypto})
vm.runInContext(src("match.js"), r)
vm.runInContext(src("records-data.js"), r)
// The ";" keeps TypeScript from reading "(…)" and the block below as an arrow function (a parser quirk).
const click = sel => ({action: "click", selector: sel, value: "", delay: 0});

// Reorder: the new order becomes the run order; old records (all created 0) get spread out.
{
    const data = {
        autos: {"https://p.com": [click("#old")]},
        flows: {"https://p.com": {a: {name: "A", created: 10, steps: [click("#a")]}, b: {name: "B", created: 20, steps: [click("#b")]}}},
    }
    const patch = r.reorderFlows(data, [{url: "https://p.com", id: "b"}, {url: "https://p.com", id: "0"}, {url: "https://p.com", id: "a"}])
    const after = plain(r.listFlows({...data, ...patch})).map(f => f.id)
    assert.deepEqual(after, ["b", "0", "a"], "flows list in the new order")
    assert.deepEqual(plain(r.autorunSteps({...data, ...patch}, "https://p.com")).map(s => s.selector), ["#b", "#old", "#a"], "and run in it")
}

// Links: where a flow continues. They follow deletes and moves, and records without them read as before.
{
    const [a, b] = ["https://p.com/a", "https://p.com/b"]
    const A = {url: a, id: "a"}, B = {url: b, id: "b"}
    const data = {flows: {
        [a]: {a: {name: "A", created: 1, steps: [click("#a")], next: B}},
        [b]: {b: {name: "B", created: 5, steps: [click("#b")], disabled: true}},
    }}
    const of = (d, id) => plain(r.listFlows(d)).find(f => f.id === id)
    assert.deepEqual(of(data, "a").next, B)
    const noB = {...data, ...r.deleteFlow(data, b, "b")}
    assert.equal(plain(noB).flows[a].a.next, undefined, "deleting B removes A's reference")
    assert.equal(plain({...data, ...r.deleteUrl(data, b)}).flows[a].a.next, undefined)
    assert.equal(of({...data, ...r.deleteFlow(data, a, "a")}, "b").steps.length, 1, "deleting A leaves B")
    const moved = {...data, ...r.moveUrl(data, b, "https://p.com/new").patch}
    assert.deepEqual(of(moved, "a").next, {url: "https://p.com/new", id: "b"})
    assert.equal(of({...data, ...r.linkFlow(data, A, null)}, "a").next, undefined)
    const {flow, patch} = r.addLinkedFlow(data, A, b, "New")
    const added = {...data, ...patch}
    assert.deepEqual(of(added, "a").next, {url: b, id: flow.id})
    assert.deepEqual([of(added, flow.id).created > 5, of(added, flow.id).disabled, of(added, "b").steps.length], [true, true, 1])
    assert.equal(plain(r.runFlows(data, [A, B], a)).a.next, b)
    assert.deepEqual(plain(r.importRecords({}, data)).flows, plain(data.flows), "an import keeps it")
    assert.equal(r.isRecords(data), true)
    assert.equal(r.isRecords({flows: {[a]: {a: {steps: [], next: "x"}}}}), false)
    const redirect = {action: "redirect", selector: "/b", value: "", delay: 0, target: "blank"}
    assert.equal(r.isRecords({flows: {[a]: {a: {steps: [redirect]}}}}), true)
    assert.deepEqual(plain(r.listFlows({flows: {[a]: {a: {steps: [redirect]}}}}))[0].steps, [redirect])
}

// What a redirect may open.
{
    const page = "https://p.com/a/b?q=1"
    for (const [address, href] of [
        ["https://x.com/y", "https://x.com/y"], ["http://localhost:3000", "http://localhost:3000/"], ["/c?x=1", "https://p.com/c?x=1"], [" /c ", "https://p.com/c"],
        ["javascript:alert(1)", null], ["JaVaScRiPt:alert(1)", null], ["data:text/html,x", null], ["file:///x", null], ["//x.com/y", null], ["/\\\\x.com", null],
        ["https://u:p@x.com", null], ["c", null], ["", null], ["https://", null], ["chrome://settings", null],
    ]) assert.equal(r.redirectUrl(address, page), href, address)
}

// The site a page key's auto-run asks access for, wildcards included; one per site with an enabled flow.
{
    for (const [key, pattern] of [
        ["https://a.com/path/page", "https://a.com/*"], ["http://127.0.0.1:8766/form.html", "http://127.0.0.1:8766/*"],
        ["https://a.com/app/*", "https://a.com/*"], ["https://*.a.com/x", "https://*.a.com/*"], ["*://a.com/*", "*://a.com/*"],
        ["https://pr-*.a.com/x", "https://*.a.com/*"], ["*://*.pr-*.a.com/*", "*://*.a.com/*"], ["https://a.*.b.co.uk:3000/*", "https://*.b.co.uk:3000/*"],
        ["https://a.*/x", null], ["https://a.com*", null], ["https://a-*.com:3000/x", null], ["http://192.168.*.1/x", null], ["http://10.*.0.1/x", null],
        ["https://*/x", "https://*/*"], ["https://a*.com/x", null], ["https://*a.com/x", null], ["*", null], ["file:///x", null],
    ]) assert.equal(r.sitePattern(key), pattern, key)
    const data = {flows: {
        "https://a.com/one": {x: {steps: [], created: 1}, off: {steps: [], created: 2, disabled: true}},
        "https://a.com/two": {y: {steps: [], created: 3}},
        "https://b.com/off": {z: {steps: [], created: 4, disabled: true}},
        "https://c*.com/bad": {w: {steps: [], created: 5}},
    }, autos: {"https://d.com/old": ["#legacy"]}}
    assert.deepEqual(plain(r.autorunSites(data)), ["https://a.com/*", "https://d.com/*"], "enabled flows only, one per site, old records too")
    // Every site with flows, Auto-run on or off; for a page, its flows' sites and the ones with Auto-run on.
    const a = "https://a.com/*", b = "https://b.com/*", d = "https://d.com/*"
    assert.deepEqual(plain(r.flowSites(data)), [a, b, d])
    assert.deepEqual(plain(r.flowSites(data, "https://b.com/off?q=1")), [a, b, d])
    assert.deepEqual(plain(r.flowSites(data, "https://b.com/other")), [a, d])
    assert.deepEqual(plain(r.flowSites(data, null)), [a, d])
    const wild = {flows: {"https://*.e.com/*": {w: {steps: [], disabled: true}}, "*": {x: {steps: [], disabled: true}}}}
    assert.deepEqual(plain(r.flowSites(wild, "https://pr-1.e.com/x")), ["https://*.e.com/*"], "wildcards too; not an address that names no site")
    assert.deepEqual(plain(r.flowSites(wild, "https://e.org/x")), [])
}

// Wildcard addresses: a "*" never lets a key leave the site it names.
for (const [key, yes, no] of [
    ["https://*.opstream.ai/*",
        ["https://pr-10729.opstream.ai/account/login", "https://pr-1.opstream.ai/", "https://pr-1.opstream.ai", "https://a.b.opstream.ai/x/y?q=1#h", "https://opstream.ai", "https://opstream.ai/x",
            "https://user:pass@pr-1.opstream.ai/x"],
        ["https://evil.com/x.opstream.ai/y", "https://evil.com/.opstream.ai/y", "https://opstream.ai.evil.com/x", "https://pr-1.opstream.ai.evil.com/", "https://evilopstream.ai/x",
            "https://evil.com:8443/a.opstream.ai/", "https://pr-1.opstream.ai:8443/x", "https://pr-1.opstream.ai@evil.com/x", "https://evil.com/?x=.opstream.ai/", "https://evil.com/#.opstream.ai/",
            "https://evil.com\\x.opstream.ai/", "https://aXopstream.ai/x", "https://pr-1.opstreamXai/x", "http://pr-1.opstream.ai/x", "ftp://pr-1.opstream.ai/x"]],
    ["https://pr-*.opstream.ai/account/*", ["https://pr-1.opstream.ai/account/login"], ["https://opstream.ai/account/x", "https://pr-1.evil.com/.opstream.ai/account/x", "https://pr-1.opstream.ai/other"]],
    ["*://*.a.com/*", ["http://x.a.com/y", "https://a.com"], ["ftp://x.a.com/y", "https://evil.com/://x.a.com/y"]],
    ["http*://a.com/x", ["http://a.com/x", "https://a.com/x"], ["https://b.com/x"]],
    ["https://a.com/app/*", ["https://a.com/app/x/y"], ["https://a.com/app", "https://a.com/other", "https://a.com.evil.com/app/x"]],
    ["https://a.com/*", ["https://a.com", "https://a.com/x"], ["https://a.com:8080/x", "https://x.a.com/"]],
    ["https://a.com/*/b+(c)", ["https://a.com/x/y/b+(c)"], ["https://a.com/x/bb(c)", "https://a.com/x/bbc"]],
    ["https://a.com*", ["https://a.com", "https://a.com/x", "https://a.com:8080/x"], ["https://a.com.evil.com/x"]],
    ["https://a.*/x", ["https://a.com/x"], ["https://a.com.evil.com/x", "https://evil.com/a.com/x"]],
    ["http://localhost:*/x", ["http://localhost:3000/x"], ["http://localhost.evil.com/x", "http://localhost:3000/y"]],
    ["http://localhost:*", ["http://localhost:3000", "http://localhost:3000/y"], ["http://localhost.evil.com/x"]],
    // Any site: a bare "*", or "*" as the whole site.
    ["*", ["https://a.com", "http://b.com:81/x"], ["file:///x"]],
    ["*/login", ["https://a.com/login", "https://a.com/x/login"], ["https://a.com/logout"]],
    ["https://*/x", ["https://a.com/x", "https://a.com:81/x"], ["https://a.com/y/x", "http://a.com/x"]],
    // No scheme.
    ["*.a.com/*", ["https://x.a.com/y", "http://a.com"], ["https://evil.com/x.a.com/y", "https://a.com.evil.com/"]],
    ["a.com/*", [], ["https://a.com/x"]],
]) {
    for (const url of yes) assert.equal(r.urlMatches(url, key), true, `${key} runs on ${url}`)
    for (const url of no) assert.equal(r.urlMatches(url, key), false, `${key} doesn't run on ${url}`)
}

// A new address moves every flow of the old one, in one patch, whole.
{
    const flow = (name, created, more) => ({name, steps: [click("#" + name)], created, ...more})
    const data = {
        flows: {
            "https://a.com/x": {m: flow("M", 20, {disabled: true}), "0": flow("Old", 0), n: flow("N", 10)},
            "https://*.a.com/*": {"0": flow("Other", 0)},
            "https://b.com": {b: flow("B", 5)},
        },
        autos: {"https://c.com": ["#legacy"]}, maxAttempts: {"https://b.com": 2, "https://a.com": 4},
    }
    const x = data.flows["https://a.com/x"], w = data.flows["https://*.a.com/*"]
    const before = JSON.stringify(data)
    const {ids, patch} = plain(r.moveUrl(data, "https://a.com/x", "https://*.a.com/*"))
    assert.notEqual(ids["0"], "0", "an id taken at the new address changes")
    assert.deepEqual(ids, {m: "m", n: "n", "0": ids["0"]})
    assert.deepEqual(patch.flows["https://*.a.com/*"], {"0": w["0"], m: x.m, n: x.n, [ids["0"]]: x["0"]}, "nothing there is overwritten")
    assert.deepEqual(Object.keys(patch.flows).sort(), ["https://*.a.com/*", "https://b.com", "https://c.com"])
    assert.deepEqual([patch.flows["https://b.com"], patch.flows["https://c.com"]["0"].steps, patch.autos], [data.flows["https://b.com"], ["#legacy"], {}], "the rest is untouched")
    assert.equal(JSON.stringify(data), before, "what was read isn't changed")
    // The limit the site had (before 1.6.9) becomes each moved flow's own; it stays only for flows left there.
    assert.deepEqual(patch.maxAttempts, {"https://b.com": 2, m: 4, n: 4, [ids["0"]]: 4})
    const limits = (from, to, maxAttempts) => plain(r.moveUrl({flows: {"https://a.com/x": {x: {}, "0": {}}, "https://a.com/y": {y: {}}}, maxAttempts}, from, to).patch.maxAttempts ?? null)
    assert.deepEqual(limits("https://a.com/x", "https://d.com", {"https://a.com": 4, x: 9}), {"https://a.com": 4, x: 9, "https://d.com\n0": 4})
    assert.deepEqual(limits("https://a.com/x", "https://d.com", {"https://d.com": 6, "https://a.com/x\n0": 2}), {"https://d.com": 6, "https://d.com\n0": 2})
    assert.equal(limits("https://a.com/x", "https://a.com/z", {"https://a.com": 4}), null, "same site")
    assert.deepEqual(plain(r.moveUrl({}, "https://a.com", "https://b.com")), {ids: {}, patch: {flows: {}, autos: {}, disabled: {}}}, "nothing saved there")
    // Folding in records that still have the old address doesn't bring it back.
    const moved = {flows: {"https://a.com/x": {m: x.m}}}
    const after = {...moved, ...r.moveUrl(moved, "https://a.com/x", "https://*.a.com/*").patch}
    for (const merged of [r.mergeRecords(after, moved), r.importRecords(after, moved)])
        assert.deepEqual(plain(merged.flows), plain(after.flows))
    assert.deepEqual(Object.keys(r.mergeRecords({}, data).flows["https://a.com/x"]).sort(), ["0", "m", "n"])
}

// Old shape (one flow per page): each page becomes its flow "0", nothing lost.
const old = {
    autos: {
        "https://b.com/login": ["#legacy", {action: "fill", selector: "#user", value: "me", delay: 200}],
        "https://a.com": [click("#go")],
    },
    disabled: {"https://b.com/login": true},
    maxAttempts: {"https://b.com": 5},
}
assert.deepEqual(plain(r.migrate(old)), {
    flows: {
        "https://b.com/login": {"0": {steps: old.autos["https://b.com/login"], created: 0, disabled: true}},
        "https://a.com": {"0": {steps: old.autos["https://a.com"], created: 0}},
    },
    autos: {}, disabled: {}, maxAttempts: {"https://b.com": 5},
})
assert.deepEqual(plain(r.listFlows(old)), [
    {url: "https://a.com", id: "0", name: "", steps: [click("#go")], disabled: false, created: 0},
    {url: "https://b.com/login", id: "0", name: "", disabled: true, created: 0, steps: [
        {action: "click", value: "", delay: 0, selector: "#legacy"},
        {action: "fill", value: "me", delay: 200, selector: "#user"}]},
])
assert.deepEqual(plain(r.listFlows({})), [])
// Mixed: a migrated page keeps its flows; an old record left for it doesn't replace flow "0".
const mixed = {flows: {"https://a.com": {"0": {name: "Login", steps: [click("#x")], created: 0}}}, autos: {"https://a.com": [click("#old")]}}
assert.deepEqual(plain(r.migrate(mixed).flows), mixed.flows)

// New shape: several flows per page, listed in creation order.
const data = {
    flows: {
        "https://a.com": {
            "id-late": {name: "Second", steps: [click("#two")], created: 20},
            "0": {steps: [click("#one")], created: 0},
            "id-off": {name: "Off", steps: [click("#off")], created: 10, disabled: true},
        },
        "https://a.com*": {"id-wild": {name: "Wild", steps: [click("#wild")], created: 15}},
        "https://other.com": {"id-other": {name: "Other", steps: [click("#other")], created: 5}},
    },
    autos: {"https://legacy.com": [click("#legacy")]},
    maxAttempts: {"https://a.com": 2},
}
assert.deepEqual(plain(r.listFlows(data).map(f => f.url + " " + f.id)),
    ["https://a.com 0", "https://a.com id-off", "https://a.com id-late", "https://a.com* id-wild", "https://legacy.com 0", "https://other.com id-other"])
// Autorun: enabled flows matching the page only, in creation order across pages.
assert.deepEqual(plain(r.autorunSteps(data, "https://a.com/?q=1")).map(s => s.selector), ["#one", "#wild", "#two"])
assert.deepEqual(plain(r.autorunSteps(data, "https://legacy.com/")).map(s => s.selector), ["#legacy"], "old records still run")
assert.deepEqual(plain(r.autorunSteps(data, "https://none.com/")), [])
assert.deepEqual(plain(r.autorunSteps(old, "https://b.com/login")), [], "an old disabled page stays off")

// Save in an editor writes that flow only, and migrates the old records it reads.
const steps = [click("#x")]
const saved = plain(r.applyEditor(data, "https://a.com", "id-late", {name: "Renamed", steps, enabled: false, created: 20, maxAttempts: null}))
assert.deepEqual(saved.flows["https://a.com"]["id-late"], {name: "Renamed", steps, created: 20, disabled: true})
assert.deepEqual(saved.flows["https://a.com"]["0"], data.flows["https://a.com"]["0"], "other flows of the page untouched")
assert.deepEqual(saved.flows["https://legacy.com"], {"0": {steps: [click("#legacy")], created: 0}})
assert.deepEqual([saved.autos, saved.disabled, saved.maxAttempts], [{}, {}, undefined])
assert.deepEqual(plain(r.applyEditor(data, "https://a.com", "0", {name: "F", steps: [], enabled: true, created: 0, maxAttempts: 4})).maxAttempts,
    {"https://a.com": 2, "https://a.com\n0": 4}, "a changed limit is that flow's only")
{
    const limits = {"https://a.com": 2, "id-late": 5, "https://a.com\n0": 4, "https://*.b.com": 7}
    const of = (url, id, page) => r.flowAttempts(limits, {url, id}, page)
    assert.deepEqual([of("https://a.com", "id-late"), of("https://a.com", "0"), of("https://a.com", "id-off"), of("https://other.com", "0")], [5, 4, 2, undefined])
    assert.deepEqual([of("https://*.b.com/*", "w", "https://x.b.com/p"), of("https://*.b.com/*", "w", "https://a.com/p")], [7, 2], "the page's site, then the flow's")
    assert.deepEqual(plain(r.deleteFlow({...data, maxAttempts: limits}, "https://a.com", "id-late").maxAttempts), {"https://a.com": 2, "https://a.com\n0": 4, "https://*.b.com": 7})
    assert.deepEqual(plain(r.deleteUrl({...data, maxAttempts: limits}, "https://a.com").maxAttempts), {"https://a.com": 2, "https://*.b.com": 7})
    assert.equal(r.deleteFlow(data, "https://a.com", "id-late").maxAttempts, undefined)
}
assert.deepEqual(plain(r.applyEditor(data, "https://a.com", "0", {name: "F", steps: [], enabled: true, created: 0})).flows["https://a.com"]["0"],
    {name: "F", steps: [], created: 0}, "no steps keeps the flow")
assert.deepEqual(plain(r.applyEditor({}, "https://new.com/p", "n1", {name: "Flow 1", steps, enabled: true, created: 7})),
    {flows: {"https://new.com/p": {n1: {name: "Flow 1", steps, created: 7}}}, autos: {}, disabled: {}}, "works on an empty store")
// Delete removes one flow; the page goes once it has none.
assert.deepEqual(Object.keys(plain(r.deleteFlow(data, "https://a.com", "id-off")).flows["https://a.com"]).sort(), ["0", "id-late"])
assert.equal(plain(r.deleteFlow(data, "https://other.com", "id-other")).flows["https://other.com"], undefined)
assert.equal(plain(r.deleteFlow(old, "https://a.com", "0")).flows["https://a.com"], undefined, "deleting an old record's flow")
// Clear all of a URL: all its flows go, wildcard keys and other pages stay, old records migrate.
const cleared = plain(r.deleteUrl(data, "https://a.com"))
assert.deepEqual(Object.keys(cleared.flows).sort(), ["https://a.com*", "https://legacy.com", "https://other.com"])
assert.deepEqual([cleared.autos, cleared.disabled], [{}, {}])
assert.equal(plain(r.deleteUrl(old, "https://b.com/login")).flows["https://b.com/login"], undefined, "an old record's page is cleared too")
assert.deepEqual(plain(r.deleteUrl({}, "https://none.com")), {flows: {}, autos: {}, disabled: {}}, "works on an empty store")
// Picker / recorder: change one flow's steps, recreating it if it was deleted meanwhile.
const target = {url: "https://a.com", id: "id-late", name: "Second", created: 20, disabled: false}
assert.deepEqual(plain(r.changeSteps(data, target, s => [...s, click("#new")])).flows["https://a.com"]["id-late"],
    {name: "Second", created: 20, steps: [click("#two"), click("#new")]})
assert.deepEqual(plain(r.changeSteps({}, {...target, disabled: true}, s => [...s, click("#new")])).flows,
    {"https://a.com": {"id-late": {name: "Second", created: 20, disabled: true, steps: [click("#new")]}}})
assert.deepEqual(plain(r.changeSteps(old, {url: "https://a.com", id: "0"}, s => [...s, click("#new")])).flows["https://a.com"]["0"],
    {steps: [click("#go"), click("#new")], created: 0}, "the recorder appends to an old record's flow")
assert.equal(r.originOf("https://b.com/login"), "https://b.com")
assert.equal(r.originOf("*://b.com/*"), null)
assert.equal(old.autos["https://b.com/login"].length, 2, "input is not mutated")
assert.equal(Object.keys(data.flows["https://a.com"]).length, 3, "input is not mutated")

// store.js
function loadStore(host, sync, {syncFails = false, local = {}} = {}) {
    const ctx = {console: {warn() {}}, location: {protocol: "chrome-extension:"}, crypto, TextEncoder, TextDecoder, btoa, atob, chrome: {
        runtime: {sendNativeMessage: host},
        storage: {
            sync: {
                get: async () => { if (syncFails) throw new Error("sync down"); return {...sync} },
                set: async o => { if (syncFails) throw new Error("sync down"); Object.assign(sync, o) },
            },
            local: {
                get: async key => key == null ? {...local} : Object.fromEntries([].concat(key).filter(k => k in local).map(k => [k, local[k]])),
                set: async o => Object.assign(local, o),
                remove: async key => { for (const k of [].concat(key)) delete local[k] },
            },
        },
    }}
    ctx.globalThis = ctx
    vm.createContext(ctx)
    ctx.URL = URL
    for (const file of ["i18n.js", "messages.js", "store.js", "match.js", "records-data.js", "vault.js"]) vm.runInContext(src(file), ctx) // every write goes through sealForWrite
    loadStore.chrome = ctx.chrome // to grant the permission later
    loadStore.ctx = ctx
    return ctx.store
}
// Stand-in host: merge is a plain spread here; the real union is tested in native/test-host.mjs.
let file = {}
const calls = []
const host = async (_, m) => {
    calls.push(m.op)
    if (m.op === "get") return {ok: true, exists: true, data: file}
    file = m.op === "merge" ? {...m.data, ...file} : {...file, ...m.data}
    return {ok: true, data: file}
}
const local = {}
let s = loadStore(host, {autos: {a: [1]}, disabled: {}}, {local})
assert.deepEqual(plain(await s.get("autos")), {autos: {a: [1]}})
assert.deepEqual(calls, ["get", "merge"], "first contact reads the file's key, then merges this profile's records")
assert.equal(local.migratedToShared, true)
await s.get()
assert.deepEqual(calls, ["get", "merge", "get"], "only once per profile")
await s.set({maxAttempts: {x: 2}})
assert.deepEqual(plain(await s.get(["maxAttempts", "nope"])), {maxAttempts: {x: 2}})

// Host error: read this profile's storage, nothing is merged.
const sync = {autos: {b: [2]}}
const failing = async () => { throw new Error("Specified native messaging host not found.") }
s = loadStore(failing, sync)
assert.deepEqual(plain(await s.get()), {autos: {b: [2]}})
await s.set({disabled: {b: true}})
assert.deepEqual(sync.disabled, {b: true})
// A host error leaves the profile unmarked, so it merges once the host works.
const unmarked = {}
s = loadStore(async () => ({ok: false, error: "boom"}), {autos: {c: [3]}}, {local: unmarked})
assert.deepEqual(plain(await s.get()), {autos: {c: [3]}})
assert.equal(unmarked.migratedToShared, undefined)
// Both down: the read rejects instead of looking like "no records".
s = loadStore(failing, {}, {syncFails: true})
await assert.rejects(s.get(), /sync down/)
// Without the optional nativeMessaging permission sendNativeMessage is undefined: this profile's
// storage, nothing marked. Granting it is seen on the next call (no stale state), which merges once.
const later = {}
s = loadStore(undefined, {autos: {d: [4]}}, {local: later})
assert.deepEqual(plain(await s.get()), {autos: {d: [4]}})
await assert.rejects(s.ping(), /not available/)
assert.equal(later.migratedToShared, undefined)
file = {}
calls.length = 0
loadStore.chrome.runtime.sendNativeMessage = async (h, m) => m.op === "ping" ? {ok: true, data: {version: 1}} : host(h, m)
assert.deepEqual(plain(await s.ping()), {ok: true, data: {version: 1}})
assert.deepEqual(plain(await s.get("autos")), {autos: {d: [4]}})
assert.deepEqual(calls, ["get", "merge"], "the first call after the grant merges this profile's records")
assert.equal(later.migratedToShared, true)
// Sharing on (permission granted, host answered before) and the host fails a write: the error
// reaches the caller and nothing lands in this profile's storage, which the next read wouldn't show.
// Reads still fall back.
const shared = {autos: {e: [5]}}
s = loadStore(failing, shared, {local: {migratedToShared: true}})
await assert.rejects(s.set({flows: {x: {}}}), /Shared storage unavailable: Specified native messaging host not found/)
assert.deepEqual(shared, {autos: {e: [5]}}, "no silent write to sync")
assert.deepEqual(plain(await s.get()), {autos: {e: [5]}}, "reads still fall back")
// Marked once but the permission removed since: this profile's storage is the normal place again.
s = loadStore(undefined, shared, {local: {migratedToShared: true}})
await s.set({maxAttempts: {y: 1}})
assert.deepEqual(shared.maxAttempts, {y: 1})

// The incident: sharing wanted (permission granted), the host didn't answer the read, and a value is
// saved (the recorder, autosave) with no vault in this profile's storage. No vault is created from
// that read: the shared file may hold one, and this profile's key must stay as it is.
const fillStep = {action: "fill", selector: "#u", value: "secret", delay: 0}
for (const marked of [false, true]) {
    const own = {flows: {"https://a.com": {r: {created: 1, steps: []}}}}
    const keyBefore = {salt: "older", key: "AAAA", code: "ABCDEFGH"}
    const loc = {vaultKey: keyBefore, ...(marked ? {migratedToShared: true} : {})}
    s = loadStore(failing, own, {local: loc})
    assert.deepEqual(plain(await s.get()), own, "reads for display still fall back")
    await assert.rejects(s.set({flows: {"https://a.com": {r: {created: 1, steps: [fillStep]}}}}), /Shared storage unavailable/)
    await assert.rejects(s.readForVault(), /Shared storage unavailable/)
    assert.equal(own.vault, undefined, "no vault written to this profile's storage")
    assert.equal(loc.vaultKey, keyBefore, "this profile's key untouched")
}
// Without the permission, this profile's storage is the only store: a profile with no key (and records
// that use none) gets one on its first value, there.
{
    const own = {}, loc = {}
    s = loadStore(undefined, own, {local: loc})
    await s.set({flows: {"https://a.com": {r: {created: 1, steps: [fillStep]}}}})
    assert.equal(own.keys[loc.vaultKey.id].salt, loc.vaultKey.salt)
    assert.match(own.flows["https://a.com"].r.steps[0].value, new RegExp(`^enc:v2:${loc.vaultKey.id}:`))
}

// First sharing while the file uses another key: nothing is merged until this profile holds the file's
// key (Settings asks for it); then its values go sealed with that key, and the file stays on one key.
{
    const own = {}, loc = {}
    s = loadStore(undefined, own, {local: loc})
    const {createKey, holdKey, readKeyring, openRecords} = loadStore.ctx
    await s.set({flows: {"https://b.com": {r: {created: 1, steps: [fillStep]}}}}) // B's own key, in its storage
    const ownKey = loc.vaultKey
    const fileKey = await createKey("ABCDEFGH", 1000)
    const fileValue = (await loadStore.ctx.sealRecords({flows: {u: {x: {steps: [{...fillStep, value: "from A"}]}}}}, fileKey.id,
        await loadStore.ctx.aesKey(Uint8Array.from(atob(fileKey.key), c => c.charCodeAt(0))))).flows.u.x.steps[0].value
    const verifier = {salt: fileKey.salt, iterations: fileKey.iterations, check: fileKey.check}
    file = {keys: {[fileKey.id]: verifier}, flows: {"https://a.com": {f: {created: 2, steps: [{...fillStep, value: fileValue}]}}}}
    let sent = null
    calls.length = 0
    loadStore.chrome.runtime.sendNativeMessage = async (_, m) => {
        if (m.op === "merge") sent = m.data
        return host(_, m)
    }
    assert.equal(plain(await s.get()).flows["https://b.com"].r.steps[0].value, own.flows["https://b.com"].r.steps[0].value, "reads stay on this profile's storage")
    assert.deepEqual(calls, ["get"], "nothing merged")
    assert.equal(loc.sharingNeedsKey, true)
    assert.equal(loc.sharingError, "The shared flows use another key. Enter it to share this profile's flows.")
    assert.equal(loc.migratedToShared, undefined)
    // Settings: the file's key entered (adoptSharedKey) — held, then the merge goes through.
    await holdKey({...fileKey, code: "ABCDEFGH"})
    await s.get()
    assert.equal(loc.migratedToShared, true)
    assert.equal(loc.sharingNeedsKey, undefined)
    assert.deepEqual(Object.keys(sent.keys), [fileKey.id], "only the file's key: this profile's own one is gone from what it sends")
    assert.match(sent.flows["https://b.com"].r.steps[0].value, new RegExp(`^enc:v2:${fileKey.id}:`), "its values sealed again with the file's key")
    assert.equal(sent.vault, undefined)
    const {keys} = await readKeyring()
    assert.equal(plain(await openRecords(sent, keys)).flows["https://b.com"].r.steps[0].value, "secret")
    assert.equal(loc.oldKeys[ownKey.id], ownKey.key, "its old key stays, for its Chrome sync copy")
    assert.match(own.flows["https://b.com"].r.steps[0].value, new RegExp(`^enc:v2:${ownKey.id}:`), "which is left as it was")
}

// The file uses no key yet: this profile's key becomes the file's.
{
    const own = {}, loc = {}
    s = loadStore(undefined, own, {local: loc})
    await s.set({flows: {"https://c.com": {r: {created: 1, steps: [fillStep]}}}})
    file = {flows: {"https://a.com": {f: {created: 2, steps: [click("#a")]}}}}
    let sent = null
    loadStore.chrome.runtime.sendNativeMessage = async (_, m) => {
        if (m.op === "merge") sent = m.data
        return host(_, m)
    }
    await s.get()
    assert.equal(loc.migratedToShared, true)
    assert.deepEqual(Object.keys(sent.keys), [loc.vaultKey.id])
}
console.log("records + store checks PASS")
