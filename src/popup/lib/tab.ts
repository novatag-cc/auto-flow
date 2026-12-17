// The side panel's work on its tab: Play, Stop, and starting the picker or the
// recorder there. The file lists are "files: [...]" literals: test/manifest.test.mjs reads them.
import {playingKey} from "./keys.ts"
import {settings} from "./settings.ts"
import {isSealed} from "./vault.ts"
import {runFlows, store} from "./records.ts"
import {IS_POPUP} from "../theme.ts"
import {t} from "./i18n.ts"

/** What the picker says to the panel. */
type ToTarget = {type: "picked"; selector: string} | {type: "play-ended"; which: PlayWhich}

/** The tab this side panel belongs to (openPanel in service_worker.js puts it in the URL), or the one
 * under the popup (read by loadTab, before anything renders); 0 on the records page. */
export let TAB_ID = Number(new URLSearchParams(location.search).get("tab"))
export async function loadTab() {
    if (IS_POPUP) TAB_ID = (await chrome.tabs.query({active: true, currentWindow: true}))[0]?.id ?? 0
}
/** Gets the popup out of the way of the page's work; the side panel stays. */
export const closePopup = () => { if (IS_POPUP) window.close() }

/** Starts steps (values already decrypted) on the tab and returns "started", or "busy" when it is already recording or
 * playing. The page's bar shows it and has Stop.
 * which: the Play button that started it, "all" or "<url>\n<flowId>" (see usePlaying). */
export async function playOnTab(steps: RunStep[], which: PlayWhich): Promise<"started" | "busy"> {
    // A value still encrypted means a locked flow: it never runs (the page's runner also drops any
    // value still encrypted, see autoFlowRun in script.js).
    if (steps.some(s => s.action === "fill" && isSealed(s.value)))
        throw new Error(t("tab.locked"))
    const tabId = TAB_ID
    // A tab opened before the extension (re)loaded has no content script; script.js
    // only defines the runner (it skips itself when already there), so injecting it is safe.
    await leaveTarget()
    const key = playingKey(tabId)
    const entry = (await chrome.storage.session.get(key))[key] as PlayingEntry | undefined
    if (entry?.recording || entry?.run || await isPlaying(tabId)) return "busy" // also between two pages
    // What makes the service worker go on with it when the page loads again, or in the flow it continues in.
    const refs = [...new Map(steps.map(({source}) => [`${source!.url}\n${source!.id}`, {url: source!.url, id: source!.id}])).values()]
    const flows = runFlows(await store.get(), refs)
    const run: Run = {by: "play", flows: refs, counts: {}}
    let started = false
    try {
        await chrome.storage.session.set({[key]: {which, run}})
        // Its helpers first (each is safe to inject again): match.js, records-data.js (defaultSettings),
        // overlay.js (the bar) and selector.js (count).
        await chrome.scripting.executeScript({target: {tabId}, files: ["src/match.js", "src/records-data.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/script.js"]})
        const [{result}] = await chrome.scripting.executeScript({
            target: {tabId},
            // settings: content scripts can't read chrome.storage.local (see service_worker.js).
            func: (steps: RunStep[], which: PlayWhich, settings: Settings, flows: RunFlows) => {
                if (window.__autoFlowRecording || window.__autoFlowPlaying || window.__autoFlowPicking) return "busy" as const
                window.focus() // from the panel, so the page's own focus and blur events fire
                globalThis.autoFlowRun(steps, {manual: true, which, settings, flows}) // not awaited
                return "started" as const
            },
            args: [steps, which, {...settings}, flows],
        })
        started = result === "started"
        return result!
    } finally {
        if (!started) await chrome.storage.session.remove(key)
    }
}

let highlighting: Promise<unknown> = Promise.resolve()
/** Outlines the one element selector matches on the active tab, like the picker does, scrolling to it
 * when it is out of view or under the popup (the top right of the page, roughly); null removes the outline. Calls run in order. A page that can't be scripted is left alone. */
