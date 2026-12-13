// The side panel's work on its tab: Play, Stop, and starting the picker or the
// recorder there. The file lists are "files: [...]" literals: test/manifest.test.mjs reads them.
import {playingKey} from "./keys.ts"
import {settings} from "./settings.ts"
import {isSealed} from "./vault.ts"
import {IS_POPUP} from "../theme.ts"
import {t} from "./i18n.ts"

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
    // Its helpers first (each is safe to inject again): records-data.js (defaultSettings),
    // overlay.js (the bar) and selector.js (count).
    await chrome.scripting.executeScript({target: {tabId}, files: ["src/records-data.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/script.js"]})
    const [{result}] = await chrome.scripting.executeScript({
        target: {tabId},
        // settings: content scripts can't read chrome.storage.local (see service_worker.js).
        func: (steps: RunStep[], which: PlayWhich, settings: Settings) => {
            if (window.__autoFlowRecording || window.__autoFlowPlaying || window.__autoFlowPicking) return "busy" as const
            window.focus() // from the panel, so the page's own focus and blur events fire
            globalThis.autoFlowRun(steps, {manual: true, which, settings}) // not awaited
            return "started" as const
        },
        args: [steps, which, {...settings}],
    })
    return result!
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
            let r = el.getBoundingClientRect()
            const covered = r.right > innerWidth - popupWidth && r.top < popupHeight
            if (covered || r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth) {
                el.scrollIntoView({block: popupWidth ? "end" : "center", inline: "nearest", behavior: "instant"})
                r = el.getBoundingClientRect()
            }
            const {COLORS} = globalThis.autoFlowOverlay
            const box = document.createElement("div")
            box.id = ID
            box.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;" +
                `border:2px solid ${COLORS.accent};background:${COLORS.accentBg};border-radius:3px;` +
                `top:${r.top}px;left:${r.left}px;width:${r.width}px;height:${r.height}px`
            document.documentElement.append(box)
            // The panel or popup may close without a mouse leave: the mouse back on the page removes it.
            window.addEventListener("mousemove", remove, {capture: true, once: true})
        }, args: [selector, IS_POPUP ? window.innerWidth + 100 : 0, IS_POPUP ? window.innerHeight : 0]})
    }).catch(() => {})
}

/** Whether a manual run, a recording or a pick is on in that tab, asked of the page itself. */
export const isPlaying = (tabId: number) => chrome.scripting.executeScript({target: {tabId}, func: () => !!(window.__autoFlowPlaying || window.__autoFlowRecording || window.__autoFlowPicking)})
    .then(([r]) => r?.result === true, () => false)

/** The panel's Stop: stops the run (or the recording, or the pick) like the bar's Stop; its end then clears the entry. */
export async function stopPlaying(tabId: number) {
    const [{result} = {result: false}] = await chrome.scripting.executeScript({target: {tabId}, func: () => {
        if (!globalThis.autoFlowStop) return false
        globalThis.autoFlowStop()
        return true
    }}).catch(() => [])
    if (!result) await chrome.storage.session.remove(playingKey(tabId)) // nothing left to stop
}

// The page tools: the window global each one reads its target from, and its scripts in load order.
const TOOLS = {
    pick: {global: "__autoFlowPickTarget", files: ["src/store.js", "src/records-data.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/picker.js"]},
    record: {global: "__autoFlowRecordTarget", files: ["src/store.js", "src/records-data.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/recorder.js"]},
} as const
interface ToolTargets { pick: PickTarget; record: RecordTarget }

/** Sets window[name] = value in the tab, then injects files there (in order). */
export async function injectOnTab(tabId: number, name: string, value: unknown, files: readonly string[]) {
    await chrome.scripting.executeScript({
        target: {tabId},
        func: (name: string, value: unknown) => {
            (window as unknown as Record<string, unknown>)[name] = value
            window.focus() // from the panel, so Esc reaches the page
        },
        args: [name, value],
    })
    await chrome.scripting.executeScript({target: {tabId}, files: [...files]})
}

/** Starts the picker or the recorder on the tab. The panel is locked (playingKey) from here on, before the
 * tool is in the page, so no edit made meanwhile can be saved over what it writes. */
export async function startOnPage<K extends keyof ToolTargets>(kind: K, target: ToolTargets[K]) {
    const key = playingKey(TAB_ID)
    const {global, files} = TOOLS[kind]
    try {
        await chrome.storage.session.set({[key]: {which: kind}})
        await injectOnTab(TAB_ID, global, target, files)
    } finally {
        // It couldn't start, or is over already.
        if (!await isPlaying(TAB_ID)) await chrome.storage.session.remove(key)
    }
}
