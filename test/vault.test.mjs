// The encrypted fill values (src/vault.js): the generated key, the "enc:v2:<keyId>:" format, the
// write guard, per-flow locks with mixed keys, adopting another profile's key, a new key, the move
// from the pre-1.5.62 single vault ("enc:v1:"), first sharing, export/import, and the lost-key delete.
// Each "profile" is a vm context with its own chrome.storage.local over records passed in.
// Usage: node --test test/vault.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"
import {encryptExport, decryptExport} from "../src/popup/lib/crypto.ts"

const src = name => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")
const plain = v => JSON.parse(JSON.stringify(v ?? null)) // vm objects come from another realm
const FAST = 1000 // the real 600000 would make every case slow

// One Chrome profile: its own local storage (where its keys live), the records passed in.
function profile() {
    const local = {}
    const pick = keys => Object.fromEntries([].concat(keys).filter(k => k in local).map(k => [k, local[k]]))
    const chrome = {storage: {local: {
        get: async keys => keys == null ? {...local} : pick(keys),
        set: async o => { Object.assign(local, o) },
        remove: async keys => { for (const k of [].concat(keys)) delete local[k] },
    }}}
    const ctx = vm.createContext({URL, crypto, TextEncoder, TextDecoder, btoa, atob, chrome})
    for (const file of ["i18n.js", "messages.js", "match.js", "records-data.js", "vault.js"]) vm.runInContext(src(file), ctx)
    // The key the service worker makes on install, minus the slow KDF.
    ctx.makeKey = async () => {
        const entry = await ctx.createKey(ctx.generateKey(), FAST)
        await ctx.holdKey(entry)
        return entry
    }
    // store.js write: the guard, then the patch written over the records (vault: null kept as null).
    ctx.write = async (records, patch, read = async () => structuredClone(records)) =>
        Object.assign(records, plain(await ctx.sealForWrite(patch, read)))
    // The values this profile can read.
    ctx.open = async records => plain(await ctx.openRecords(ctx.upgradeKeys(records), (await ctx.readKeyring()).keys))
    ctx.held = async () => (await ctx.readKeyring()).keys
    ctx.locked = async records => plain(ctx.listFlows(ctx.upgradeKeys(records))).filter(f => ctx.isLockedFlow(f, heldOf(ctx))).map(f => f.id)
    // lib/vault.ts adoptKey and newKey, minus the UI.
    ctx.adopt = async (records, input) => {
        const data = ctx.upgradeKeys(structuredClone(records))
        const {current} = await ctx.readKeyring()
        await ctx.switchKey(await ctx.matchKey(data.keys, input, current?.id), data, p => ctx.write(records, p))
    }
    ctx.newKey = async records => {
        const entry = await ctx.createKey(ctx.generateKey(), FAST)
        await ctx.switchKey(entry, ctx.upgradeKeys(structuredClone(records)), p => ctx.write(records, p))
        return entry
    }
    ctx.local = local
    return ctx
}
// The ids a profile holds, read synchronously from its storage (for isLockedFlow).
const heldOf = p => new Set([...(p.local.vaultKey ? [p.local.vaultKey.id] : []), ...Object.keys(p.local.oldKeys || {})])

const click = (selector, delay = 0) => ({action: "click", selector, value: "", delay})
const fill = (selector, value, delay = 0) => ({action: "fill", selector, value, delay})
// Plain values as saved before encryption: a fill flow, a click-only flow, and a pre-1.3 page.
const legacy = () => ({
    flows: {"https://a.com/form": {
        f: {name: "Fill", created: 1, steps: [fill("#name", "Ana"), click("#go")]},
        c: {name: "Clicks", created: 2, steps: [click("#ok")]},
    }},
    autos: {"https://b.com": [fill("#q", "old")]},
    maxAttempts: {"https://a.com": 2},
})
const fillValues = records => JSON.stringify(records).match(/"value":"[^"]+"/g)
const KEY_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/

