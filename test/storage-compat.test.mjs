// Backward compatibility of the stored records: one fixture per shape ever written, run through
// every transform in src/records-data.js with exact expected output. If one of these changes, a
// user's saved flows would read or write differently. Usage: node --test test/storage-compat.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const src = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")
const plain = v => JSON.parse(JSON.stringify(v)) // vm objects come from another realm
const r = vm.createContext({URL})
vm.runInContext(src("match.js"), r)
vm.runInContext(src("records-data.js"), r)

const click = (selector, delay = 0) => ({action: "click", selector, value: "", delay})
const fill = (selector, value, delay = 0) => ({action: "fill", selector, value, delay})

// Before 1.3, steps before actions existed: bare selector strings, one flow per page.
const legacyStrings = {
    autos: {"https://a.com/login": ["#user", "#go"], "https://b.com": ["#ok"]},
    disabled: {"https://b.com": true},
    maxAttempts: {"https://a.com": 4},
}
// Before 1.3, steps with a delay but no action yet.
const legacyObjects = {
    autos: {"https://c.com": [{selector: "#one", delay: 300}, {selector: "#two"}]},
    disabled: {},
}
// 1.3+: several flows per page.
const current = {
    flows: {
        "https://a.com/login": {
            "f1": {name: "Login", created: 10, steps: [fill("#user", "me"), click("#go", 200)]},
            "f2": {name: "Off", created: 20, disabled: true, steps: [click("#off")]},
        },
        "https://a.com/*": {"w": {name: "Wild", created: 15, steps: [click("#wild")]}},
    },
    autos: {}, disabled: {},
    maxAttempts: {"https://a.com": 2},
}
// Mixed: migrated flows plus old records left over (one for a page that already has flow "0").
const mixed = {
    flows: {"https://a.com/login": {"0": {name: "Kept", created: 0, steps: [click("#kept")]}}},
    autos: {"https://a.com/login": ["#ignored"], "https://d.com": ["#d"]},
    disabled: {"https://d.com": true},
}

test("listFlows reads every shape", () => {
    assert.deepEqual(plain(r.listFlows(legacyStrings)), [
        {url: "https://a.com/login", id: "0", name: "", steps: [click("#user"), click("#go")], disabled: false, created: 0},
        {url: "https://b.com", id: "0", name: "", steps: [click("#ok")], disabled: true, created: 0},
    ])
    assert.deepEqual(plain(r.listFlows(legacyObjects)), [
        {url: "https://c.com", id: "0", name: "", steps: [click("#one", 300), click("#two")], disabled: false, created: 0},
    ])
    assert.deepEqual(plain(r.listFlows(current)), [
        {url: "https://a.com/*", id: "w", name: "Wild", steps: [click("#wild")], disabled: false, created: 15},
        {url: "https://a.com/login", id: "f1", name: "Login", steps: [fill("#user", "me"), click("#go", 200)], disabled: false, created: 10},
        {url: "https://a.com/login", id: "f2", name: "Off", steps: [click("#off")], disabled: true, created: 20},
    ])
    assert.deepEqual(plain(r.listFlows(mixed)), [
        {url: "https://a.com/login", id: "0", name: "Kept", steps: [click("#kept")], disabled: false, created: 0},
        {url: "https://d.com", id: "0", name: "", steps: [click("#d")], disabled: true, created: 0},
    ])
    assert.deepEqual(plain(r.listFlows({})), [])
})

test("autorunSteps runs enabled matching flows in creation order", () => {
    const run = (data, url) => plain(r.autorunSteps(data, url))
    assert.deepEqual(run(legacyStrings, "https://a.com/login?x=1#h"), [
        {...click("#user"), source: {url: "https://a.com/login", id: "0", index: 0}},
        {...click("#go"), source: {url: "https://a.com/login", id: "0", index: 1}},
    ])
    assert.deepEqual(run(legacyStrings, "https://b.com/"), [], "an old disabled page stays off")
    assert.deepEqual(run(legacyObjects, "https://c.com"), [
        {...click("#one", 300), source: {url: "https://c.com", id: "0", index: 0}},
        {...click("#two"), source: {url: "https://c.com", id: "0", index: 1}},
    ])
    assert.deepEqual(run(current, "https://a.com/login"), [
        {...fill("#user", "me"), source: {url: "https://a.com/login", id: "f1", index: 0}},
        {...click("#go", 200), source: {url: "https://a.com/login", id: "f1", index: 1}},
        {...click("#wild"), source: {url: "https://a.com/*", id: "w", index: 0}},
    ])
    assert.deepEqual(run(mixed, "https://a.com/login"), [{...click("#kept"), source: {url: "https://a.com/login", id: "0", index: 0}}])
    assert.deepEqual(run(mixed, "https://d.com"), [])
})

