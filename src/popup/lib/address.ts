// The address typed in the URL bar. Runs in the extension pages (and in node for the tests).
import "../../match.js"
import "../../records-data.js"

const {pageKey, urlMatches, fixedDomain} = globalThis

// Stands in for "*" while the URL parser normalizes the rest: Chrome's would escape a "*" in the host.
const STAR = "auto0flow0star"

/** The page key text names (normalized like pageKey, "*" kept), or what is wrong with it (an i18n key). tabUrl: the
 * page under the side panel, which the key must match (else the flow would leave the list), or null. */
export function parseAddress(text: string, tabUrl: string | null): {key: PageKey, error?: undefined} | {key?: undefined, error: string} {
    const invalid = {error: "address.invalid"}
    const m = /^(\*|https?):\/\/(.+)$/i.exec(text.trim())
    if (!m || text.includes(STAR)) return invalid
    let url: URL
    try { url = new URL(`${m[1] === "*" ? "https" : m[1]}://${m[2].replaceAll("*", STAR)}`) } catch { return invalid }
    if (url.username || url.password || !/^(\[[\da-f:.]+\]|[\w.-]+)$/.test(url.hostname)) return invalid
    const host = url.hostname.replaceAll(STAR, "*")
    if (host.includes("*") && !fixedDomain(host)) return {error: "address.needsDomain"}
    let key = pageKey(url.href).replaceAll(STAR, "*")
    if (m[1] === "*") key = key.replace("https", "*")
    if (tabUrl && !urlMatches(tabUrl, key)) return {error: "address.noMatch"}
    return {key}
}
