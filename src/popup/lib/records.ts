// The records as the extension pages read and write them. Runs in the side panel and the records page.
// The shared plain scripts (also used by content scripts and the service worker) put their helpers
// on globalThis; this hands them to the UI as imports.
import "../../match.js"
import "../../store.js"
import "../../records-data.js"
import {t} from "./i18n.ts"

export const {
    store, pageKey, urlMatches, normalize, listFlows, autorunSteps, deleteFlow, deleteUrl, reorderFlows,
    applyEditor, moveUrl, originOf, importRecords, isRecords, defaultSettings, sitePattern, flowSites,
} = globalThis

/** Called after every write made by this page (the local app's file has no change event). */
export const saveListeners = new Set<() => void>()

// Every read-change-write of the records goes through here, one at a time, so two saves
// started together (auto save, Save all, a reorder) can't read the same records and drop
// each other's change. change gets the fresh records and returns the keys to write; the
// result is the records as written.
let queue: Promise<unknown> = Promise.resolve()
export function updateRecords(change: (fresh: Records) => RecordsPatch): Promise<Records> {
    const run = queue.then(async () => {
        const fresh = await store.get()
        const patch = change(fresh)
        await store.set(patch)
        // The service worker registers auto-run for the sites that need it (and gives back the
        // access of sites with no flow left); sync storage changes reach it by themselves, the
        // local app's file doesn't. The other open side panels read the records again on it too.
        chrome.runtime.sendMessage({type: "autorun-changed"}).catch(() => {})
        saveListeners.forEach(listener => listener())
        return {...fresh, ...patch}
    })
    queue = run.catch(() => {})
    return run
}

/** Once every write asked for so far is done, or failed. */
export const writesDone = () => queue

/** A delete or clear through updateRecords. On failure report gets the message and nothing was
 * written; the result says whether it was. */
export async function deleteRecords(change: (fresh: Records) => RecordsPatch, report: (text: string) => void): Promise<boolean> {
    try {
        await updateRecords(change)
        return true
    } catch (err) {
        report(t("records.cantDelete", {reason: (err as Error).message}))
        return false
    }
}