test("applyEditor writes one flow and migrates the rest", () => {
    assert.deepEqual(plain(r.applyEditor(legacyStrings, "https://a.com/login", "0",
        {name: "Named", steps: [click("#go")], enabled: false, created: 0, maxAttempts: 7})), {
        flows: {
            "https://a.com/login": {"0": {name: "Named", steps: [click("#go")], created: 0, disabled: true}},
            "https://b.com": {"0": {steps: ["#ok"], created: 0, disabled: true}},
        },
        autos: {}, disabled: {},
        maxAttempts: {"https://a.com": 4, "https://a.com/login\n0": 7},
    })
    assert.deepEqual(plain(r.applyEditor(current, "https://a.com/login", "f3", {name: "New", steps: [], enabled: true, created: 30})), {
        flows: {...current.flows, "https://a.com/login": {...current.flows["https://a.com/login"], f3: {name: "New", steps: [], created: 30}}},
        autos: {}, disabled: {},
    })
})

test("changeSteps edits a flow's saved steps, normalized", () => {
    const append = steps => [...steps, click("#new")]
    assert.deepEqual(plain(r.changeSteps(legacyObjects, {url: "https://c.com", id: "0"}, append)), {
        flows: {"https://c.com": {"0": {steps: [click("#one", 300), click("#two"), click("#new")], created: 0}}},
        autos: {}, disabled: {},
    })
    assert.deepEqual(plain(r.changeSteps(mixed, {url: "https://d.com", id: "0"}, append)).flows["https://d.com"],
        {"0": {steps: [click("#d"), click("#new")], created: 0, disabled: true}})
    assert.deepEqual(plain(r.changeSteps(current, {url: "https://n.com", id: "x", name: "Gone", created: 5, disabled: true}, append)).flows["https://n.com"],
        {x: {name: "Gone", created: 5, disabled: true, steps: [click("#new")]}}, "a deleted flow is recreated from the target")
})

test("reorderFlows hands creation times out in the new order", () => {
    const patch = plain(r.reorderFlows(mixed, [{url: "https://d.com", id: "0"}, {url: "https://a.com/login", id: "0"}]))
    assert.deepEqual(patch, {
        flows: {
            "https://a.com/login": {"0": {name: "Kept", created: 1, steps: [click("#kept")]}},
            "https://d.com": {"0": {steps: ["#d"], created: 0, disabled: true}},
        },
        autos: {}, disabled: {},
    })
    const order = plain(r.reorderFlows(current, [{url: "https://a.com/login", id: "f2"}, {url: "https://a.com/login", id: "f1"}]))
    assert.deepEqual([order.flows["https://a.com/login"].f2.created, order.flows["https://a.com/login"].f1.created], [10, 20])
})

test("deleteUrl clears one key, migrating the rest", () => {
    assert.deepEqual(plain(r.deleteUrl(legacyStrings, "https://a.com/login")), {
        flows: {"https://b.com": {"0": {steps: ["#ok"], created: 0, disabled: true}}},
        autos: {}, disabled: {},
    })
    assert.deepEqual(Object.keys(plain(r.deleteUrl(current, "https://a.com/login")).flows), ["https://a.com/*"], "wildcard keys stay")
})

test("mergeRecords unions old and new shapes step by step", () => {
    assert.deepEqual(plain(r.mergeRecords(current, legacyStrings)), {
        flows: {
            ...current.flows,
            "https://a.com/login": {...current.flows["https://a.com/login"], "0": {steps: ["#user", "#go"], created: 0}},
            "https://b.com": {"0": {steps: ["#ok"], created: 0, disabled: true}},
        },
        autos: {}, disabled: {},
        maxAttempts: {"https://a.com": 2},
    })
    assert.deepEqual(plain(r.mergeRecords(mixed, {autos: {"https://a.com/login": ["#more"]}})).flows["https://a.com/login"]["0"].steps,
        [click("#kept"), "#more"])
})

test("transforms never mutate their input", () => {
    const before = JSON.stringify([legacyStrings, legacyObjects, current, mixed])
    for (const data of [legacyStrings, legacyObjects, current, mixed]) {
        r.listFlows(data)
        r.migrate(data)
        r.deleteUrl(data, "https://a.com/login")
        r.changeSteps(data, {url: "https://a.com/login", id: "0"}, s => [...s, click("#z")])
        r.mergeRecords(data, current)
    }
    assert.equal(JSON.stringify([legacyStrings, legacyObjects, current, mixed]), before)
})

