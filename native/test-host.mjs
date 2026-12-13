// Self-test for the native host: runs host.mjs with this node against a throwaway HOME (never the
// real ~/.config/auto-flow) and checks ping/get/set/merge and watch. host.sh only picks the node binary.
// Usage: node native/test-host.mjs
import {spawn} from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import assert from "node:assert/strict"

const home = fs.mkdtempSync(path.join(os.tmpdir(), "auto-flow-test-"))
const host = spawn(process.execPath, [path.join(import.meta.dirname, "host.mjs")], {env: {...process.env, HOME: home}})

const replies = []
let buffer = Buffer.alloc(0)
host.stdout.on("data", chunk => {
    buffer = Buffer.concat([buffer, chunk])
    while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32LE(0)) {
        replies.push(JSON.parse(buffer.subarray(4, 4 + buffer.readUInt32LE(0))))
        buffer = buffer.subarray(4 + buffer.readUInt32LE(0))
    }
})
host.stderr.pipe(process.stderr)

function frame(msg) {
    const body = Buffer.from(JSON.stringify(msg))
    const header = Buffer.alloc(4)
    header.writeUInt32LE(body.length)
    return Buffer.concat([header, body])
}

const rule = {"https://example.com/login": [{action: "click", selector: "#go", value: "", delay: 0}]}
host.stdin.write(frame({op: "ping"}))
host.stdin.write(frame({op: "get"}))
host.stdin.write(frame({op: "set", data: {autos: rule}}))
host.stdin.write(frame({op: "set", data: {disabled: {"https://example.com/login": true}}}))
host.stdin.write(frame({op: "get"}))
// A profile with A' (same page, one shared step in another key order, one new step), B, and
// its own settings, merged into the file holding A: nothing in the file changes or goes away.
const profile = {
    autos: {
        "https://example.com/login": [{delay: 0, value: "", selector: "#go", action: "click"}, {action: "fill", selector: "#user", value: "me", delay: 0}],
        "https://b.example/": ["#legacy"],
    },
    disabled: {"https://example.com/login": false, "https://b.example/": true},
    maxAttempts: {"https://b.example": 5},
}
host.stdin.write(frame({op: "merge", data: profile}))
host.stdin.write(frame({op: "merge", data: profile}))
// A profile already on several flows per page: same flow "0" with another name and one new
// step, plus a second flow. The file's name wins, the step and the flow are added.
const fill = {action: "fill", selector: "#pass", value: "x", delay: 100}
const multi = {flows: {"https://example.com/login": {
    "0": {name: "Mine", created: 0, steps: [rule["https://example.com/login"][0], fill]},
    "f2": {name: "Flow 2", created: 99, steps: [{action: "click", selector: "#ok", value: "", delay: 100}]},
}}}
host.stdin.write(frame({op: "merge", data: multi}))
// A profile still on the old shape merged after that: its steps land in flow "0", not beside it.
host.stdin.write(frame({op: "merge", data: {autos: {"https://example.com/login": ["#late"]}}}))
host.stdin.write(frame({op: "nope"}))
host.stdin.end()

const code = await new Promise(resolve => host.on("close", resolve))
try {
    for (const r of replies) console.log(JSON.stringify(r))
    assert.equal(code, 0, "host exits cleanly when stdin closes")
    assert.equal(replies.length, 10)
    assert.deepEqual(replies.shift(), {ok: true, data: {version: 1}}, "ping answers")
    assert.deepEqual(replies[0], {ok: true, exists: false, data: {}})
    assert.deepEqual(replies[1], {ok: true, data: {autos: rule}})
    assert.deepEqual(replies[2].data, {autos: rule, disabled: {"https://example.com/login": true}}, "set merges top-level keys")
    assert.deepEqual(replies[3], {ok: true, exists: true, data: replies[2].data})
    // Old one-flow-per-page records come out of a merge as each page's flow "0".
    const union = {
        flows: {
            "https://example.com/login": {"0": {created: 0, disabled: true,
                steps: [rule["https://example.com/login"][0], profile.autos["https://example.com/login"][1]]}},
            "https://b.example/": {"0": {created: 0, disabled: true, steps: ["#legacy"]}},
        },
        autos: {},
        disabled: {},
        maxAttempts: {"https://b.example": 5},
    }
    assert.deepEqual(replies[4], {ok: true, data: union}, "merge migrates, unions steps and keeps the file's settings")
    assert.deepEqual(replies[5], {ok: true, data: union}, "merging the same profile again changes nothing")
    const login = replies[6].data.flows["https://example.com/login"]
    assert.deepEqual(login["0"], {...union.flows["https://example.com/login"]["0"], name: "Mine",
        steps: [...union.flows["https://example.com/login"]["0"].steps, fill]}, "flow 0 gains the new step (and a name it had none of)")
    assert.deepEqual(login.f2, multi.flows["https://example.com/login"].f2, "a flow the file lacked is added whole")
    assert.deepEqual(replies[6].data.flows["https://b.example/"], union.flows["https://b.example/"], "other pages untouched")
    const final = replies[7].data
    assert.deepEqual(final.flows["https://example.com/login"]["0"].steps.at(-1), "#late", "an old record merged late joins flow 0")
    assert.deepEqual(Object.keys(final.flows["https://example.com/login"]).sort(), ["0", "f2"])
    assert.equal(replies[8].ok, false)
    const final2 = replies[7].data
    const onDisk = JSON.parse(fs.readFileSync(path.join(home, ".config/auto-flow/rules.json"), "utf8"))
    assert.deepEqual(onDisk, final2)
    assert.deepEqual(fs.readdirSync(path.join(home, ".config/auto-flow")), ["rules.json"], "no temp file left behind")
    await keysChecks()
    await watchChecks()
    console.log("PASS")
} finally {
    fs.rmSync(home, {recursive: true, force: true})
}

