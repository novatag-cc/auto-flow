// @ts-check
// Storage shared by every Chrome profile on this machine. The records live in a
// JSON file kept by a native messaging host (native/host.mjs); when the host is
// not installed, this uses chrome.storage.sync as before. Reads for display also fall back to it
// when the host fails; writes and key decisions don't (see readFrom and write).
// Every read comes back in the keys shape (upgradeKeys in records-data.js: a legacy vault and its
// "enc:v1:" values are read as keys and "enc:v2:" values).
// Extension pages and the service worker talk to the host directly. Content
// scripts can't use native messaging, so they ask the service worker instead.
// A read that fails everywhere rejects: it never resolves to "no records", so
// callers can't save an empty list over the real data.
// Set on globalThis rather than declared: the picker injects this file again into
// pages that already have it as a content script (a second "const" would throw),
// and the bundled side panel UI imports it as a module and reads it from there.
globalThis.store = globalThis.store || (() => {
    const HOST = "com.autoflow.rules"
    const extensionPage = location.protocol === "chrome-extension:"

    // Same shapes as chrome.storage.sync.get: nothing/null for everything, a key, or a list of keys.
    /** @param {Record<string, any>} data @param {string | string[] | null | undefined} keys @returns {Records} */
    function pick(data, keys) {
        if (keys == null) return data
        /** @type {Record<string, any>} */
        const out = {}
        for (const key of /** @type {string[]} */ ([]).concat(keys)) if (key in data) out[key] = data[key]
        return out
    }

    /** @param {HostRequest} msg @returns {Promise<{ok: true, data: any, exists?: boolean}>} */
    async function call(msg) {
        // Missing while the optional "nativeMessaging" permission isn't granted (Settings >
        // Share flows between profiles). Checked on every call, so granting or removing it
        // takes effect at once, in the service worker too.
        if (!chrome.runtime.sendNativeMessage) throw new Error("native messaging not available")
        const reply = await chrome.runtime.sendNativeMessage(HOST, msg)
        if (!reply?.ok || !reply.data || typeof reply.data !== "object") throw new Error(reply?.error || "bad reply from the native host")
        return reply
    }

    // Sharing is on: the permission is granted and this profile already folded its records into the
    // shared file. From then on the host is the only place records are written.
    const sharingOn = async () => typeof chrome.runtime.sendNativeMessage === "function"
        && !!(await chrome.storage.local.get("migratedToShared")).migratedToShared

    // Each profile folds its own chrome.storage.sync records into the shared file
    // once, the first time the host answers, then marks itself in storage.local.
    // The host's merge only adds (see mergeRecords in src/records-data.js), so profiles with
    // different records all end up in the file. storage.sync is never cleared: it
    // stays the fallback and an extra copy.
    // The file stays on one key: when its values use keys and this profile's key isn't one of them,
    // nothing is merged (recordsToShare in vault.js throws): "sharingNeedsKey" and "sharingError" tell
    // Settings to ask for the file's key, and the merge is tried again on the next read, once this
    // profile adopted it. Until then reads and writes stay in this profile's storage.
    // strict: "write" throws instead of falling back once sharing is on (the write would be refused
    // anyway); "vault" also throws while the permission is granted but the host didn't answer, so a
    // key is never created from this profile's storage when the shared file may use one.
    // Reads for display (no strict) still fall back.
    /** @param {"write" | "vault"} [strict] @returns {Promise<{data: Records, shared: boolean}>} */
    async function readFrom(strict) {
        try {
            const {migratedToShared} = await chrome.storage.local.get("migratedToShared")
            if (migratedToShared) return {data: upgradeKeys((await call({op: "get"})).data), shared: true}
            const file = upgradeKeys((await call({op: "get"})).data)
            let own
            try {
                own = await globalThis.recordsToShare(upgradeKeys(await chrome.storage.sync.get()), file)
            } catch (err) {
                await chrome.storage.local.set({
                    sharingError: String(/** @type {Error} */ (err)?.message || err),
                    sharingNeedsKey: !!(/** @type {{needsKey?: boolean}} */ (err)?.needsKey),
                })
                throw err
            }
            const merged = (await call({op: "merge", data: own})).data
            await chrome.storage.local.set({migratedToShared: true})
            await chrome.storage.local.remove(["sharingError", "sharingNeedsKey"])
            return {data: upgradeKeys(merged), shared: true}
        } catch (err) {
            const granted = typeof chrome.runtime.sendNativeMessage === "function"
            if (strict === "vault" && granted || strict && await sharingOn())
                throw new Error(globalThis.autoFlowI18n.t("shared.storageUnavailableReason", {reason: (/** @type {Error} */ (err)?.message || err)}))
            console.warn("Auto Flow: shared storage unavailable, using this profile's storage", err)
            return {data: upgradeKeys(await chrome.storage.sync.get()), shared: false}
        }
    }
    const readAll = async () => (await readFrom()).data

    // sealForWrite (vault.js, loaded before any write in the worker and the extension pages)
    // encrypts plain values with this profile's key, refuses a change to a locked flow, and writes
    // the verifiers of the keys in use along with the flows.
    // Every read it makes and the write itself use one store: records read from this profile's
    // storage are never written to the shared file, or the other way around.
    /** @param {RecordsPatch} obj */
    async function write(obj) {
        /** @type {boolean | undefined} */
        let shared
        /** @param {boolean} [forKey] */
        const read = async forKey => {
            const r = await readFrom(forKey ? "vault" : "write")
            if (shared !== undefined && shared !== r.shared) throw new Error(globalThis.autoFlowI18n.t("shared.storageChanged"))
            shared = r.shared
            return r.data
        }
        saving++
        try {
            await writeTo(await sealForWrite(obj, read), shared)
        } finally {
            saving--
            savedAt = Date.now()
        }
    }
    // This page's saves under way, and when the last one ended: watch skips the change they cause.
    let saving = 0
    let savedAt = 0

    // While sharing is on, a port to the local app in its watch mode (native/host.mjs): onChange runs
    // when the shared file changes, which no storage event tells (another profile saved). Only while
    // the page is open: Chrome ends the host when the port closes. Started again when sharing turns
    // on; a host that isn't installed or stops answering just ends the port, quietly, until then.
    // The change a save of this page causes (about 200 ms after it ends) is skipped, so it doesn't
    // read the records again over unsaved edits; another profile's save in that second waits for the
    // next change.
    /** @param {() => void} onChange */
    function watch(onChange) {
        /** @type {chrome.runtime.Port | null} */
        let port = null
        const start = async () => {
            if (!await sharingOn() || port || typeof chrome.runtime.connectNative !== "function") return
            const open = port = chrome.runtime.connectNative(HOST)
            open.onMessage.addListener((/** @type {HostReply | HostChange} */ m) => {
                if ("changed" in m && !saving && Date.now() - savedAt > 1000) onChange()
            })
            open.onDisconnect.addListener(() => {
                void chrome.runtime.lastError // not installed, or it stopped: nothing to report
                if (port === open) port = null
            })
            open.postMessage({op: "watch"})
        }
        start().catch(() => {})
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area !== "local" || !("migratedToShared" in changes)) return
            if (changes.migratedToShared.newValue) return void start().catch(() => {})
            port?.disconnect()
            port = null
        })
        addEventListener("pagehide", () => port?.disconnect())
    }

    // shared: where the write's reads came from (undefined: it read nothing), so it lands there too.
    /** @param {RecordsPatch} obj @param {boolean | undefined} shared */
    async function writeTo(obj, shared) {
        if (shared === false) {
            if (await sharingOn()) throw new Error(globalThis.autoFlowI18n.t("shared.storageUnavailable"))
            return chrome.storage.sync.set(obj)
        }
        try {
            await call({op: "set", data: obj})
        } catch (err) {
            // Sharing is on (the permission is granted and the host answered before): a write the
            // host missed must not land in this profile's storage instead, since the next read
            // comes from the host again and the edit would look saved, then vanish. The caller
            // reports the error. The host refusing the write (a key conflict) is never retried here.
            // Without sharing, this profile's storage is the normal place.
            if (shared || await sharingOn()) throw new Error(globalThis.autoFlowI18n.t("shared.storageUnavailableReason", {reason: (/** @type {Error} */ (err)?.message || err)}))
            console.warn("Auto Flow: shared storage unavailable, using this profile's storage", err)
            await chrome.storage.sync.set(obj)
        }
    }

    // ping: the Settings and About pages' check that the host answers; touches no records.
    // readForVault: the records from the store writes go to, or throws (see readFrom), for the pages'
    // own key decisions (adopting or generating a key, encrypting plain values).
    // readShared: the local app's file as it is, before this profile shares (the key it asks for).
    // watch: the page hears of changes to the shared file while it is open (see watch).
    if (extensionPage) return {
        get: async keys => pick(await readAll(), keys),
        set: obj => write(obj),
        readForVault: async () => (await readFrom("vault")).data,
        readShared: async () => upgradeKeys((await call({op: "get"})).data),
        ping: () => call({op: "ping"}),
        watch,
    }

    // Content script: the service worker answers {data} or {error}. No answer at all
    // means a service worker without the handler, so read this profile's storage directly.
    // editSteps (the picker and the recorder): the worker applies edit (editSteps in
    // records-data.js) to the flow in target in one queued read-modify-write, so concurrent
    // saves can't drop each other's step; answers {count}, the flow's steps after it.
    /** @param {StoreRequest} msg @param {() => Promise<any>} local */
    async function ask(msg, local) {
        const reply = await chrome.runtime.sendMessage({type: "store", ...msg})
        if (reply === undefined) return local()
        if (reply.error) throw new Error(reply.error)
        return reply.data
    }
    return {
        get: keys => ask({op: "get", keys}, () => chrome.storage.sync.get(keys)),
        set: obj => ask({op: "set", obj}, () => chrome.storage.sync.set(obj)),
        editSteps: (target, edit) => ask({op: "edit-steps", target, edit}, () => { throw new Error("no answer from the service worker") }),
    }
})()
