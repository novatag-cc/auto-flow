// The popup's pure helpers (src/popup/lib/*.ts, run by node's type stripping) and the default
// settings shared by every runtime (defaultSettings in src/records-data.js).
// Usage: node --test test/helpers.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"
import {toRow, readRow, missingFields, isComplete} from "../src/popup/lib/steps.ts"
import {dropIndex, moveItem, slotAt} from "../src/popup/lib/reorder.ts"
import {otherPages} from "../src/popup/lib/site.ts"
import {parseAddress} from "../src/popup/lib/address.ts"

const step = (action, selector, value = "", delay = 0) => ({action, selector, value, delay})

test("rows: a saved step round-trips, ids are unique, an empty delay is blank on screen", () => {
    const a = toRow(step("fill", "#user", "me", 300)), b = toRow(step("click", "#go"))
    assert.notEqual(a.id, b.id)
    assert.equal(b.delay, "")
    assert.deepEqual(b.invalid, {})
    assert.deepEqual(readRow(a), step("fill", "#user", "me", 300))
})

test("readRow: a click keeps no value; the delay becomes a whole number, never negative", () => {
    const row = {...toRow(step("click", "#go")), value: "left over"}
    assert.equal(readRow(row).value, "")
    assert.equal(readRow({...row, delay: "250"}).delay, 250)
    assert.equal(readRow({...row, delay: ""}).delay, 0)
    assert.equal(readRow({...row, delay: -5}).delay, 0)
    assert.equal(readRow({...row, delay: "abc"}).delay, 0)
})

test("missingFields and isComplete: a selector always, a value only to fill", () => {
    assert.deepEqual(missingFields(toRow(step("click", "  "))), ["selector"])
    assert.deepEqual(missingFields(toRow(step("fill", "", ""))), ["selector", "value"])
    assert.deepEqual(missingFields(toRow(step("fill", "#a", ""))), ["value"])
    assert.equal(isComplete(toRow(step("click", "#a"))), true)
    assert.equal(isComplete(toRow(step("fill", "#a", "x"))), true)
    assert.equal(isComplete(toRow(step("fill", "#a"))), false)
})

test("dropIndex: no slot right before or right after the dragged item", () => {
    assert.equal(dropIndex(null, 2), null)
    assert.equal(dropIndex(2, 2), null)
    assert.equal(dropIndex(3, 2), null)
    assert.equal(dropIndex(0, 2), 0)
    assert.equal(dropIndex(4, 2), 4)
})

test("slotAt: the top half of an item is the slot before it, the bottom half the one after", () => {
    assert.equal(slotAt(2, 110, 100, 40), 2)
    assert.equal(slotAt(2, 120, 100, 40), 2) // the middle still counts as the top half
    assert.equal(slotAt(2, 121, 100, 40), 3)
    assert.equal(slotAt(0, 139, 100, 40), 1)
})

test("moveItem: forward and backward, without changing the list it got", () => {
    const list = ["a", "b", "c", "d"]
    assert.deepEqual(moveItem(list, 0, 3), ["b", "c", "a", "d"]) // slot 3: before "d"
    assert.deepEqual(moveItem(list, 0, 4), ["b", "c", "d", "a"]) // after the last
    assert.deepEqual(moveItem(list, 3, 0), ["d", "a", "b", "c"])
    assert.deepEqual(moveItem(list, 2, 1), ["a", "c", "b", "d"])
    assert.deepEqual(list, ["a", "b", "c", "d"])
})

test("defaultSettings: the same values for every runtime, a fresh object each time", () => {
    const r = vm.createContext({})
    vm.runInContext(fs.readFileSync(new URL("../src/records-data.js", import.meta.url), "utf8"), r)
    assert.deepEqual(JSON.parse(JSON.stringify(r.defaultSettings())), {defaultDelay: 100, maxAttempts: 3, stepTimeout: 10})
    assert.notEqual(r.defaultSettings(), r.defaultSettings())
})

test("otherPages: the site's other page keys with their counts, not the ones the popup already lists", () => {
    const keys = [
        "https://a.com/one", "https://a.com/one", "https://a.com/two", "https://a.com", // other pages
        "https://a.com/here", "https://a.com/*", "https://a.com/he*",                   // listed for the tab already
        "https://a.com/app/*",                                                          // wildcard on the same origin
        "http://a.com/one", "https://a.com:8080/x", "https://b.com/one", "https://a.com.evil.io/x", // other origins
        "https://*.a.com/x", "*://a.com/y",                                             // host not exact: left out
    ]
    assert.deepEqual(otherPages(keys.map(url => ({url})), "https://a.com/here?q=1#h"), [
        {url: "https://a.com", count: 1}, {url: "https://a.com/app/*", count: 1},
        {url: "https://a.com/one", count: 2}, {url: "https://a.com/two", count: 1},
    ])
    assert.deepEqual(otherPages([{url: "https://a.com/here"}], "https://a.com/here"), [])
})

test("parseAddress: normalized like a page key, wildcards kept", () => {
    for (const [text, key] of [
        ["https://a.com/x/?q=1#h", "https://a.com/x"], [" HTTPS://A.com/ ", "https://a.com"], ["http://localhost:3000/x", "http://localhost:3000/x"],
        ["https://*.opstream.ai/*", "https://*.opstream.ai/*"], ["https://PR-*.Opstream.ai/*/login/", "https://pr-*.opstream.ai/*/login"],
        ["*://*.a.co.uk/*?x", "*://*.a.co.uk/*"], ["*://a.com/*", "*://a.com/*"], ["http://[::1]:80/x", "http://[::1]/x"],
    ]) assert.deepEqual(parseAddress(text, null), {key}, text)
})

test("parseAddress: refuses what isn't a web address, a wildcard over a whole TLD, and another page than the open one", () => {
    for (const text of ["", "a.com", "*", "ftp://a.com", "file:///x", "https://", "https:///", "javascript://a.com", "https://u:p@a.com", "https://a.com@b.com/x", "http*://a.com", "https://a b.com", "https://a.com:*/x"])
        assert.equal(parseAddress(text, null).error, "address.invalid", text)
    for (const text of ["https://*/*", "*://*", "https://*.ai/*", "https://a.*", "https://a.com*", "https://*opstream.ai/*", "https://a*.com/x", "https://*.com:3000/x", "https:///*"])
        assert.equal(parseAddress(text, null).error, "address.needsDomain", text)
    const page = "https://pr-1.opstream.ai/login?x=1"
    assert.deepEqual(parseAddress("https://*.opstream.ai/*", page), {key: "https://*.opstream.ai/*"})
    for (const text of ["https://*.opstream.ai/other", "https://*.other.ai/*", "https://pr-2.opstream.ai/login"])
        assert.equal(parseAddress(text, page).error, "address.noMatch", text)
})