export function highlightOnTab(selector: string | null) {
    highlighting = highlighting.then(async () => {
        const tabId = TAB_ID
        if (selector) await chrome.scripting.executeScript({target: {tabId}, files: ["src/i18n.js", "src/overlay.js", "src/selector.js"]})
        await chrome.scripting.executeScript({target: {tabId}, func: (selector: string | null, popupWidth: number, popupHeight: number) => {
            const ID = "__autoFlowHighlight"
            const remove = () => document.getElementById(ID)?.remove()
            remove()
            const el = selector?.trim() ? globalThis.autoFlowSelector.query(selector) : null
            if (!el) return
            const {outline, scrollToView} = globalThis.autoFlowOverlay
            scrollToView(el, popupWidth, popupHeight)
            const {box, to} = outline()
            box.id = ID
            to(el)
            // The panel or popup may close without a mouse leave: the mouse back on the page removes it.
            window.addEventListener("mousemove", remove, {capture: true, once: true})
        }, args: [selector, IS_POPUP ? window.innerWidth + 100 : 0, IS_POPUP ? window.innerHeight : 0]})
    }).catch(() => {})
}

/** Whether a manual run, a recording or a pick is on in that tab, asked of the page itself. */
export const isPlaying = (tabId: number) => chrome.scripting.executeScript({target: {tabId}, injectImmediately: true, func: () => !!(window.__autoFlowPlaying || window.__autoFlowRecording || window.__autoFlowPicking)})
    .then(([r]) => r?.result === true, () => false)

/** Stops what runs in the page; false when nothing does. Doesn't wait for a page still loading. */
const stopOnPage = (tabId: number) => chrome.scripting.executeScript({target: {tabId}, injectImmediately: true, func: () => {
    if (!globalThis.autoFlowStop) return false
    globalThis.autoFlowStop()
    return true
}}).then(([r]) => r?.result === true, () => false)

// The tool startOnPage is bringing to the page: until it is there, only startOnPage can stop it.
let starting: {cancelled: boolean} | null = null

/** The panel's Stop, and Esc in it: stops the run (or the recording, or the pick) like the bar's Stop; its end then clears the entry. */
export async function stopPlaying(tabId: number) {
    if (starting) starting.cancelled = true
    else if (!await stopOnPage(tabId)) await chrome.storage.session.remove(playingKey(tabId)) // nothing left to stop
}

// The page tools: the window global each one reads its target from, and its scripts in load order.
const TOOLS = {
    pick: {global: "__autoFlowPickTarget", files: ["src/store.js", "src/records-data.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/picker.js"]},
    record: {global: "__autoFlowRecordTarget", files: ["src/store.js", "src/records-data.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/recorder.js"]},
} as const
interface ToolTargets { pick: PickTarget; record: RecordTarget }

/** Sets window[name] = value in the tab, then injects files there (in order). focus: gives the page the
 * focus, so Esc reaches it; not for Target, whose field in the panel can still be typed in. */
async function injectOnTab(tabId: number, name: string, value: unknown, files: readonly string[], focus: boolean) {
    await chrome.scripting.executeScript({
        target: {tabId},
        func: (name: string, value: unknown, focus: boolean) => {
            (window as unknown as Record<string, unknown>)[name] = value
            if (focus) window.focus()
        },
        args: [name, value, focus],
    })
    await chrome.scripting.executeScript({target: {tabId}, files: [...files]})
}

/** Starts the picker or the recorder on the tab. The panel is locked (playingKey, locksPanel) from here on, before
 * the tool is in the page, so no edit made meanwhile can be saved over what it writes. save: the flow's
 * unsaved edits, saved first; returns false when that failed and nothing was started. */
export async function startOnPage<K extends keyof ToolTargets>(kind: K, target: ToolTargets[K], save: () => Promise<boolean>) {
    if (kind === "record") await leaveTarget()
    const key = playingKey(TAB_ID)
    const start = starting = {cancelled: false}
    const {global, files} = TOOLS[kind]
    try {
        await chrome.storage.session.set({[key]: {which: kind}})
        if (!await save()) return false
        if (!start.cancelled) await injectOnTab(TAB_ID, global, target, files, kind === "record")
        if (start.cancelled) await stopOnPage(TAB_ID)
        return true
    } finally {
        starting = null
        // It couldn't start, or is over already.
        if (!await isPlaying(TAB_ID)) await chrome.storage.session.remove(key)
    }
}