test("generated keys: 8 symbols of the 32-symbol alphabet, about evenly spread", () => {
    const p = profile()
    const counts = {}
    for (let i = 0; i < 4000; i++) {
        const code = p.generateKey()
        assert.match(code, KEY_RE)
        for (const c of code) counts[c] = (counts[c] || 0) + 1
    }
    assert.equal(Object.keys(counts).length, 32, "every symbol shows up")
    // 32000 symbols, 1000 expected each; a biased pick (e.g. modulo over a non-divisor) shows as outliers.
    for (const [c, n] of Object.entries(counts)) assert.ok(n > 820 && n < 1180, `${c}: ${n}`)
})

test("keys are read with or without the dash, any case, spaces around; look-alikes are refused", () => {
    const p = profile()
    assert.equal(p.parseKey("abcd-efgh"), "ABCDEFGH")
    assert.equal(p.parseKey("  ABCDEFGH \n"), "ABCDEFGH")
    assert.equal(p.parseKey("aB2c-D3e4"), "AB2CD3E4")
    for (const bad of ["ABCD-EFG", "ABCD-EFGHJ", "ABCD-EFG0", "ABCD-EFGO", "ABCD-EFG1", "ABCD-EFGI", "ABCD EFGH", ""]) assert.equal(p.parseKey(bad), null, bad)
    assert.equal(p.formatKey("ABCDEFGH"), "ABCD-EFGH")
})

test("v2 format: every value names its key id; the records keep that key's verifier; nothing plain is left", async () => {
    const p = profile()
    const key = await p.makeKey()
    assert.equal(key.id, p.keyIdOf(key.salt))
    assert.match(key.id, /^[A-Za-z0-9_-]{8}$/)
    const records = {}
    await p.write(records, legacy())
    for (const v of fillValues(records)) assert.match(v, new RegExp(`"value":"enc:v2:${key.id}:[^:]+:[^:]+"`))
    assert.deepEqual(records.keys, {[key.id]: {salt: key.salt, iterations: FAST, check: key.check}})
    assert.ok(!JSON.stringify(records).includes("Ana") && !JSON.stringify(records).includes("old"))
    assert.ok(!JSON.stringify(records).includes(key.code) && !JSON.stringify(records).includes(key.key), "the key itself is never stored there")
    assert.equal(p.hasPlainValues(records), false)
    const opened = await p.open(records)
    assert.deepEqual([opened.flows, opened.autos], [legacy().flows, legacy().autos])
    // The same text twice gives two different ciphertexts.
    const twice = await p.sealRecords({flows: {u: {x: {steps: [fill("#a", "same"), fill("#b", "same")]}}}}, key.id, (await p.held()).get(key.id))
    const [one, two] = twice.flows.u.x.steps.map(s => s.value)
    assert.notEqual(one, two)
})

test("the default is 600000 PBKDF2 rounds; a wrong or malformed key is refused", async () => {
    const p = profile()
    const key = await p.createKey("ABCDEFGH")
    assert.equal(key.iterations, 600000)
    const fast = await p.createKey("ABCDEFGH", FAST)
    await assert.rejects(p.unlockVerifier(fast, "ABCD-EFGJ"), {message: "That key doesn't match"})
    await assert.rejects(p.unlockVerifier(fast, "nope"), {message: "That key doesn't match"})
    assert.equal(plain(await p.unlockVerifier(fast, "abcd-efgh")).key, fast.key)
})

test("own passphrase: used exactly as typed (case counts), at least 8 characters; a key still unlocks as before", async () => {
    const p = profile()
    const own = await p.createPassphraseKey("Correct Horse 9", FAST)
    assert.equal(own.kind, "passphrase")
    assert.equal(own.code, "Correct Horse 9")
    const opened = plain(await p.unlockVerifier(own, "Correct Horse 9"))
    assert.equal(opened.key, own.key)
    assert.equal(opened.kind, "passphrase")
    for (const bad of ["correct horse 9", "Correct Horse 9 ", " Correct Horse 9", "CorrectHorse9"])
        await assert.rejects(p.unlockVerifier(own, bad), {message: "That key doesn't match"}, bad)
    await assert.rejects(p.createPassphraseKey("short12", FAST), /at least 8 characters/)
    const key = await p.createKey("ABCDEFGH", FAST)
    const unlocked = plain(await p.unlockVerifier(key, " abcd-efgh "))
    assert.equal(unlocked.key, key.key)
    assert.equal(unlocked.code, "ABCDEFGH")
    assert.equal(unlocked.kind, undefined)
})

