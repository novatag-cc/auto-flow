#!/usr/bin/env node
// Lists and plays your saved Auto Flow flows from a script or an AI agent, through Chrome's debugging
// port and the two functions the extension's service worker keeps for that (autoFlowList and autoFlowPlay).
//
//   node agent/autoflow.mjs list <tab url> [--port <n>]
//   node agent/autoflow.mjs play <tab url> <flowId> [--host <exact host>] [--port <n>]
//
// A flow linked to one on another page goes on there, in the same tab or the one it opened, as long as that is
// on a local host, the tab's own one or the one named with --host.
// The tab must already be open at that exact URL, in a Chrome started with --remote-debugging-port
// (9222 unless --port says otherwise). Prints one result (list: one line per flow) and exits 0 only
// on success. Steps' values never leave the extension, and an exception in it is never printed.
// No dependencies: Node 22 or later (built-in fetch and WebSocket).

import {realpathSync} from "node:fs"
import {fileURLToPath} from "node:url"
import {parseArgs} from "node:util"

const EXTENSION = "Auto Flow"
const WORKER = /^chrome-extension:\/\/[a-p]{32}\/src\/service_worker\.js$/
const WAKE_TIMEOUT = 5000
const CALL_TIMEOUT = 15_000 // any CDP answer but a run's end
const PLAY_TIMEOUT = 330_000 // past the extension's own 5 minutes
export const USAGE = "usage: autoflow.mjs list <tab url> [--port <n>] | play <tab url> <flowId> [--host <exact host>] [--port <n>]"

/** Whether a flow may play on that page: always on a local host; on any other http(s) host only
 * when it is exactly the one named with --host (with its port, if the URL has one). */
export function hostAllowed(url, named) {
    const {protocol, hostname, host} = new URL(url)
    if (!/^https?:$/.test(protocol)) return false
    if (/^(localhost|127\.0\.0\.1|\[::1\]|.+\.(localhost|test))$/.test(hostname)) return true
    return !!named && named === host
}

class Stop extends Error {} // its message is the result to print