// The keys model (src/vault.js), against a file in the pre-1.5.62 shape: one vault, "enc:v1:" values
// (synthetic, the same shape as a real one). A second host on its own throwaway HOME.
async function keysChecks() {
    const home2 = fs.mkdtempSync(path.join(os.tmpdir(), "auto-flow-test-"))
    try {
        const dir2 = path.join(home2, ".config/auto-flow")
        fs.mkdirSync(dir2, {recursive: true})
        const fillStep = value => ({action: "fill", selector: "#f", value, delay: 0})
        const legacy = {
            vault: {v: 1, salt: "LEGACYsa+t/AAAAAAAAAAA==", iterations: 600000, check: "enc:v1:Y2hr:Y2hr"},
            flows: {"https://a.example/": {f: {name: "Login", created: 1, steps: [fillStep("enc:v1:aXYx:ZGF0YTE="), {action: "click", selector: "#go", value: "", delay: 0}]}}},
            autos: {"https://old.example/": [fillStep("enc:v1:aXYy:ZGF0YTI=")]},
            maxAttempts: {"https://a.example": 2},
        }
        fs.writeFileSync(path.join(dir2, "rules.json"), JSON.stringify(legacy))
        const id = "LEGACYsa" // keyIdOf: the salt's first 8 characters, base64url
        const otherId = "OTHERkey"
        const other = {salt: "OTHERkeySALTSALTSALTSA==", iterations: 600000, check: "enc:v2:OTHERkey:Y2hr:Y2hr"}
        const fromOther = {"https://b.example/": {b: {created: 2, steps: [fillStep("enc:v2:OTHERkey:aXYz:ZGF0YTM=")]}}}
        const replies2 = await run(home2, [
            {op: "set", data: {maxAttempts: {"https://a.example": 3}}},                       // 0: any write moves the file over
            {op: "set", data: {vault: {v: 1, salt: "x", iterations: 1, check: "x"}}},          // 1: an older extension: refused
            {op: "merge", data: {flows: fromOther, keys: {[otherId]: other, UNUSEDid: other}}}, // 2: another key, by merge
            {op: "merge", data: {flows: {"https://c.example/": {c: {created: 3, steps: [fillStep("enc:v2:LEGACYsa:aXY0:ZGF0YTQ=")]}}},
                keys: {[id]: {...other, salt: "LEGACYsaANOTHERSALT0000="}}}},                  // 3: same id, another key: refused
            {op: "set", data: {keys: {}}},                                                      // 4: keys in use are never dropped
            // 5: only a.example's flow left (b.example's deleted): its verifier goes too
            {op: "set", data: {flows: {"https://a.example/": {f: {...legacy.flows["https://a.example/"].f,
                steps: [fillStep("enc:v2:LEGACYsa:aXYx:ZGF0YTE="), legacy.flows["https://a.example/"].f.steps[1]]}}}}},
        ])
        const moved = replies2[0].data
        assert.equal("vault" in moved, false, "the vault is gone")
        assert.deepEqual(moved.keys, {[id]: {salt: legacy.vault.salt, iterations: 600000, check: "enc:v2:LEGACYsa:Y2hr:Y2hr"}})
        assert.equal(moved.flows["https://a.example/"].f.steps[0].value, "enc:v2:LEGACYsa:aXYx:ZGF0YTE=", "same ciphertext, relabeled")
        assert.deepEqual(moved.autos["https://old.example/"], [fillStep("enc:v2:LEGACYsa:aXYy:ZGF0YTI=")], "pre-1.3 values too")
        assert.deepEqual(moved.flows["https://a.example/"].f.steps[1], legacy.flows["https://a.example/"].f.steps[1])
        assert.deepEqual(moved.maxAttempts, {"https://a.example": 3})
        assert.equal(JSON.stringify(moved).includes("enc:v1:"), false)
        assert.match(replies2[1].error, /Update Auto Flow in every profile/)
        assert.deepEqual(Object.keys(replies2[2].data.keys).sort(), [id, otherId].sort(), "a verifier comes in with the values that use it; an unused one doesn't")
        assert.deepEqual(replies2[2].data.flows["https://b.example/"], fromOther["https://b.example/"])
        assert.match(replies2[3].error, /same id/)
        assert.equal(replies2[3 + 1].data.flows["https://c.example/"], undefined, "the refused merge added nothing")
        assert.deepEqual(Object.keys(replies2[4].data.keys).sort(), [id, otherId].sort())
        // 5 replaced flows with only a.example's: b.example's value is gone, so is its verifier.
        assert.deepEqual(Object.keys(replies2[5].data.keys), [id])
        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir2, "rules.json"), "utf8")), replies2[5].data)
    } finally {
        fs.rmSync(home2, {recursive: true, force: true})
    }
}