test("importRecords adds missing flows whole and keeps saved ones untouched", () => {
    const file = {
        flows: {
            "https://a.com/login": {
                "f1": {name: "Edited elsewhere", created: 10, steps: [click("#changed")]},
                "f9": {name: "New", created: 90, steps: [click("#n")]},
            },
            "https://e.com": {"e": {name: "E", created: 5, steps: [click("#e")]}},
        },
        maxAttempts: {"https://a.com": 9, "https://e.com": 3, f1: 8, f9: 6},
    }
    const patch = plain(r.importRecords(current, file))
    assert.deepEqual(patch, {
        flows: {
            "https://a.com/login": {...current.flows["https://a.com/login"], f9: file.flows["https://a.com/login"].f9},
            "https://a.com/*": current.flows["https://a.com/*"],
            "https://e.com": file.flows["https://e.com"],
        },
        autos: {}, disabled: {},
        maxAttempts: {"https://a.com": 2, "https://e.com": 3, f9: 6}, // a saved flow's limit never changes
    })
    assert.equal(r.listFlows(patch).length - r.listFlows(current).length, 2, "two flows added")
    // Old shapes on either side are migrated: an old file's page lands as flow "0" unless one is saved.
    assert.deepEqual(plain(r.importRecords(mixed, legacyStrings)), {
        flows: {
            "https://a.com/login": {"0": {name: "Kept", created: 0, steps: [click("#kept")]}},
            "https://b.com": {"0": {steps: ["#ok"], created: 0, disabled: true}},
            "https://d.com": {"0": {steps: ["#d"], created: 0, disabled: true}},
        },
        autos: {}, disabled: {},
        maxAttempts: {"https://a.com": 4},
    })
    assert.deepEqual(plain(r.importRecords({}, {})), {flows: {}, autos: {}, disabled: {}, maxAttempts: {}})
})

test("isRecords accepts every stored shape and nothing else", () => {
    for (const data of [legacyStrings, legacyObjects, current, mixed, {}]) assert.ok(r.isRecords(data), JSON.stringify(data))
    for (const bad of [null, [], "x", 3, {flows: []}, {flows: {"u": []}}, {flows: {"u": {"0": "x"}}},
        {flows: {"u": {"0": {steps: "x"}}}}, {flows: {"u": {"0": {steps: [3]}}}}, {flows: {"u": {"0": {steps: [{action: "eval", selector: "#x"}]}}}},
        {flows: {"u": {"0": {name: 5, steps: []}}}}, {autos: {"u": "#x"}}, {autos: []}, {maxAttempts: {"o": "5"}}, {maxAttempts: {"o": 0}}])
        assert.equal(r.isRecords(bad), false, JSON.stringify(bad))
})

test("editSteps applies the picker's and the recorder's changes", () => {
    const steps = [click("#a"), fill("#user", "me", 300), click("#b")]
    const step = click("#picked")
    assert.deepEqual(plain(r.editSteps(steps, {clear: true})), [])
    // Picker: the row's index, checked against the selector it had.
    assert.deepEqual(plain(r.editSteps(steps, {step, at: 2, was: "#b"})), [click("#a"), fill("#user", "me", 300), step])
    assert.deepEqual(plain(r.editSteps(steps, {step, at: 0, was: "#b"})), [click("#a"), fill("#user", "me", 300), step], "moved row found by selector")
    assert.deepEqual(plain(r.editSteps(steps, {step, at: -1, was: ""})), [...steps, step], "a new row is appended")
    assert.deepEqual(plain(r.editSteps(steps, {step, at: 1, was: "#gone"})), [...steps, step], "a removed row is appended")
    // Recorder: appends, or updates the last fill of the same field, keeping its delay.
    assert.deepEqual(plain(r.editSteps(steps, {step, mergeFill: true})), [...steps, step])
    const typed = [click("#a"), fill("#user", "me", 300)]
    assert.deepEqual(plain(r.editSteps(typed, {step: fill("#user", "me2", 900), mergeFill: true})), [click("#a"), fill("#user", "me2", 300)])
    assert.deepEqual(plain(r.editSteps(typed, {step: fill("#other", "x"), mergeFill: true})), [...typed, fill("#other", "x")])
    assert.equal(steps.length, 3, "input is not mutated")
})
