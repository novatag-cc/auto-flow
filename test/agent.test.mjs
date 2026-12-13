// The agent client's pure parts: the command line, the host guard and what it prints. Nothing here
// opens a debugging port or touches a browser. Usage: node --test test/agent.test.mjs
import {test} from "node:test"
import assert from "node:assert/strict"
import {USAGE, hostAllowed, listLine, main, parseCommand, playResult} from "../agent/autoflow.mjs"

const PAGE = "http://localhost:4200/login"

test("command line: list, play, --host and --port", () => {
    assert.deepEqual(parseCommand(["list", PAGE]), {command: "list", href: PAGE, flowId: undefined, host: undefined, port: 9222})
    assert.deepEqual(parseCommand(["play", PAGE, "f", "--host", "app.example.com", "--port", "9333"]),
        {command: "play", href: PAGE, flowId: "f", host: "app.example.com", port: 9333})
    for (const argv of [[], ["list"], ["list", "nope"], ["list", PAGE, "f"], ["play", PAGE], ["play", PAGE, "f", "x"],
        ["run", PAGE], ["list", PAGE, "--port", "0"], ["list", PAGE, "--port", "70000"], ["list", PAGE, "--port", "x"],
        ["list", PAGE, "--other"]])
        assert.throws(() => parseCommand(argv), {message: USAGE}, argv.join(" "))
})

test("a bad command line is refused before any connection", async () => {
    const r = await main(["play", PAGE])
    assert.deepEqual(r, {out: USAGE})
})

test("host guard: local hosts always", () => {
    for (const u of ["http://localhost:4200/x", "https://127.0.0.1/", "http://[::1]:3000/", "http://app.localhost/", "https://shop.test/"])
        assert.equal(hostAllowed(u), true, u)
    for (const u of ["http://localhost.evil.com/", "http://localhost@evil.com/", "http://127.0.0.1.nip.io/", "http://mylocalhost/", "file:///tmp/x", "chrome://settings/"])
        assert.equal(hostAllowed(u), false, u)
})

test("host guard: any other host only when named exactly", () => {
    assert.equal(hostAllowed("https://app.example.com/login", "app.example.com"), true)
    assert.equal(hostAllowed("https://app.example.com:8443/", "app.example.com:8443"), true)
    assert.equal(hostAllowed("https://app.example.com/"), false, "not named")
    assert.equal(hostAllowed("https://app.example.com/", ""), false, "named empty")
    assert.equal(hostAllowed("https://app.example.com/", "example.com"), false, "another host named")
    assert.equal(hostAllowed("https://app.example.com:8443/", "app.example.com"), false, "the port is part of it")
    assert.equal(hostAllowed("https://app.example.com/?x=stg.example.com", "stg.example.com"), false)
    assert.equal(hostAllowed("ftp://app.example.com/", "app.example.com"), false, "only http(s)")
})

test("only every step ran is DONE", () => {
    assert.deepEqual(playResult({end: "done", ran: 4, total: 4}), {out: "DONE 4/4", ok: true})
    for (const [r, out] of [
        [{end: "done", ran: 0, total: 4}, /^ERROR after 0\/4/],
        [{end: "failed", step: 3, ran: 2, total: 4, reason: 'no element matches "#x"'}, /^FAILED step 3\/4: no element matches "#x"$/],
        [{end: "navigated", ran: 3, total: 4}, /^NAVIGATED after 3\/4 steps/],
        [{end: "stopped", ran: 1, total: 4}, /^STOPPED after 1\/4/],
        [{end: "timeout", ran: 1, total: 4}, /^TIMEOUT after 1\/4/],
        [{end: "locked"}, /^LOCKED$/], [{end: "no-access"}, /^NO ACCESS$/], [{end: "busy"}, /^BUSY/], [undefined, /^ERROR:/],
    ]) {
        const got = playResult(r)
        assert.match(got.out, out)
        assert.ok(!got.ok)
    }
})

test("list lines", () => {
    assert.equal(listLine({id: "f", name: "Sign in", steps: 4, locked: false}), "f\tSign in\t4 steps\tunlocked")
    assert.equal(listLine({id: "g", name: "", steps: 1, locked: true}), "g\t1 steps\tlocked")
})