// Watch mode (a page's connectNative port) on its own throwaway HOME: a save from elsewhere (a temp
// file renamed over the file, as the host saves) comes as one {changed: true}; another file in the
// folder doesn't; the host exits once stdin closes, watch and all.
async function watchChecks() {
    const home3 = fs.mkdtempSync(path.join(os.tmpdir(), "auto-flow-test-"))
    try {
        const child = spawn(process.execPath, [path.join(import.meta.dirname, "host.mjs")], {env: {...process.env, HOME: home3}})
        const out = []
        let buf = Buffer.alloc(0)
        child.stdout.on("data", chunk => {
            buf = Buffer.concat([buf, chunk])
            while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
                out.push(JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0))))
                buf = buf.subarray(4 + buf.readUInt32LE(0))
            }
        })
        child.stderr.pipe(process.stderr)
        const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
        const until = async (test, what) => {
            for (let i = 0; i < 100 && !test(); i++) await wait(20)
            assert.ok(test(), what)
        }
        child.stdin.write(frame({op: "watch"}))
        await until(() => out.length === 1, "watch answers")
        assert.deepEqual(out[0], {ok: true, data: {watching: true}})
        const dir3 = path.join(home3, ".config/auto-flow")
        fs.writeFileSync(path.join(dir3, "other.txt"), "x")
        await wait(400)
        assert.equal(out.length, 1, "another file in the folder isn't a change")
        const tmp = path.join(dir3, "rules.json.1.tmp")
        fs.writeFileSync(tmp, JSON.stringify({flows: {}}))
        fs.renameSync(tmp, path.join(dir3, "rules.json"))
        await until(() => out.length === 2, "a save is sent")
        await wait(400)
        assert.deepEqual(out.slice(1), [{changed: true}], "one notice per save")
        // The one-shot protocol still works on the same port.
        child.stdin.write(frame({op: "get"}))
        await until(() => out.length === 3, "get answers while watching")
        assert.deepEqual(out[2], {ok: true, exists: true, data: {flows: {}}})
        child.stdin.end()
        assert.equal(await new Promise(resolve => child.on("close", resolve)), 0, "the host exits when the port closes")
    } finally {
        fs.rmSync(home3, {recursive: true, force: true})
    }
}

// Runs a host on home with messages, one after another; its replies.
async function run(homeDir, messages) {
    const child = spawn(process.execPath, [path.join(import.meta.dirname, "host.mjs")], {env: {...process.env, HOME: homeDir}})
    const out = []
    let buf = Buffer.alloc(0)
    child.stdout.on("data", chunk => {
        buf = Buffer.concat([buf, chunk])
        while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
            out.push(JSON.parse(buf.subarray(4, 4 + buf.readUInt32LE(0))))
            buf = buf.subarray(4 + buf.readUInt32LE(0))
        }
    })
    child.stderr.pipe(process.stderr)
    for (const m of messages) child.stdin.write(frame(m))
    child.stdin.end()
    assert.equal(await new Promise(resolve => child.on("close", resolve)), 0)
    return out
}
