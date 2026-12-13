// Popup components rendered to HTML (react-dom/server), bundled on the fly with rolldown (vite's
// bundler), with a stubbed chrome. Usage: node --test test/ui.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import path from "node:path"
import assert from "node:assert/strict"
import {build} from "rolldown"

const root = path.resolve(import.meta.dirname, "..")
// Inside node_modules so the bundle's imports of react and Mantine resolve; removed after loading.
fs.mkdirSync(path.join(root, "node_modules/.cache"), {recursive: true})
const dir = fs.mkdtempSync(path.join(root, "node_modules/.cache/ui-test-"))
const entry = path.join(dir, "entry.tsx")
fs.writeFileSync(entry, `
import {renderToStaticMarkup} from "react-dom/server"
import {MantineProvider} from "@mantine/core"
import UrlRow from ${JSON.stringify(path.join(root, "src/popup/components/UrlRow.tsx"))}
import UrlBar from ${JSON.stringify(path.join(root, "src/popup/components/flows/UrlBar.tsx"))}
export const renderBar = (props: any) => renderToStaticMarkup(<MantineProvider><UrlBar address="https://a.com/x" tabUrl="https://a.com/x" {...props}/></MantineProvider>)
export * as vaultState from ${JSON.stringify(path.join(root, "src/popup/lib/vault.ts"))}
export const render = (props: any) => renderToStaticMarkup(<MantineProvider><UrlRow url="https://a.com/x" count={2} onOpen={() => {}} {...props}/></MantineProvider>)
`)

// A stubbed chrome, and a stand-in for store.js (it keeps a store already on globalThis), so the
// popup's vault state can be driven: records, and whether the store writes go to answers.
const local = {}
const area = {
    get: async keys => keys == null ? {...local} : Object.fromEntries([].concat(keys).filter(k => k in local).map(k => [k, local[k]])),
    set: async o => { Object.assign(local, o) },
    remove: async keys => { for (const k of [].concat(keys)) delete local[k] },
}
globalThis.location = {protocol: "chrome-extension:"}
globalThis.chrome = {runtime: {sendMessage: async () => {}}, storage: {sync: area, local: area, onChanged: {addListener() {}, removeListener() {}}}}
let records = {}
let hostDown = false
const writes = []
globalThis.store = {
    get: async () => structuredClone(records),
    readForVault: async () => { if (hostDown) throw new Error("Shared storage unavailable"); return structuredClone(records) },
    // Like store.js: every write goes through the guard (vault.js sealForWrite), which seals plain values.
    set: async patch => {
        const sealed = await globalThis.sealForWrite(patch, async () => structuredClone(records))
        writes.push(sealed)
        Object.assign(records, structuredClone(sealed))
    },
}

const out = path.join(dir, "out.mjs")
await build({input: entry, cwd: root, platform: "node", transform: {jsx: "react-jsx"}, logLevel: "silent",
    output: {file: out, format: "esm"}, external: [/^node:/]})
const {render: renderRow, renderBar, vaultState} = await import(out)
const render = Object.assign(renderRow, {vault: vaultState})
fs.rmSync(dir, {recursive: true, force: true})

test("All records: a URL keeps its Delete button, locked flows or not (deleting asks first)", () => {
    const html = render({onDelete() {}})
    assert.match(html, /aria-label="Delete URL"/)
    assert.doesNotMatch(html, /Locked/)
})

test("the URL bar's address is a labelled input, read-only when one of its flows is locked", () => {
    const html = renderBar({address: "https://*.a.com/*"})
    const input = /<input[^>]*aria-label="Address"[^>]*>/.exec(html)[0]
    assert.match(input, /value="https:\/\/\*\.a\.com\/\*"/)
    assert.doesNotMatch(input, /readOnly/i)
    assert.match(renderBar({addressLocked: true}), /<input[^>]*readOnly/i)
})

test("the URL bar offers to open the address in a tab on the records page only, and never a wildcard", () => {
    assert.doesNotMatch(renderBar({}), /Open in a new tab/)
    assert.match(renderBar({tabUrl: null}), /Open in a new tab/)
    assert.doesNotMatch(renderBar({tabUrl: null, address: "https://*.a.com/*"}), /Open in a new tab/)
})

test("the popup's bar counts the wildcard flows listed, but offers Clear all only for the address's own", () => {
    const html = renderBar({count: 1, ownCount: 0})
    assert.match(html, /This page · 1 flow</)
    assert.doesNotMatch(html, /Clear all/)
    assert.match(renderBar({count: 3, ownCount: 2}), /Clear all/)
})

const fill = (selector, value) => ({action: "fill", selector, value, delay: 0})
const {createKey, holdKey, sealRecords, aesKey} = globalThis
const raw = entry => aesKey(Uint8Array.from(atob(entry.key), c => c.charCodeAt(0)))

test("no key is made and nothing written on open while the store the write would go to does not answer", async () => {
    records = {flows: {"https://a.com": {r: {created: 1, steps: [fill("#a", "plain")]}}}}
    hostDown = true
    writes.length = 0
    await assert.rejects(render.vault.refreshVault(), /Shared storage unavailable/)
    assert.equal(writes.length, 0)
    assert.equal(local.vaultKey, undefined)
    hostDown = false
})

test("an open with this profile's key seals plain values left by an older version", async () => {
    const mine = await createKey("ABCDEFGH", 1000)
    await holdKey(mine)
    records = {flows: {"https://a.com": {merged: {created: 2, steps: [fill("#b", "plain from before")]}}}}
    writes.length = 0
    await render.vault.refreshVault()
    assert.equal(writes.length, 1)
    assert.equal(JSON.stringify(records.flows).includes("plain from before"), false)
    assert.match(records.flows["https://a.com"].merged.steps[0].value, new RegExp(`^enc:v2:${mine.id}:`))
})

test("the key dialog remembers the lock situation it was closed on; the pre-1.5.95 flag counts as closed on the current one", async () => {
    const locked = {flows: {"https://a.com": {x: {created: 3, steps: [fill("#c", "enc:v2:OTHERkey:aXYx:ZGF0YTE=")]}}}}
    records = structuredClone(locked)
    local.keyPromptDismissed = true
    await render.vault.refreshVault()
    const signature = local.keyPromptDismissed
    assert.equal(typeof signature, "string")
    assert.match(signature, /OTHERkey/)
    records = {}
    await render.vault.refreshVault()
    assert.equal("keyPromptDismissed" in local, false, "nothing locked: forgotten")
    records = structuredClone(locked)
    await render.vault.refreshVault()
    assert.equal("keyPromptDismissed" in local, false, "not closed yet")
    await render.vault.dismissKeyPrompt()
    assert.equal(local.keyPromptDismissed, signature, "Not now: this situation")
})