test("matchKey takes a key or a passphrase; setting a passphrase reseals like a new key, and a new key switches back", async () => {
    const synced = {}
    const a = profile(), b = profile()
    const keyA = await a.makeKey()
    await b.makeKey()
    await a.write(synced, legacy())
    // A sets its own passphrase (lib/vault.ts setPassphrase): its values move to it.
    const own = await a.createPassphraseKey("my own phrase", FAST)
    await a.switchKey(own, a.upgradeKeys(structuredClone(synced)), patch => a.write(synced, patch))
    assert.equal(a.local.vaultKey.kind, "passphrase")
    assert.equal(a.local.oldKeys[keyA.id], keyA.key)
    assert.deepEqual(Object.keys(synced.keys), [own.id])
    assert.equal(plain(await a.matchKey(synced.keys, "my own phrase")).id, own.id)
    await assert.rejects(a.matchKey(synced.keys, "MY OWN PHRASE"), {message: "That key doesn't match"})
    // B enters the passphrase: it adopts it, as a passphrase.
    await b.adopt(synced, "my own phrase")
    assert.equal(b.local.vaultKey.id, own.id)
    assert.equal(b.local.vaultKey.kind, "passphrase")
    assert.equal(b.local.vaultKey.code, "my own phrase")
    assert.equal((await b.open(synced)).flows["https://a.com/form"].f.steps[0].value, "Ana")
    // "Generate a new key" switches A back to a generated key; B enters it as a key.
    const next = await a.newKey(synced)
    assert.equal(a.local.vaultKey.kind, undefined)
    await b.adopt(synced, b.formatKey(next.code).toLowerCase())
    assert.equal(b.local.vaultKey.id, next.id)
    assert.equal(b.local.vaultKey.kind, undefined)
})

test("install makes the key whatever the records hold; an update or a start only when they use no key", async () => {
    const other = profile()
    await other.makeKey()
    const theirs = {}
    await other.write(theirs, legacy())
    const read = records => async () => structuredClone(records)
    // Install: made even though the records (synced in) use another profile's key.
    const fresh = profile()
    const made = await fresh.ensureOwnKey(read(theirs), true, FAST)
    assert.match(fresh.local.vaultKey.code, KEY_RE)
    assert.equal(made.id, fresh.local.vaultKey.id)
    assert.equal(plain(await fresh.ensureOwnKey(read(theirs), true, FAST)).id, made.id, "never a second one")
    // Update: no key while the records use one this profile can't open (it waits to adopt it)…
    const updated = profile()
    assert.equal(await updated.ensureOwnKey(read(theirs), false, FAST), null)
    assert.equal(updated.local.vaultKey, undefined)
    // …and one made when they use none (clicks only, or nothing).
    assert.ok(await updated.ensureOwnKey(read({flows: {u: {c: {steps: [click("#c")]}}}}), false, FAST))
    assert.match(updated.local.vaultKey.code, KEY_RE)
})

test("mixed keys: only the flows sealed with another profile's key are locked; auto-run skips only those", async () => {
    const synced = {} // Chrome sync: the same records for both profiles, each with its own key
    const a = profile(), b = profile()
    await a.makeKey()
    await b.makeKey()
    await a.write(synced, {flows: {"https://a.com/form": {fa: {created: 1, steps: [fill("#a", "from A")]}, c: {created: 2, steps: [click("#ok")]}}}})
    await b.write(synced, {flows: {...synced.flows, "https://a.com/form": {...synced.flows["https://a.com/form"], fb: {created: 3, steps: [fill("#b", "from B")]}}}})
    assert.deepEqual(Object.keys(synced.keys).sort(), [a.local.vaultKey.id, b.local.vaultKey.id].sort(), "both verifiers kept")
    assert.deepEqual(await a.locked(synced), ["fb"])
    assert.deepEqual(await b.locked(synced), ["fa"])
    assert.deepEqual(plain(await a.openRunSteps(synced, "https://a.com/form")).map(s => [s.selector, s.value]), [["#a", "from A"], ["#ok", ""]])
    assert.deepEqual(plain(await b.openRunSteps(synced, "https://a.com/form")).map(s => [s.selector, s.value]), [["#ok", ""], ["#b", "from B"]])
    // A value that doesn't decrypt (damaged) skips its flow too.
    const damaged = structuredClone(synced)
    damaged.flows["https://a.com/form"].fa.steps[0].value = `enc:v2:${a.local.vaultKey.id}:AAAAAAAAAAAAAAAA:AAAA`
    assert.deepEqual(plain(await a.openRunSteps(damaged, "https://a.com/form")).map(s => s.selector), ["#ok"])
})