/** The command line, checked: throws Stop(USAGE) on anything else. */
export function parseCommand(argv) {
    let args, href, port
    try {
        args = parseArgs({args: argv, allowPositionals: true, options: {host: {type: "string"}, port: {type: "string", default: "9222"}}})
        href = new URL(args.positionals[1]).href
        port = Number(args.values.port)
    } catch {
        throw new Stop(USAGE)
    }
    const [command, , flowId, ...extra] = args.positionals
    if (extra.length || !(command === "list" && !flowId || command === "play" && flowId)) throw new Stop(USAGE)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Stop(USAGE)
    return {command, href, flowId, host: args.values.host, port}
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

export async function connect(port = 9222) {
    let url
    try {
        url = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl
    } catch {
        throw new Stop(`NO DEBUG PORT: no Chrome is listening with --remote-debugging-port=${port}`)
    }
    const ws = new WebSocket(url)
    await new Promise((r, j) => {
        ws.onopen = r
        ws.onerror = () => j(new Stop("NO DEBUG PORT: the connection failed"))
    })
    const pending = new Map()
    const listeners = new Set()
    ws.onmessage = e => {
        const m = JSON.parse(e.data)
        if (m.id) pending.get(m.id)?.(m)
        else for (const fn of listeners) fn(m)
    }
    ws.onclose = () => { for (const done of pending.values()) done({error: {}}) }
    let id = 0
    const send = async (method, params = {}, sessionId, timeout = CALL_TIMEOUT) => {
        const msgId = ++id
        let t
        const timer = new Promise(r => { t = setTimeout(r, timeout, null) })
        const answer = new Promise(r => pending.set(msgId, r))
        ws.send(JSON.stringify({id: msgId, method, params, sessionId}))
        const m = await Promise.race([answer, timer])
        clearTimeout(t)
        pending.delete(msgId)
        if (!m) throw new Stop(`TIMEOUT: no answer from Chrome (${method})`)
        if (m.error) throw new Stop(`ERROR: Chrome refused ${method}`)
        return m.result
    }
    const targets = async () => (await send("Target.getTargets")).targetInfos
    const attach = async targetId => (await send("Target.attachToTarget", {targetId, flatten: true})).sessionId
    // The value of an expression. Never the exception: it could quote what the extension holds.
    const evaluate = async (session, expression, timeout) => {
        const r = await send("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true}, session, timeout)
        return r.exceptionDetails ? undefined : r.result.value
    }
    return {ws, send, targets, attach, evaluate, listeners}
}

// A sleeping worker isn't a target. The page's ServiceWorker domain lists every worker of its
// profile, asleep or not, so the ones that could be Auto Flow's are started from there.
async function wake(cdp, page) {
    const started = new Set()
    const session = await cdp.attach(page.targetId)
    cdp.listeners.add(m => {
        if (m.sessionId !== session || m.method !== "ServiceWorker.workerVersionUpdated") return
        for (const {scriptURL} of m.params.versions) {
            if (!WORKER.test(scriptURL) || started.has(scriptURL)) continue
            started.add(scriptURL)
            cdp.send("ServiceWorker.startWorker", {scopeURL: new URL("/", scriptURL).href}, session).catch(() => {})
        }
    })
    await cdp.send("ServiceWorker.enable", {}, session)
}

// The extension's name, raw or localized (the manifest's name is a __MSG_ placeholder).
const IS_AUTO_FLOW = `[chrome.runtime.getManifest().name, chrome.i18n.getMessage("appName")].some(n => n.startsWith(${JSON.stringify(EXTENSION)}))`

// The session of Auto Flow's worker in the page's own profile: profiles of one Chrome share its
// debugging port, each with its own worker.
export async function findWorker(cdp, page) {
    const sessions = new Map()
    let old = false
    let woke = false
    for (const end = Date.now() + WAKE_TIMEOUT; Date.now() < end; await sleep(200)) {
        for (const t of await cdp.targets()) {
            if (t.type !== "service_worker" || t.browserContextId !== page.browserContextId || !WORKER.test(t.url)) continue
            if (!sessions.has(t.targetId)) sessions.set(t.targetId, await cdp.attach(t.targetId))
            const session = sessions.get(t.targetId)
            const kind = await cdp.evaluate(session, `${IS_AUTO_FLOW} && typeof autoFlowPlay`)
            if (kind === "function") return session
            if (kind) old = true // or its script is still loading: look again
        }
        if (!woke && !old) await wake(cdp, page)
        woke = true
    }
    throw new Stop(old
        ? "EXTENSION TOO OLD: update Auto Flow in that profile (chrome://extensions)"
        : "EXTENSION NOT FOUND: Auto Flow isn't installed or enabled in that tab's Chrome profile")
}

const RESULTS = {
    locked: "LOCKED",
    "no-access": "NO ACCESS",
    "flow-not-found": "FLOW NOT FOUND on this page",
    "several-flows": "SEVERAL FLOWS on this page have that id",
    "several-tabs": "SEVERAL TABS at that URL",
    "no-steps": "NO STEPS: the flow is empty",
    "tab-moved": "TAB MOVED: it is no longer at that URL, nothing ran",
    "other-host": "HOST NOT ALLOWED: the flow went to another host, and nothing ran there",
    busy: "BUSY: Auto Flow is already recording or playing in that tab",
}

/** What a play prints, from autoFlowPlay's result. */
export function playResult(r) {
    const {end, ran, total} = r || {}
    if (end === "done" && ran === total) return {out: `DONE ${ran}/${total}`, ok: true}
    if (end === "failed") return {out: `FAILED step ${r.step}/${total}: ${r.reason}`}
    if (RESULTS[end]) return {out: RESULTS[end]}
    const after = total ? ` after ${ran}/${total} steps` : ""
    if (end === "navigated") return {out: `NAVIGATED${after}: the page went away before the flow ended`}
    if (end === "stopped") return {out: `STOPPED${after}: by the user, on the page`}
    if (end === "timeout") return {out: `TIMEOUT${after}: the run was stopped`}
    return {out: `ERROR${after}: the extension could not finish the run`}
}

/** One line per flow, from autoFlowList's result: id, name (when it has one), steps, locked. */
export const listLine = f => [f.id, f.name, `${f.steps} steps`, f.locked ? "locked" : "unlocked"].filter(Boolean).join("\t")

/** @returns {Promise<{out: string, ok?: boolean}>} */
export async function main(argv) {
    let cdp
    try {
        const {command, href, flowId, host, port} = parseCommand(argv)
        cdp = await connect(port)
        const [page, another] = (await cdp.targets()).filter(t => t.type === "page" && t.url === href)
        if (!page) throw new Stop("NO TAB at that URL")
        if (another) throw new Stop("SEVERAL TABS at that URL")
        if (command === "play" && !hostAllowed(page.url, host)) throw new Stop("HOST NOT ALLOWED")

        const session = await findWorker(cdp, page)
        const url = JSON.stringify(href)
        if (command === "play") return playResult(await cdp.evaluate(session, `autoFlowPlay(${url}, ${JSON.stringify(flowId)}, ${JSON.stringify(host)})`, PLAY_TIMEOUT))
        const flows = await cdp.evaluate(session, `autoFlowList(${url})`)
        if (!flows) throw new Stop("ERROR: the extension could not read its flows")
        return {out: flows.map(listLine).join("\n") || "NO FLOWS", ok: true}
    } catch (err) {
        return {out: err instanceof Stop ? err.message : "ERROR: unexpected failure"}
    } finally {
        cdp?.ws.close()
    }
}

// realpath: the script may be reached through a symlink.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const {out, ok} = await main(process.argv.slice(2))
    console.log(out)
    process.exit(ok ? 0 : 1)
}
