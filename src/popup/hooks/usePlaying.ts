// Whether a Play started from the side panel still runs on its tab. Runs in the side panel.
import {useEffect, useState} from "react"
import {playingKey} from "../lib/keys.ts"
import {isPlaying} from "../lib/tab.ts"
import {onStorageChange} from "./useChromeStorage.ts"

/** The Play running in that tab ("all" or "<url>\n<flowId>"), or null. Follows the run live, so the
 * side panel unlocks by itself when it ends. An entry the page doesn't confirm (left by a crash) is
 * dropped, so it can't lock the side panel for good. Not a recording's or a run's that goes on after a load:
 * between two documents the page can't confirm it, and the service worker brings it back or drops it. */
export function usePlaying(tabId: number | undefined): PlayWhich | null {
    const [which, setWhich] = useState<PlayWhich | null>(null)
    useEffect(() => {
        if (tabId == null) return
        const key = playingKey(tabId)
        let live = true
        const stop = onStorageChange("session", key, entry => setWhich((entry as {which?: PlayWhich} | undefined)?.which ?? null))
        chrome.storage.session.get(key).then(async ({[key]: entry}) => {
            if (!entry) return
            const {recording, run} = entry as PlayingEntry
            if (!recording && !run && !await isPlaying(tabId)) return chrome.storage.session.remove(key)
            // Read again: the run may have ended (and its change gone by) while the page was asked.
            const {[key]: now} = await chrome.storage.session.get(key)
            if (live) setWhich((now as {which?: PlayWhich} | undefined)?.which ?? null)
        })
        return () => {
            live = false
            stop()
        }
    }, [tabId])
    return which
}
