// Popup components rendered to HTML (react-dom/server), bundled on the fly with rolldown (vite's
// bundler), with a stubbed chrome. Usage: node --test test/ui.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import path from "node:path"
import assert from "node:assert/strict"
import {build} from "rolldown"
import {STORE_EXTENSION_ID} from "../native/install.mjs"

const root = path.resolve(import.meta.dirname, "..")
// Inside node_modules so the bundle's imports of react and Mantine resolve; removed after loading.
fs.mkdirSync(path.join(root, "node_modules/.cache"), {recursive: true})
const dir = fs.mkdtempSync(path.join(root, "node_modules/.cache/ui-test-"))
const entry = path.join(dir, "entry.tsx")
fs.writeFileSync(entry, `
import React from "react"
import {renderToStaticMarkup} from "react-dom/server"
import {MantineProvider} from "@mantine/core"
import UrlRow from ${JSON.stringify(path.join(root, "src/popup/components/UrlRow.tsx"))}
import UrlBar from ${JSON.stringify(path.join(root, "src/popup/components/flows/UrlBar.tsx"))}
export const renderBar = (props: any) => renderToStaticMarkup(<MantineProvider><UrlBar address="https://a.com/x" tabUrl="https://a.com/x" {...props}/></MantineProvider>)
import UrlFlows from ${JSON.stringify(path.join(root, "src/popup/components/flows/UrlFlows.tsx"))}
export const renderFlows = (props: any) => renderToStaticMarkup(<MantineProvider><UrlFlows url="https://a.com/x" tabUrl="https://a.com/x" {...props}/></MantineProvider>)
export {markOpenedForRecording} from ${JSON.stringify(path.join(root, "src/popup/lib/openFlows.ts"))}
// The stores' hooks have no server snapshot, as the extension never renders on one.
const sync = React.useSyncExternalStore
React.useSyncExternalStore = (subscribe, get) => sync(subscribe, get, get)
import SiteTitle from ${JSON.stringify(path.join(root, "src/popup/components/SiteTitle.tsx"))}
// Runs the title's effect by hand, as effects don't run in rendered HTML. Returns its ref.
export const mountTitle = (url: string, element: any) => {
    const {useRef, useEffect} = React, ref = {current: element}
    let effect = () => {};
    (React as any).useRef = () => ref;
    (React as any).useEffect = (run: any) => { effect = run }
    try { SiteTitle({url}) } finally { Object.assign(React, {useRef, useEffect}) }
    effect()
    return ref
}
import RateStars from ${JSON.stringify(path.join(root, "src/popup/components/RateStars.tsx"))}
export const renderStars = () => renderToStaticMarkup(<MantineProvider><RateStars/></MantineProvider>)
import FlowLink, {FlowLinkChoice} from ${JSON.stringify(path.join(root, "src/popup/components/flows/FlowLink.tsx"))}
export const renderLink = (props: any) => renderToStaticMarkup(<MantineProvider><FlowLink {...props}/></MantineProvider>)
export const renderChoice = (props: any) => renderToStaticMarkup(<MantineProvider><FlowLinkChoice {...props}/></MantineProvider>)
// The links' trash buttons' clicks, as nothing can be clicked in rendered HTML.
import jsxRuntime from "react/jsx-runtime"
export const removeLinks: (() => void)[] = []
for (const make of ["jsx", "jsxs"] as const) {
    const create = jsxRuntime[make] as any;
    (jsxRuntime as any)[make] = (type: any, props: any, key: any) => {
        if (props?.["aria-label"] === "Remove the link" && !removeLinks.includes(props.onClick)) removeLinks.push(props.onClick)
        return create(type, props, key)
    }
}
import StepRow from ${JSON.stringify(path.join(root, "src/popup/components/flows/StepRow.tsx"))}
export const renderStep = (row: any) => renderToStaticMarkup(<MantineProvider><StepRow canPick canFill dragProps={{}} gripProps={null} arrowProps={null} row={{id: "r", value: "", delay: 0, invalid: {}, ...row}} {...{} as any}/></MantineProvider>)
export * as links from ${JSON.stringify(path.join(root, "src/popup/lib/links.ts"))}
export * as vaultState from ${JSON.stringify(path.join(root, "src/popup/lib/vault.ts"))}
export * as tabTools from ${JSON.stringify(path.join(root, "src/popup/lib/tab.ts"))}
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
const {render: renderRow, renderLink, renderChoice, removeLinks, mountTitle, renderStep, renderBar, renderFlows, markOpenedForRecording, renderStars, links, vaultState, tabTools} = await import(out)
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

// Rendered as in the side panel's width.
function narrow(render) {
    globalThis.window = {matchMedia: () => ({matches: true})}
    try { return render() } finally { delete globalThis.window }
}
const pageFlows = {flows: {"https://a.com/x": Object.fromEntries(["one", "two"].map((id, i) => [id, {name: id, created: i + 1, steps: [{action: "click", selector: "#" + id, value: "", delay: 0}]}]))}}

test("Add flow: the icon alone in a narrow panel, named all the same; Play all has no noun", () => {
    assert.match(renderBar({count: 2, ownCount: 2}), />Play all<[^]*>Add flow</)
    const html = narrow(() => renderBar({count: 2, ownCount: 2}))
    assert.match(html, /aria-label="Add flow"/)
    assert.doesNotMatch(html, />Add flow</)
})

test("a closed card: step count, Delete, Play, with their labels; while it plays a spinner in the play icon's box", () => {
    const html = renderFlows({initialData: pageFlows})
    assert.match(html, />1 step<[^]*aria-label="Delete flow"[^]*>Delete<[^]*aria-label="Play this flow"[^]*>Play</)
    assert.doesNotMatch(html, /mantine-Loader-root/)
    const box = /<div style="([^"]*)" class="[^"]*mantine-Center-root[^"]*">/
    const playing = renderFlows({initialData: pageFlows, playing: "https://a.com/x\none"})
    assert.match(playing, /mantine-Loader-root/)
    assert.equal(box.exec(playing)[1], box.exec(html)[1])
})

test("the card of the flow a recording went to shows open, the others as they were; only the first time", () => {
    const open = props => renderFlows({initialData: pageFlows, ...props}).match(/aria-expanded="\w+"/g).map(m => m.includes("true"))
    const recording = {url: "https://a.com/x", id: "two"}
    assert.deepEqual(open({}), [false, false])
    assert.deepEqual(open({playing: "record", recording}), [false, true])
    markOpenedForRecording("https://a.com/x\ntwo")
    assert.deepEqual(open({playing: "record", recording}), [false, false], "closed by hand since")
})

test("every Mantine component the UI uses has its styles loaded (main.tsx), or it shows unstyled", () => {
    const styles = path.join(root, "node_modules/@mantine/core/styles")
    const files = fs.readdirSync(path.join(root, "src/popup"), {recursive: true}).filter(file => /\.tsx?$/.test(file))
        .map(file => fs.readFileSync(path.join(root, "src/popup", file), "utf8"))
    const used = new Set(files.flatMap(text => [...text.matchAll(/import \{([^}]*)\} from "@mantine\/core"/g)].flatMap(m => m[1].split(",").map(name => name.trim()))))
    const loaded = fs.readFileSync(path.join(root, "src/popup/main.tsx"), "utf8")
    const missing = [...used].filter(name => fs.existsSync(path.join(styles, name + ".css")) && !loaded.includes(`styles/${name}.css"`))
    assert.deepEqual(missing, [])
})

