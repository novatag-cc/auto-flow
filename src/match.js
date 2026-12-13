// @ts-check
// Which page a flow belongs to. Shared by the side panel UI (src/popup) and the content scripts.
// Flows are keyed by a full page URL (origin + path, no query or hash) and only run
// on that exact page, so they can't click buttons on unrelated pages of the same site.
// A "*" in the key is a wildcard (see wildcardPattern).

/** @param {string} url @returns {PageKey} */
function pageKey(url) {
    const u = new URL(url)
    return (u.origin + u.pathname).replace(/\/+$/, "")
}

/** @param {string} url @param {string} filter a page key, maybe with "*" */
function urlMatches(url, filter) {
    const page = pageKey(url)
    filter = filter.replace(/\/+$/, "")
    return filter.includes("*") ? !!wildcardPattern(filter)?.test(page) : page === filter
}

// A wildcard key as a regular expression over page keys, or null when it can match nothing. What a
// "*" matches depends on where it is, so a key that names a site can't match a look-alike one:
// - scheme: http and https only.
// - site: never "/" or ":", so it stays inside the host name; in the last label ("example.*") not
//   "." either. A leading "*." also matches the bare domain, like a Chrome match pattern. ":*" is
//   any port, and "*" alone any site.
// - path: anything, "/" included. "/*" on its own includes the root, which has no path in a page key.
// A key with no path that ends in "*" ("https://example.com*") covers every path of its site.
// A key with no scheme has to start with "*", and means http and https; "*" and "*/login" match any site.
/** @param {string} filter a key with "*", no trailing slash */
function wildcardPattern(filter) {
    const schemeless = !/^[a-z*]*:\/\//i.test(filter)
    const m = /^([a-z*]*):\/\/([^/]*)(.*)$/i.exec(schemeless ? "*://" + filter : filter)
    if (!m || schemeless && filter[0] !== "*") return null
    const [, scheme, site, path] = m
    /** @param {string} text @param {string} star */
    const part = (text, star) => text.split("*").map(s => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(star)
    let host = schemeless ? ".*" : "[^/]*"
    if (site !== "*") {
        const anyPort = site.endsWith(":*")
        const sub = site.startsWith("*.")
        const name = site.slice(sub ? 2 : 0, anyPort ? -2 : undefined)
        const lastLabel = name.lastIndexOf(".") + 1
        host = (sub ? "(?:[^/:]+\\.)?" : "") + part(name.slice(0, lastLabel), "[^/:]*") + part(name.slice(lastLabel), "[^/:.]*")
            + (anyPort ? ":\\d+" : "")
    }
    const rest = path === "/*" ? "(?:/.*)?"
        : !path && site.endsWith("*") ? "(?::\\d+)?(?:/.*)?"
        : part(path, ".*")
    return new RegExp("^(?=https?://)" + part(scheme, "[a-z]*") + "://" + host + rest + "$")
}

// Also loaded as a module by the bundled side panel UI, where declarations aren't global.
Object.assign(globalThis, {pageKey, urlMatches})