// Target in the side panel. The panel isn't locked meanwhile: the picker hands the selector over
// ("picked") and the card saves it like any other edit, so the panel stays the only one writing.
// Anything else done in the panel ends it: leave (null while Target is off).
let leave: (() => Promise<unknown>) | null = null
/** Ends the panel's Target, if it is on; resolves once the page is free. */
const leaveTarget = async () => { await leave?.() }

// This panel has started a Target. One it finds on (left by a panel closed meanwhile) still locks it:
// with no card waiting for the selector, the picker saves the step itself.
let targeted = false
/** Whether what runs on the tab locks the panel. */
export const locksPanel = (playing: PlayWhich | null) => !!playing && !(playing === "pick" && targeted)

/** Starts Target for that selector field. Resolves, once it is over, to the selector picked; null when it
 * was stopped or failed (Stop, Esc); undefined when the user went on with something else in the panel: typing in the
 * field, or a press or the focus anywhere else. The window losing the focus to the page is neither. */
export async function targetFromPanel(target: PickTarget, field: HTMLElement): Promise<string | null | undefined> {
    const previous = leaveTarget()
    targeted = true
    let result: string | null | undefined = null
    let finish = () => {}
    const ended = new Promise<void>(resolve => { finish = resolve })
    const leaving = () => {
        if (result === null) result = undefined
        // Only its own start: a late release may come once the next tool is starting.
        if (leave === leaving && starting) starting.cancelled = true
        finish()
        return over
    }
    leave = leaving

    const focusedAtStart = document.activeElement // gets a focus event again with the window
    let pressed = false
    const onPanel = (e: Event) => {
        const el = e.target as Element
        if (e.type === "input" ? el !== field : el === field || el.closest?.(".playing-notice")) return
        if (e.type === "focusin" && (pressed || el === focusedAtStart)) return
        if (e.type !== "pointerdown") return void leaving()
        // Ended only after the click: the notice going away moves everything up, and the button
        // would no longer be under the mouse when it is released.
        pressed = true
        const released = () => setTimeout(leaving)
        document.addEventListener("pointerup", released, {once: true})
        document.addEventListener("pointercancel", released, {once: true})
    }
    const onMessage = (message: ToTarget, sender: chrome.runtime.MessageSender, sendResponse: (taken: true) => void) => {
        if (sender.tab?.id !== TAB_ID) return
        if (message.type === "play-ended" && message.which === "pick") finish()
        // The card was redrawn meanwhile: not taken, so the picker saves the step itself.
        if (message.type !== "picked" || !field.isConnected) return
        if (result === null) result = message.selector
        sendResponse(true)
        finish()
    }
    const run = async () => {
        const events = ["pointerdown", "focusin", "input"]
        events.forEach(type => document.addEventListener(type, onPanel, true))
        try {
            await previous
            if (result === undefined) return
            chrome.runtime.onMessage.addListener(onMessage)
            await startOnPage("pick", target, async () => true)
            if (!await isPlaying(TAB_ID)) finish()
            await ended
            if (result === undefined) await stopOnPage(TAB_ID)
            // The worker clears the entry on the page's word: what starts next must not lose its own to that.
            const key = playingKey(TAB_ID)
            for (let i = 0; i < 40 && (await chrome.storage.session.get(key))[key]; i++) await new Promise(r => setTimeout(r, 25))
        } finally {
            events.forEach(type => document.removeEventListener(type, onPanel, true))
            chrome.runtime.onMessage.removeListener(onMessage)
            if (leave === leaving) leave = null
        }
    }
    const running = run()
    const over = running.catch(() => {}) // whoever waits for it to be over goes on either way
    await running
    return result
}
