// The other pages of the side panel's site that have flows. Runs in the side panel (and in node for the tests).
import "../../match.js"

const {urlMatches} = globalThis

/** A page key on that origin ("https://a.com"): its root, a path under it, or a wildcard whose origin
 * is written out exactly. One with "*" in the host can't be tied to a single host: false. */
export const onSite = (url: PageKey, origin: string) => url === origin || url.startsWith(origin + "/")

/** The page keys of tabUrl's origin (scheme, host and port, as pageKey keys them) other than the
 * ones the side panel already lists for tabUrl (its own key and wildcards that match it), with how many
 * flows each has, sorted by key (see onSite for wildcards). */
export function otherPages(flows: {url: PageKey}[], tabUrl: string): {url: PageKey, count: number}[] {
    const origin = new URL(tabUrl).origin
    const counts: Record<PageKey, number> = {}
    for (const {url} of flows) {
        if (onSite(url, origin) && !urlMatches(tabUrl, url))
            counts[url] = (counts[url] || 0) + 1
    }
    return Object.keys(counts).sort().map(url => ({url, count: counts[url]}))
}
