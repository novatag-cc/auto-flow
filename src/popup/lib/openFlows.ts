// Which flow cards ("<url>\n<flowId>") were left open or closed, in this profile's
// localStorage (the side panel and the records page share it).
const KEY = "openFlows"

export function readOpenFlows(): Record<string, boolean> {
    try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {} } catch { return {} }
}

/** Changes it on a fresh read, as the side panel and a records page can both be open. */
export function updateOpenFlows(change: (open: Record<string, boolean>) => void) {
    const open = readOpenFlows()
    change(open)
    try { localStorage.setItem(KEY, JSON.stringify(open)) } catch { /* the cards start closed next time */ }
}