test("the stars: five empty links, all to the same store page, whichever star", () => {
    const links = renderStars().match(/<a [^>]*>/g)
    assert.equal(links.length, 5)
    assert.deepEqual([...new Set(links.map(a => /href="([^"]*)"/.exec(a)[1]))], [`https://chromewebstore.google.com/detail/${STORE_EXTENSION_ID}/reviews`])
    assert.ok(links.every(a => a.includes('target="_blank"') && !a.includes("picked")))
    assert.match(links[0], /aria-label="Rate 1 star on the Chrome Web Store"/)
    assert.match(links[4], /aria-label="Rate 5 stars on the Chrome Web Store"/)
})

const fill = (selector, value) => ({action: "fill", selector, value, delay: 0})
const {createKey, holdKey, sealRecords, aesKey} = globalThis
const raw = entry => aesKey(Uint8Array.from(atob(entry.key), c => c.charCodeAt(0)))

const B = {url: "https://a.com/b", id: "b", name: "Checkout", steps: [{}, {}], created: 1, disabled: true}
test("a link's card, in either direction: one read-only line with the other page, the flow's name and steps", () => {
    for (const label of ["comes from", "continues at"]) {
        const card = renderLink({label, flow: B, onRemove() {}})
        for (const text of ["2 steps", "another address", `title="${label} https://a.com/b · Checkout · 2 steps"`, 'aria-label="Remove the link"']) assert.ok(card.includes(text), text)
        assert.doesNotMatch(card, /<input|<select|step-arrow/)
        assert.match(card, /tabler-icon-trash/)
        assert.doesNotMatch(card, /tabler-icon-x/)
        assert.doesNotMatch(renderLink({label, flow: B}), /Remove the link/, "the flow that holds it is locked")
    }
})

test("a redirect without a link: the flows to continue in at its page", () => {
    const choice = renderChoice({url: B.url, choices: [B]})
    for (const text of ["continue at", "New flow", "Checkout"]) assert.ok(choice.includes(text), text)
})

// What the list shows, top to bottom: the link cards by their label, the arrows and the flows.
const order = html => [...html.matchAll(/class="flow-arrow"|title="(comes from|continues at) ([^ ]*)|(continue at) <|class="[^"]*flow-closed|class="[^"]*flow-row/g)]
    .map(([m, label, url]) => m.includes("flow-arrow") ? "↓" : label ? `${label} ${url.split("/").at(-1)}` : m.includes("continue at") ? "choose" : m.includes("flow-closed") ? "flow" : "[").join(" ")
const click = selector => ({action: "click", selector, value: "", delay: 0})
const at = (url, id) => ({url, id})
const X = "https://a.com/x", Y = "https://a.com/y", Z = "https://a.com/z"
const linkedPages = () => ({flows: {
    [Y]: {y1: {name: "Y one", created: 1, steps: [click("#y")], next: at(X, "one")}, y2: {name: "Y two", created: 2, steps: [click("#y")], next: at(X, "one")}},
    [X]: {
        one: {name: "One", created: 3, steps: [click("#a")], next: at(Z, "z")},
        two: {name: "Two", created: 4, steps: [{action: "redirect", selector: "/z", value: "", delay: 0}]},
        three: {name: "Three", created: 5, steps: [click("#c")]},
    },
    [Z]: {z: {name: "Z", created: 6, steps: [click("#z")], next: at(X, "three")}},
}})

test("link cards stand in the list like flows: one arrow between any two neighbours, none between the sources of one flow", () => {
    assert.equal(order(renderFlows({initialData: linkedPages()})),
        "[ comes from y comes from y ↓ flow ↓ continues at z ↓ [ flow ↓ choose ↓ [ comes from z ↓ flow")
    assert.equal(order(renderFlows({initialData: pageFlows})), "[ flow ↓ [ flow")
})

test("the trash on \"comes from\" takes away the source's link, and no flow", async () => {
    records = linkedPages()
    removeLinks.length = 0
    renderFlows({initialData: structuredClone(records)})
    assert.equal(removeLinks.length, 4, "two sources and a link on the first flow, a source on the last")
    removeLinks.at(-1)()
    await new Promise(resolve => setTimeout(resolve, 50))
    const {flows} = records
    assert.equal(flows[Z].z.next, undefined)
    assert.deepEqual([flows[Y].y1.next, flows[X].one.next], [at(X, "one"), at(Z, "z")], "the other links stay")
    assert.deepEqual(Object.values(flows).map(page => Object.keys(page).length), [2, 3, 1])
    assert.equal(order(renderFlows({initialData: records})).includes("comes from z"), false)
})

test("a locked source's link can't be removed from the other end", () => {
    const data = linkedPages()
    data.flows[Z].z.steps.push(fill("#v", "enc:v2:OTHERkey:aXYx:ZGF0YTE="))
    removeLinks.length = 0
    assert.match(renderFlows({initialData: data}), /comes from https:\/\/a\.com\/z/)
    assert.equal(removeLinks.length, 3)
})

test("link cards have the flows' grip, not when the flow that holds the link is locked", () => {
    const grips = data => renderFlows({initialData: data}).match(/aria-label="Move the link/g)?.length
    const data = linkedPages()
    assert.equal(grips(data), 4)
    data.flows[Z].z.steps.push(fill("#v", "enc:v2:OTHERkey:aXYx:ZGF0YTE="))
    assert.equal(grips(data), 3)
})

// The flows listed on page X (One, Two, Three), a card dropped in slot at, and the links as then saved.
const drop = (side, holder, at, locked) => {
    const data = linkedPages(), flows = globalThis.listFlows(data), shown = flows.filter(f => f.url === X)
    const link = links.linkOf(flows, links.linkKey(side, holder))
    const flow = links.dropFlow(shown, link, at, f => f.id === locked)
    if (!flow) return null
    const after = links.movedTo(link, flow)
    const saved = {...data, ...links.relink(data, link, after)}
    assert.deepEqual(globalThis.listFlows(saved).map(({next, ...f}) => f), flows.map(({next, ...f}) => f), "only links change")
    assert.equal(links.linkSlot(shown, after), at)
    return Object.fromEntries(globalThis.listFlows(saved).map(f => [f.id, f.next?.id]))
}

test("\"continues at\" moves to the flow above the drop, unless that one has a link or is locked", () => {
    assert.deepEqual(drop("next", at(X, "one"), 2), {y1: "one", y2: "one", one: undefined, two: "z", three: undefined, z: "three"})
    assert.equal(drop("next", at(X, "one"), 0), null, "no flow above")
    assert.equal(drop("next", at(X, "one"), 1), null, "where it was")
    assert.equal(drop("next", at(X, "one"), 2, "two"), null, "locked")
    const data = linkedPages()
    data.flows[X].two.next = at(Y, "y1")
    const flows = globalThis.listFlows(data)
    assert.equal(links.dropFlow(flows.filter(f => f.url === X), links.linkOf(flows, links.linkKey("next", at(X, "one"))), 2, () => false), null, "has its own")
})

test("\"comes from\" moves to the flow below the drop, unless that one is locked", () => {
    assert.deepEqual(drop("from", at(Y, "y1"), 2), {y1: "three", y2: "one", one: "z", two: undefined, three: undefined, z: "three"})
    assert.equal(drop("from", at(Y, "y1"), 0), null, "where it was")
    assert.equal(drop("from", at(Y, "y1"), 3), null, "no flow below")
    assert.equal(drop("from", at(Y, "y1"), 1, "two"), null, "locked")
})

test("a link moved on records that changed meanwhile: nothing is written over", () => {
    const data = linkedPages()
    const before = {side: "next", holder: at(X, "one"), to: at(Z, "z")}, after = {...before, holder: at(X, "two")}
    data.flows[X].two.next = at(Y, "y1")
    assert.deepEqual(links.relink(data, before, after), {}, "the new holder got a link")
    delete data.flows[X].two
    assert.deepEqual(links.relink(data, before, after), {}, "the new holder is gone")
})

test("a redirect step: a URL and where it opens, no Target; a bad address says so", () => {
    const html = renderStep({action: "redirect", selector: "/b", target: "blank"})
    assert.match(html, />URL</)
    assert.match(html, /<option[^>]*value="blank"[^>]*selected|<option selected[^>]*value="blank"/)
    assert.doesNotMatch(html, /Pick element|Use an http/)
    assert.match(renderStep({action: "redirect", selector: "javascript:alert(1)"}), /Use an http/)
    assert.match(renderStep({action: "click", selector: "#a"}), /Pick element/)
})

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

test("the panel's Target: one at a time, unlocked, ended by typing or anything else in the panel", async () => {
    const session = {}, onMessage = new Set()
    let picking = 0, starts = 0
    const field = () => ({isConnected: true, closest: () => null})
    const other = field()
    const doc = globalThis.document = Object.assign(new EventTarget(), {activeElement: null})
    const fire = (type, target) => doc.dispatchEvent(Object.defineProperty(new Event(type), "target", {value: target}))
    const wait = (ms = 60) => new Promise(r => setTimeout(r, ms))
    // The page's word, which the worker (clearing the entry) and the panel get.
    const say = message => {
        if (message.type === "play-ended") setTimeout(() => { delete session["playing:0"] }, 10)
        let taken
        for (const listener of [...onMessage]) listener(message, {tab: {id: 0}}, answer => { taken = answer })
        return taken
    }
    const end = () => { picking = 0; say({type: "play-ended", which: "pick"}) }
    chrome.runtime.onMessage = {addListener: l => onMessage.add(l), removeListener: l => onMessage.delete(l)}
    chrome.storage.session = {get: async () => ({...session}), set: async o => { Object.assign(session, o) }, remove: async key => { delete session[key] }}
    chrome.scripting = {executeScript: async ({files, func}) => {
        if (files) picking = ++starts
        else if (/autoFlowStop/.test(String(func))) {
            const was = !!picking
            if (was) end()
            return [{result: was}]
        }
        return [{result: !!picking}]
    }}
    const {targetFromPanel, stopPlaying, locksPanel} = tabTools
    assert.equal(locksPanel("pick"), true, "one this panel didn't start")

    let target = targetFromPanel({}, field())
    await wait()
    assert.equal(locksPanel("pick"), false)
    assert.equal(locksPanel("record"), true)
    assert.equal(say({type: "picked", selector: "#a"}), true)
    end()
    assert.equal(await target, "#a")

    target = targetFromPanel({}, field())
    await wait()
    await stopPlaying(0)
    assert.equal(await target, null, "Stop, Esc")

    const typed = field()
    target = targetFromPanel({}, typed)
    await wait()
    fire("pointerdown", typed)
    fire("focusin", typed)
    await wait()
    assert.ok(picking, "pressing in its own field goes on")
    fire("input", typed)
    assert.equal(await target, undefined, "typing ends it")
    assert.equal(picking, 0)

    target = targetFromPanel({}, field())
    await wait()
    fire("pointerdown", other)
    fire("focusin", other)
    await wait()
    assert.ok(picking, "a press ends it only when released, so the click lands")
    fire("pointerup", other)
    assert.equal(await target, undefined)

    starts = 0
    const first = targetFromPanel({}, field())
    await wait()
    fire("pointerdown", other)
    const second = targetFromPanel({}, field())
    for (let i = 0; i < 100 && starts < 2; i++) {
        await wait(1)
        if (starts === 1 && session["playing:0"]) fire("pointerup", other) // released while the next one may be starting
    }
    assert.equal(await first, undefined, "another field's Target ends this one")
    await wait()
    assert.deepEqual([starts, picking], [2, 2], "and starts once")
    assert.equal(say({type: "picked", selector: "#b"}), true)
    end()
    assert.equal(await second, "#b")

    const redrawn = field()
    target = targetFromPanel({}, redrawn)
    await wait()
    redrawn.isConnected = false
    assert.equal(say({type: "picked", selector: "#c"}), undefined, "no card to take it: the picker saves it")
    end()
    assert.equal(await target, null)
    assert.equal(onMessage.size, 0)
})

test("Stop or Esc while Target is still starting leaves nothing running on the page", async () => {
    const session = {}
    let picking = false, injected = 0
    // What runs in the page: the scripts start the picker, Stop's function ends it.
    const start = async (duringSave, duringInjection) => {
        injected = 0
        chrome.storage.session = {set: async o => { Object.assign(session, o) }, remove: async key => { delete session[key] }}
        chrome.scripting = {executeScript: async ({files, func}) => {
            if (files) {
                duringInjection?.()
                injected++
                picking = true
            } else if (/autoFlowStop/.test(String(func))) {
                const was = picking
                picking = false
                return [{result: was}]
            }
            return [{result: picking}]
        }}
        return tabTools.startOnPage("pick", {}, async () => duringSave?.() ?? true)
    }
    const stop = () => { tabTools.stopPlaying(0) }

    assert.equal(await start(), true)
    assert.equal(picking, true, "not stopped: it runs")
    assert.equal(Object.keys(session).length, 1, "and the panel stays locked")
    await tabTools.stopPlaying(0)
    assert.equal(picking, false)

    await start(stop)
    assert.deepEqual([injected, picking, session], [0, false, {}], "during the save: never injected")
    await start(null, stop)
    assert.deepEqual([injected, picking, session], [1, false, {}], "during the injection: stopped right after")
    assert.equal(await start(() => false), false, "a failed save starts nothing")
    assert.deepEqual([injected, session], [0, {}])
})

test("a title resized while it goes away doesn't throw", () => {
    let resized
    globalThis.ResizeObserver = class { constructor(run) { resized = run } observe() {} disconnect() {} }
    const element = {textContent: "", scrollWidth: 1, clientWidth: 1}
    const ref = mountTitle("https://a.com/x", element)
    ref.current = null // React clears it before the effect's cleanup disconnects the observer
    assert.doesNotThrow(() => resized())
    assert.equal(element.textContent, "https://a.com/x")
    delete globalThis.ResizeObserver
})
