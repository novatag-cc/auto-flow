// Which flow cards ("<url>\n<flowId>") were left open or closed, in this profile's
// localStorage (the side panel and the records page share it).
const KEY = "openFlows"

export function readOpenFlows(): Record<string, boolean> {
    try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {} } catch { return {} }
}

// The flows whose card opened because a recording went to them: once each, so one closed by hand stays closed
// though the cards remount at every step and page.
const recorded = new Set<string>()
export const openedForRecording = (key: string) => recorded.has(key)
export const markOpenedForRecording = (key: string) => { recorded.add(key) }

/** Changes it on a fresh read, as the side panel and a records page can both be open. */
export function updateOpenFlows(change: (open: Record<string, boolean>) => void) {
    const open = readOpenFlows()
    change(open)
    try { localStorage.setItem(KEY, JSON.stringify(open)) } catch { /* the cards start closed next time */ }
}