test("locked flows can't be edited, renamed, reordered or replaced; deleting one is allowed (lost key)", async () => {
    const synced = {}
    const a = profile(), b = profile()
    await a.makeKey()
    await a.write(synced, legacy())
    await b.makeKey()
    const before = JSON.stringify(synced)
    const fillFlow = synced.flows["https://a.com/form"].f
    const page = synced.flows["https://a.com/form"]
    const tries = {
        "edit a step": {flows: {...synced.flows, "https://a.com/form": {...page, f: {...fillFlow, steps: [fillFlow.steps[0]]}}}},
        "rename": {flows: {...synced.flows, "https://a.com/form": {...page, f: {...fillFlow, name: "x"}}}},
        "reorder": {flows: {...synced.flows, "https://a.com/form": {...page, f: {...fillFlow, created: 9}}}},
        "replace its value": {flows: {...synced.flows, "https://a.com/form": {...page, f: {...fillFlow, steps: [fill("#name", "mine")]}}}},
    }
    for (const [what, patch] of Object.entries(tries)) await assert.rejects(b.write(synced, plain(patch)), /Locked flows can't be changed/, what)
    assert.equal(JSON.stringify(synced), before, "nothing written")
    // New flows of its own and an import (which keeps saved flows) still work.
    await b.write(synced, b.importRecords(synced, {flows: {"https://a.com/form": {f: {name: "Other", created: 1, steps: [click("#z")]}}, "https://z.com": {z: {steps: [fill("#z", "mine")]}}}}))
    assert.deepEqual(synced.flows["https://a.com/form"].f, fillFlow)
    assert.equal((await b.open(synced)).flows["https://z.com"].z.steps[0].value, "mine")
    // Delete (after the "No profile you can reach has this key" confirmation): allowed, and the verifier
    // of a key no value uses anymore goes with it.
    await b.write(synced, b.deleteFlow(synced, "https://a.com/form", "f"))
    await b.write(synced, b.deleteUrl(synced, "https://b.com"))
    assert.equal(synced.flows["https://a.com/form"].f, undefined)
    assert.deepEqual(Object.keys(synced.keys), [b.local.vaultKey.id])
})

test("adopting another profile's key: every value it can open is sealed with it, one key left, old verifiers dropped", async () => {
    const synced = {}
    const a = profile(), b = profile()
    const keyA = await a.makeKey()
    const keyB = await b.makeKey()
    await a.write(synced, {flows: {"https://a.com": {fa: {created: 1, steps: [fill("#a", "from A")]}}}})
    await b.write(synced, {flows: {...synced.flows, "https://b.com": {fb: {created: 2, steps: [fill("#b", "from B")]}}}})
    await assert.rejects(b.adopt(synced, "AAAA-AAAA"), {message: "That key doesn't match"})
    await assert.rejects(b.adopt(synced, keyB.code), {message: "That key doesn't match"}, "its own key isn't another one")
    const faBefore = synced.flows["https://a.com"].fa.steps[0].value
    await b.adopt(synced, " " + b.formatKey(keyA.code).toLowerCase() + " ")
    assert.equal(synced.flows["https://a.com"].fa.steps[0].value, faBefore, "a value already on that key keeps its ciphertext")
    assert.equal(b.local.vaultKey.id, keyA.id, "A's key is B's key now")
    assert.equal(b.local.vaultKey.code, keyA.code, "and Settings shows it")
    assert.equal(b.local.oldKeys[keyB.id], keyB.key, "B's old key kept, only to open what still uses it")
    assert.deepEqual(Object.keys(synced.keys), [keyA.id], "one key, B's verifier dropped")
    for (const v of fillValues(synced)) assert.match(v, new RegExp(`enc:v2:${keyA.id}:`))
    assert.deepEqual(await a.locked(synced), [])
    assert.deepEqual(await b.locked(synced), [])
    assert.equal((await a.open(synced)).flows["https://b.com"].fb.steps[0].value, "from B")
    assert.equal((await b.open(synced)).flows["https://a.com"].fa.steps[0].value, "from A")
})

test("Generate a new key: what this profile can open moves to it; others see it locked until they adopt it", async () => {
    const synced = {}
    const a = profile(), b = profile(), c = profile()
    const keyA = await a.makeKey()
    await c.makeKey()
    await a.write(synced, legacy())
    await c.write(synced, {flows: {...synced.flows, "https://c.com": {fc: {created: 5, steps: [fill("#c", "from C")]}}}})
    await b.adopt(synced, keyA.code) // B shares A's key
    const next = await a.newKey(synced)
    assert.notEqual(next.id, keyA.id)
    assert.deepEqual(Object.keys(synced.keys).sort(), [next.id, c.local.vaultKey.id].sort(), "A's old verifier dropped; C's flow untouched")
    assert.deepEqual((await a.locked(synced)).sort(), ["fc"])
    assert.deepEqual((await b.locked(synced)).sort(), ["0", "f", "fc"], "B: locked until it enters the new key")
    await b.adopt(synced, next.code)
    assert.deepEqual(await b.locked(synced), ["fc"])
    assert.equal((await b.open(synced)).flows["https://a.com/form"].f.steps[0].value, "Ana")
})

test("legacy vault + enc:v1 values move to keys losslessly, with or without the key", async () => {
    // The shape before 1.5.62 (the user's shared file): one vault, values "enc:v1:<iv>:<data>".
    const p = profile()
    const key = await p.createKey("ABCDEFGH", FAST)
    const raw = await p.aesKey(Uint8Array.from(atob(key.key), c => c.charCodeAt(0)))
    const v1 = s => s.replace(/^enc:v2:[^:]+:/, "enc:v1:")
    const sealed = await p.sealRecords(legacy(), key.id, raw)
    const file = plain({...legacy(), ...p.mapFills(sealed, v1), vault: {v: 1, salt: key.salt, iterations: FAST, check: v1(key.check)}})
    for (const v of fillValues(file)) assert.match(v, /"value":"enc:v1:/)
    const original = JSON.stringify(file)
    // Read: relabeled, the same ciphertext, nothing decrypted.
    const up = plain(p.upgradeKeys(file))
    assert.deepEqual(Object.keys(up.keys), [key.id])
    assert.equal(up.flows["https://a.com/form"].f.steps[0].value, "enc:v2:" + key.id + ":" + file.flows["https://a.com/form"].f.steps[0].value.slice(7))
    assert.equal(JSON.stringify(file), original, "the input is never changed")
    // The profile that made the vault (its pre-1.5.62 entry has no id or verifier): everything opens, and
    // the service worker's update saves its id and verifier.
    p.local.vaultKey = {salt: key.salt, key: key.key, code: key.code}
    assert.deepEqual((await p.open(file)).flows, legacy().flows)
    assert.deepEqual((await p.open(file)).autos, legacy().autos)
    await p.ensureOwnKey(async () => structuredClone(file))
    assert.equal(p.local.vaultKey.id, key.id)
    assert.equal(p.local.vaultKey.iterations, FAST, "the vault's round count, not a guess")
    // Its first write of the flows stores the new shape and clears the vault; every value still opens.
    const records = structuredClone(file)
    await p.write(records, p.applyEditor(p.upgradeKeys(records), "https://new.com", "n", {name: "N", steps: [click("#n")], enabled: true, created: 9}))
    assert.equal(records.vault, null)
    assert.deepEqual(Object.keys(records.keys), [key.id])
    assert.equal(JSON.stringify(records).includes("enc:v1:"), false)
    const opened = await p.open(records)
    assert.deepEqual(opened.flows["https://a.com/form"], legacy().flows["https://a.com/form"])
    assert.deepEqual(opened.flows["https://b.com"]["0"].steps, legacy().autos["https://b.com"], "the pre-1.3 page too")
    // A profile without the key: those flows are locked; it adopts the key from the legacy verifier.
    const q = profile()
    assert.deepEqual(await q.locked(file), ["f", "0"])
    await q.adopt(file, "ABCD-EFGH")
    assert.equal(q.local.vaultKey.id, key.id)
    assert.equal(file.vault, null)
    assert.deepEqual((await q.open(file)).flows["https://a.com/form"], legacy().flows["https://a.com/form"])
})

test("no key of its own while the records use keys: plain values are refused, never sealed with a new key", async () => {
    const synced = {}
    const a = profile(), b = profile()
    await a.makeKey()
    await a.write(synced, legacy())
    await assert.rejects(b.write(synced, {flows: {...synced.flows, "https://n.com": {n: {steps: [fill("#n", "B's")]}}}}),
        {message: "This profile has no key: enter another profile's key, or create one in Settings, to save values"})
    assert.equal(b.local.vaultKey, undefined)
    assert.equal(JSON.stringify(synced).includes("B's"), false)
    // Clicks only: fine.
    await b.write(synced, {flows: {...synced.flows, "https://n.com": {n: {steps: [click("#n")]}}}})
    assert.ok(synced.flows["https://n.com"])
})

test("first sharing: the file's key is required when its values use another one; then own values go sealed with it", async () => {
    const b = profile()
    const keyB = await b.makeKey()
    const own = {}
    await b.write(own, legacy())
    const a = profile()
    const keyA = await a.makeKey()
    const file = {}
    await a.write(file, {flows: {"https://a.com": {fa: {created: 1, steps: [fill("#a", "from A")]}}}})
    await assert.rejects(b.recordsToShare(own, file), err => err.needsKey === true && /The shared flows use another key/.test(err.message))
    // No key in the file yet: this profile's becomes the file's.
    const first = plain(await b.recordsToShare(own, {flows: {}}))
    assert.deepEqual(Object.keys(first.keys), [keyB.id])
    // The file's key entered (adoptSharedKey: held), then the values are sealed with it.
    await b.holdKey(plain(await b.matchKey(file.keys, keyA.code)))
    const sent = plain(await b.recordsToShare(own, file))
    assert.deepEqual(Object.keys(sent.keys), [keyA.id])
    for (const v of fillValues(sent)) assert.match(v, new RegExp(`enc:v2:${keyA.id}:`))
    assert.equal((await a.open(sent)).flows["https://a.com/form"].f.steps[0].value, "Ana")
})

test("export decrypts values into the passphrase file; import seals them with the other profile's key", async () => {
    const a = profile(), b = profile()
    await a.makeKey()
    const recordsA = {}
    await a.write(recordsA, legacy())
    // ExportDialog: values decrypted (strictly), the keys left out, then the v1 file as before.
    const {keys, ...rest} = recordsA
    const file = JSON.parse(JSON.stringify(await encryptExport(plain(await a.openRecords(rest, await a.held(), true)), "export pw", FAST)))
    const imported = await decryptExport(file, "export pw")
    assert.equal(imported.keys, undefined)
    assert.equal(b.hasPlainValues(imported), true)
    const keyB = await b.makeKey()
    const recordsB = {flows: {"https://z.com": {z: {steps: [click("#z")]}}}}
    await b.write(recordsB, b.importRecords(recordsB, imported))
    assert.equal(b.hasPlainValues(recordsB), false)
    assert.deepEqual(Object.keys(recordsB.keys), [keyB.id])
    assert.deepEqual((await b.open(recordsB)).flows["https://a.com/form"], legacy().flows["https://a.com/form"])
    // A strict open refuses values it can't decrypt, so an export never holds ciphertext.
    await assert.rejects(a.openRecords(recordsB, await a.held(), true), /can't be decrypted/)
})

test("host-side key rules: verifiers follow the values, conflicts throw", () => {
    const p = profile()
    const v = (salt, iterations = FAST) => ({salt, iterations, check: "x"})
    const records = {flows: {u: {a: {steps: [fill("#a", "enc:v2:AAAAAAAA:i:d")]}}}}
    assert.deepEqual(plain(p.resolveKeys(records, [{AAAAAAAA: v("AAAAAAAAxx"), BBBBBBBB: v("BBBBBBBBxx")}])), {AAAAAAAA: v("AAAAAAAAxx")}, "unused one dropped")
    assert.deepEqual(plain(p.resolveKeys(records, [{AAAAAAAA: v("AAAAAAAAxx")}, {AAAAAAAA: {...v("AAAAAAAAxx"), check: "y"}}])), {AAAAAAAA: v("AAAAAAAAxx")}, "same key, another check: the first wins")
    assert.throws(() => p.resolveKeys(records, [{AAAAAAAA: v("AAAAAAAAxx")}, {AAAAAAAA: v("AAAAAAAAyy")}]), /same id/)
    assert.deepEqual(plain(p.resolveKeys(records, [])), {}, "a lost key: no verifier, nothing thrown")
})

// The key dialog's "news" (lockSignature, promptsForKey) and the icon's badge (lockBadge): pure.
test("the key dialog opens by itself only on a lock situation it wasn't closed on", () => {
    const p = profile()
    const sealed = id => fill("#p", `enc:v2:${id}:aXYx:ZGF0YTE=`)
    const records = keys => ({flows: Object.fromEntries(keys.map((id, i) => [`https://${i}.example/`, {f: {created: i, steps: [sealed(id)]}}]))})
    const stateOf = (keys, held, hasKey = true) => plain(p.lockState(records(keys), new Set(held), hasKey))
    assert.deepEqual(stateOf(["BBBBBBBB", "AAAAAAAA"], ["CCCCCCCC"]), {lockedFlows: 2, needsKey: false, missing: ["AAAAAAAA", "BBBBBBBB"]})
    assert.deepEqual(stateOf(["AAAAAAAA"], ["AAAAAAAA"]), {lockedFlows: 0, needsKey: false, missing: []})
    assert.deepEqual(stateOf(["AAAAAAAA"], [], false), {lockedFlows: 1, needsKey: true, missing: ["AAAAAAAA"]})

    const sig = (keys, held, hasKey) => p.lockSignature(stateOf(keys, held, hasKey))
    assert.equal(sig(["AAAAAAAA"], ["AAAAAAAA"]), "", "nothing locked")
    const one = sig(["AAAAAAAA"], ["CCCCCCCC"])
    assert.equal(sig(["AAAAAAAA", "AAAAAAAA"], ["CCCCCCCC"]), one, "one more flow on the same missing key is the same situation")
    assert.notEqual(sig(["AAAAAAAA", "BBBBBBBB"], ["CCCCCCCC"]), one, "another missing key is news")
    assert.notEqual(sig(["AAAAAAAA"], [], false), one, "no key of its own is news")
    assert.equal(sig(["BBBBBBBB", "AAAAAAAA"], ["CCCCCCCC"]), sig(["AAAAAAAA", "BBBBBBBB"], ["CCCCCCCC"]), "order doesn't matter")

    assert.equal(p.promptsForKey(one, undefined), true, "never closed")
    assert.equal(p.promptsForKey(one, one), false, "closed on this one")
    assert.equal(p.promptsForKey(sig(["AAAAAAAA", "BBBBBBBB"], ["CCCCCCCC"]), one), true, "closed on another one")
    assert.equal(p.promptsForKey("", one), false, "nothing locked")

    assert.deepEqual(plain(p.lockBadge({lockedFlows: 0, needsKey: false})), {text: "", title: "Auto Flow"})
    assert.equal(p.lockBadge({lockedFlows: 1, needsKey: false}).text, "!")
    assert.match(p.lockBadge({lockedFlows: 0, needsKey: true}).title, /needs a key\. Open to enter the key or passphrase/)
    assert.doesNotMatch(p.lockBadge({lockedFlows: 1, needsKey: true}).title, /password/i)
})
