// @ts-check
// Fill values encrypted at rest, each profile with its own key. Loaded by the service worker
// (importScripts) and the extension pages (lib/vault.ts); never by content scripts, which only
// get the decrypted steps of the flows they run (the worker's "autorun-steps", the side panel's Play).
//
// The key is generated, never chosen: 8 characters from a 32-symbol alphabet with no look-alikes
// (no 0 O 1 I), shown as XXXX-XXXX. The service worker makes one for the profile when the extension
// is installed (ensureOwnKey), silently: sharing is always off then, so nothing else can be using a
// key yet. A profile updated from before keys existed gets one too, unless its records already use
// a key it doesn't hold: then it stays without one until that key is entered (or Settings creates one).
//
// Instead of the generated key, a profile may use a passphrase of its own (Settings, "Set my own
// passphrase", at least 8 characters): never both. It takes the key's place the way a new generated
// key does (switchKey), and goes through the same PBKDF2 (same rounds), used exactly as typed: case
// kept, nothing trimmed or removed. Wherever another profile's key is typed, a passphrase works too:
// unlockVerifier tries the input read as a key (parseKey) and then as typed. The entry is stored with
// code = the passphrase and kind: "passphrase" (no kind: a generated key). Settings shows and copies
// it like a key.
//
// Every sealed value names its key: "enc:v2:<keyId>:<iv>:<data>" (AES-GCM, 256-bit key, random
// 12-byte IV per value, base64), keyId = keyIdOf(salt) (records-data.js). The records hold
// keys = {keyId: {salt, iterations, check}}: a PBKDF2-SHA-256 salt and round count, and check, a
// known text sealed with the key, so any profile can tell whether a typed key is that one. Only the
// keys some value uses are kept (resolveKeys). Records from before (one vault, "enc:v1:" values) are
// moved over on read by upgradeKeys, without decrypting anything; the first write of the flows
// stores them that way and clears the vault.
//
// A flow is locked in a profile when one of its fill values uses a key the profile doesn't hold:
// listed with a lock, never run, never edited; only deleted (its values may be lost for good).
// Entering another profile's key adopts it (switchKey): it becomes this profile's key and every value
// this profile can open is sealed again with it, so profiles that share flows end up on one key.
//
// Why the slow KDF stays even though the key is random: 8 symbols of 32 is only 40 bits. Anyone
// holding the synced records (sync, the local app's file) can try keys offline against check.
// With a fast hash the whole space falls in minutes on one GPU; 600000 PBKDF2 rounds make every
// guess that much slower (roughly a GPU-year for the whole space, days on a rented cluster). Raise
// the rounds or the key length if that margin stops being enough.
//
// This profile's chrome.storage.local holds "vaultKey" = {id, salt, iterations, check, key, code}:
// its key (raw bytes, base64), the verifier the records get once a value uses it, and code, the
// 8-character key itself (or the passphrase, kind "passphrase"), so Settings can show it for another profile. "oldKeys" = {keyId: raw}
// keeps the keys it held before (an adopted or new key replaced them), only to open values still
// sealed with them, e.g. this profile's Chrome sync copy while sharing is on. Neither is ever synced.
// Trade-off: chrome.storage can only hold JSON, not a non-extractable CryptoKey, so both sit on disk
// in the profile (like a remembered password would); anyone who can read this profile's files can
// read the values. What it protects is the synced copy, the shared file of the local app and export
// files, and other profiles that don't have the key. The worker makes chrome.storage.local readable
// by extension pages and the worker only (setAccessLevel), so it is out of reach of content scripts.
// Types: types/model.d.ts (Verifier, VaultKeyEntry).

const SEALED = "enc:v2:"
const CHECK_TEXT = "auto-flow-vault"
const VAULT_KEY = "vaultKey"
const OLD_KEYS = "oldKeys"
const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
const KEY_LENGTH = 8
const PASSPHRASE_MIN = 8
// Messages in the language in use (i18n.js, loaded before this file wherever it runs).
/** @param {string} key @param {Record<string, unknown>} [params] */
const vaultText = (key, params) => globalThis.autoFlowI18n.t(key, params)

// A new random key: KEY_LENGTH symbols of KEY_ALPHABET. Rejection sampling keeps every symbol equally
// likely for any alphabet size (with 32 symbols no byte is ever rejected).
function generateKey() {
    const limit = 256 - 256 % KEY_ALPHABET.length
    let code = ""
    while (code.length < KEY_LENGTH) {
        for (const b of crypto.getRandomValues(new Uint8Array(16)))
            if (b < limit && code.length < KEY_LENGTH) code += KEY_ALPHABET[b % KEY_ALPHABET.length]
    }
    return code
}

// The key as typed (any case, with or without the dash, spaces around): its 8 symbols, or null.
/** @param {string} input */
function parseKey(input) {
    const code = String(input).trim().replace(/-/g, "").toUpperCase()
    return code.length === KEY_LENGTH && [...code].every(c => KEY_ALPHABET.includes(c)) ? code : null
}

/** @param {string} code */
function formatKey(code) {
    return code.slice(0, 4) + "-" + code.slice(4)
}

/** @param {Uint8Array} bytes */
function toB64(bytes) {
    let s = ""
    for (const b of bytes) s += String.fromCharCode(b)
    return btoa(s)
}
/** @param {string} text */
const fromB64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0))

// Sealed with any key, in either format.
/** @param {unknown} value @returns {value is string} */
function isSealed(value) {
    return typeof value === "string" && (value.startsWith(SEALED) || value.startsWith("enc:v1:"))
}

// The raw 256-bit AES key for a key code (see the slow-KDF note at the top).
/** @param {string} code @param {Uint8Array<ArrayBuffer>} salt @param {number} iterations */
async function deriveVaultBytes(code, salt, iterations) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"])
    return new Uint8Array(await crypto.subtle.deriveBits({name: "PBKDF2", hash: "SHA-256", salt, iterations}, base, 256))
}

/** @param {Uint8Array<ArrayBuffer>} raw @returns {Promise<CryptoKey>} */
function aesKey(raw) {
    return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])
}

/** @param {CryptoKey} key @param {string} id @param {string} text @returns {Promise<string>} */
async function sealValue(key, id, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const data = await crypto.subtle.encrypt({name: "AES-GCM", iv}, key, new TextEncoder().encode(text))
    return SEALED + id + ":" + toB64(iv) + ":" + toB64(new Uint8Array(data))
}

// Throws when the key is wrong or the value was changed. Reads both formats (a legacy vault's check
// is still "enc:v1:<iv>:<data>").
/** @param {CryptoKey} key @param {string} sealed @returns {Promise<string>} */
async function openValue(key, sealed) {
    const parts = sealed.split(":")
    const [iv, data] = parts.slice(parts[1] === "v2" ? 3 : 2)
    return new TextDecoder().decode(await crypto.subtle.decrypt({name: "AES-GCM", iv: fromB64(iv)}, key, fromB64(data || "")))
}

// A new key for code: what this profile keeps (VaultKeyEntry, with the verifier in it).
/** @param {string} code @param {number} [iterations] @returns {Promise<VaultKeyEntry & {id: string, iterations: number, check: string}>} */
async function createKey(code, iterations = 600000) {
    const salt = toB64(crypto.getRandomValues(new Uint8Array(16)))
    const raw = await deriveVaultBytes(code, fromB64(salt), iterations)
    const id = keyIdOf(salt)
    return {id, salt, iterations, check: await sealValue(await aesKey(raw), id, CHECK_TEXT), key: toB64(raw), code}
}

// The entry for input (as typed) when it is the key verifier checks, else throws "That key doesn't match".
// input is tried as a key (parseKey), then exactly as typed, as a passphrase.
/** @param {Verifier} verifier @param {string} input @returns {Promise<VaultKeyEntry & {id: string}>} */
async function unlockVerifier(verifier, input) {
    const code = parseKey(input)
    const tries = /** @type {[string, VaultKeyEntry["kind"]][]} */ (code ? [[code, undefined]] : [])
    if (input !== code && input.length >= PASSPHRASE_MIN) tries.push([input, "passphrase"])
    for (const [secret, kind] of tries) {
        const raw = await deriveVaultBytes(secret, fromB64(verifier.salt), verifier.iterations)
        try {
            if (await openValue(await aesKey(raw), verifier.check) === CHECK_TEXT)
                return {id: keyIdOf(verifier.salt), salt: verifier.salt, iterations: verifier.iterations, check: verifier.check, key: toB64(raw), code: secret, ...(kind ? {kind} : {})}
        } catch {}
    }
    throw new Error(vaultText("shared.keyMismatch"))
}

// A key made from a passphrase of the user's own, as typed (see the top). Throws when it is too short.
/** @param {string} passphrase @param {number} [iterations] */
async function createPassphraseKey(passphrase, iterations) {
    if (passphrase.length < PASSPHRASE_MIN) throw new Error(vaultText("shared.passphraseShort", {count: PASSPHRASE_MIN}))
    return {...await createKey(passphrase, iterations), kind: /** @type {const} */ ("passphrase")}
}

// Which of verifiers (a records' keys) input is, other than this profile's own key (except: its id).
/** @param {Record<string, Verifier> | undefined} verifiers @param {string} input @param {string} [except] */
async function matchKey(verifiers, input, except) {
    for (const [id, verifier] of Object.entries(verifiers || {})) {
        if (id === except) continue
        try {
            return await unlockVerifier(verifier, input)
        } catch {}
    }
    throw new Error(vaultText("shared.keyMismatch"))
}

// This profile's keys: current, its own (null: none), and keys, every key it can open values with
// (current and the ones it held before), by id.
async function readKeyring() {
    const local = /** @type {LocalStorage} */ (await chrome.storage.local.get([VAULT_KEY, OLD_KEYS]))
    const entry = local[VAULT_KEY]
    const current = entry ? {...entry, id: entry.id || keyIdOf(entry.salt)} : null
    /** @type {Map<string, CryptoKey>} */
    const keys = new Map()
    for (const [id, raw] of Object.entries(local[OLD_KEYS] || {})) keys.set(id, await aesKey(fromB64(raw)))
    if (current) keys.set(current.id, await aesKey(fromB64(current.key)))
    return {current, keys}
}

// The verifier the records get for this profile's key. An entry from before 1.5.62 has none: it is
// made again (any IV gives a valid check; every real key used 600000 rounds).
/** @param {VaultKeyEntry & {id: string}} entry @returns {Promise<Verifier>} */
async function verifierOf(entry) {
    if (entry.check && entry.iterations) return {salt: entry.salt, iterations: entry.iterations, check: entry.check}
    return {salt: entry.salt, iterations: 600000, check: await sealValue(await aesKey(fromB64(entry.key)), entry.id, CHECK_TEXT)}
}

// Makes entry this profile's key. The key it had is kept in oldKeys, so values still sealed with it
// open; nothing is ever forgotten here (only "Lock this profile" forgets keys).
/** @param {VaultKeyEntry & {id: string}} entry */
async function holdKey(entry) {
    const local = /** @type {LocalStorage} */ (await chrome.storage.local.get([VAULT_KEY, OLD_KEYS]))
    const prev = local[VAULT_KEY]
    const old = {...local[OLD_KEYS]}
    if (prev) old[prev.id || keyIdOf(prev.salt)] = prev.key
    delete old[entry.id]
    await chrome.storage.local.set({[VAULT_KEY]: entry, [OLD_KEYS]: old})
}

// Runs job with the key lock held: one key creation at a time across this profile's pages and its
// worker (Web Locks are shared by every context of the extension). Without navigator.locks (tests)
// it just runs.
/** @template T @param {() => Promise<T>} job @returns {Promise<T>} */
function withVaultLock(job) {
    const locks = globalThis.navigator?.locks
    return locks ? locks.request("auto-flow-vault", job) : job()
}

// This profile's key, made now if it has none. always (install): made whatever the records hold.
// Otherwise only while the records use no key at all; when they do, null: this profile waits to be
// given one of those keys (or for Settings' "Create a key for this profile"). readRecords: the
// records from the store writes go to. An entry from before 1.5.62 gets its id and verifier saved here.
/** @param {() => Promise<Records>} readRecords @param {boolean} [always] @param {number} [iterations] */
function ensureOwnKey(readRecords, always = false, iterations) {
    return withVaultLock(async () => {
        const stored = /** @type {LocalStorage} */ (await chrome.storage.local.get(VAULT_KEY)).vaultKey
        if (stored) {
            if (stored.id && stored.check && stored.iterations) return {...stored, id: stored.id}
            const id = keyIdOf(stored.salt)
            const known = await readRecords().then(r => upgradeKeys(r).keys?.[id], () => undefined)
            const entry = {...stored, id, ...(known?.salt === stored.salt ? known : await verifierOf({...stored, id}))}
            await chrome.storage.local.set({[VAULT_KEY]: entry})
            return entry
        }
        if (!always && referencedKeyIds(await readRecords()).size) return null
        const entry = await createKey(generateKey(), iterations)
        await holdKey(entry)
        return entry
    })
}

// Each fill value in the flows and autos (pre-1.3) of data, through change (mapFills in
// records-data.js, asynchronous).
/** @param {RecordsPatch} data @param {(value: string) => Promise<string>} change @returns {Promise<RecordsPatch>} */
async function mapFillValues(data, change) {
    /** @type {Promise<string>[]} */
    const pending = []
    mapFills(data, value => {
        pending.push(change(value))
        return value
    })
    const done = await Promise.all(pending)
    let i = 0
    return mapFills(data, () => done[i++])
}

/** @param {RecordsPatch} data */
function hasPlainValues(data) {
    let plain = false
    mapFills(data, value => {
        if (!isSealed(value)) plain = true
        return value
    })
    return plain
}

// The flows and autos of data with every plain value sealed with the key id names.
/** @param {RecordsPatch} data @param {string} id @param {CryptoKey} key */
function sealRecords(data, id, key) {
    return mapFillValues(data, value => isSealed(value) ? Promise.resolve(value) : sealValue(key, id, value))
}

// data with every value decrypted that one of keys (by id) opens. strict: throws if one can't be
// (another profile's key, or damaged), for exporting; otherwise it stays sealed and its flow shows locked.
/** @template {RecordsPatch} T @param {T} data @param {Map<string, CryptoKey>} keys @param {boolean} [strict] @returns {Promise<T>} */
async function openRecords(data, keys, strict = false) {
    const opened = await mapFillValues(data, async value => {
        if (!isSealed(value)) return value
        const key = keys.get(sealedKeyId(value) || "")
        try {
            if (key) return await openValue(key, value)
        } catch {}
        if (strict) throw new Error(vaultText("shared.cantDecrypt"))
        return value
    })
    return {...data, ...opened}
}

// The flows and autos of data with every value this profile can open sealed with the key id names:
// plain values and values of the other keys it holds. A value already sealed with that key is kept
// as it is (a new IV would make the same step look new to the local app's add-only merge), and one
// it can't open stays as it is.
/** @param {RecordsPatch} data @param {string} id @param {Map<string, CryptoKey>} keys */
function resealRecords(data, id, keys) {
    const key = /** @type {CryptoKey} */ (keys.get(id))
    return mapFillValues(data, async value => {
        if (!isSealed(value)) return sealValue(key, id, value)
        const from = sealedKeyId(value)
        const old = from !== id && keys.get(from || "")
        if (!old) return value
        try {
            return await sealValue(key, id, await openValue(old, value))
        } catch {
            return value
        }
    })
}

// Makes entry this profile's key (holdKey) and seals again with it every value of data this profile
// can open, written with write (store.set: its guard then drops the verifiers no value uses anymore).
// Values sealed with keys it doesn't hold stay as they are. Entering another profile's key (adopt),
// "Generate a new key" and "Set my own passphrase" all do this. Key first: if the write fails, the key this profile had
// is in oldKeys, so every value still opens.
/** @param {VaultKeyEntry & {id: string}} entry @param {Records} data @param {(patch: RecordsPatch) => Promise<void>} write */
async function switchKey(entry, data, write) {
    await holdKey(entry)
    const {keys} = await readKeyring()
    await write(await resealRecords(data, entry.id, keys))
}

// The guard on every write of the records from an extension page or the worker (store.js):
// - A locked flow (a value sealed with a key this profile doesn't hold) is never changed: it is
//   written back exactly as it is, or removed (deleted on purpose; its values may be lost for good).
// - No plain value is ever written: plain values in patch are sealed with this profile's key. A
//   profile without one gets one first when the records use no key yet (ensureOwnKey, after reading
//   them again under the key lock); when they do, the write is refused until a key is entered.
// - keys is written along with the flows: a verifier for each key a value uses (resolveKeys), so
//   another profile can check its key and adopt it, and a legacy vault is cleared (vault: null).
// readRecords: the saved records, read fresh; forKey asks for a read that may decide a key, which
// throws rather than read a store the write won't go to (store.js readFrom).
/** @param {RecordsPatch} patch @param {(forKey?: boolean) => Promise<Records>} readRecords @returns {Promise<RecordsPatch>} */
async function sealForWrite(patch, readRecords) {
    if (!("flows" in patch || "autos" in patch)) return patch
    const plain = hasPlainValues(patch)
    const current = upgradeKeys(await readRecords(plain))
    const ring = await readKeyring()
    if (!keepsLockedFlows(current, patch, ring.keys)) throw new Error(vaultText("shared.lockedChange"))
    let own = ring.current
    let out = patch
    if (plain) {
        own = own || await ensureOwnKey(() => readRecords(true))
        if (!own) throw new Error(vaultText("shared.noKey"))
        out = {...patch, ...await sealRecords(patch, own.id, await aesKey(fromB64(own.key)))}
    }
    const keys = resolveKeys({...current, ...out}, [current.keys, patch.keys, own ? {[own.id]: await verifierOf(own)} : null])
    out = {...out}
    delete out.keys
    if (Object.keys(keys).length || current.keys) out.keys = keys
    if (current.vault) out.vault = null
    return out
}

// What this profile sends the shared file the first time it shares (store.js readFrom): its own
// records (own, upgraded), sealed with its own key. When the file's values already use keys and this
// profile's key isn't one of them, it throws shared.needsKey's message (needsKey: true): Settings asks for the
// file's key, which this profile then adopts, so the file stays on one key. If the file uses no key
// yet, this profile's becomes the file's. Values this profile can open are sealed again with its key;
// values it can't open (another profile's, synced in) go as they are, with their verifiers.
/** @param {Records} own @param {Records} file @returns {Promise<Records>} */
async function recordsToShare(own, file) {
    const {current, keys} = await readKeyring()
    const fileIds = referencedKeyIds(file)
    if (fileIds.size && !(current && fileIds.has(current.id))) throw Object.assign(new Error(vaultText("shared.needsKey")), {needsKey: true})
    const {vault, keys: verifiers, ...rest} = own
    const data = current ? {...rest, ...await resealRecords(rest, current.id, keys)} : rest
    const resolved = resolveKeys(data, [verifiers, current ? {[current.id]: await verifierOf(current)} : null])
    return Object.keys(resolved).length ? {...data, keys: resolved} : data
}

// Whether every flow of current locked here (see isLockedFlow) is, once patch is written, either
// still there unchanged or gone. Its link may change: the flow it continues in can be deleted here.
/** @param {Records} current @param {RecordsPatch} patch @param {{has(id: string): boolean}} held */
function keepsLockedFlows(current, patch, held) {
    const id = (/** @type {Flow} */ f) => f.url + "\n" + f.id
    const content = (/** @type {Flow} */ f) => JSON.stringify({...f, next: undefined})
    const after = new Map(listFlows({...current, ...patch}).map(f => [id(f), content(f)]))
    return listFlows(current).every(f => !isLockedFlow(f, held) || !after.has(id(f)) || after.get(id(f)) === content(f))
}

// A flow that can't be edited or run here: it fills a value sealed with a key this profile doesn't
// hold (held: ids, e.g. readKeyring().keys or the pages' state). An "enc:v1:" value with no vault
// left to name its key counts as locked too.
/** @param {Flow} flow @param {{has(id: string): boolean}} held */
function isLockedFlow(flow, held) {
    return flow.steps.some(step => step.action === "fill" && isSealed(step.value) && !held.has(sealedKeyId(step.value) || ""))
}

// What is locked in a profile: lockedFlows, the flows sealed with a key it doesn't hold (held: ids);
// needsKey, it has no key of its own (hasKey) while the records use keys; missing, the ids of the keys
// the records use that it doesn't hold, sorted.
/** @param {Records} data @param {{has(id: string): boolean}} held @param {boolean} hasKey @returns {LockState} */
function lockState(data, held, hasKey) {
    const used = referencedKeyIds(data)
    return {
        lockedFlows: listFlows(data).filter(flow => isLockedFlow(flow, held)).length,
        needsKey: !hasKey && used.size > 0,
        missing: [...used].filter(id => !held.has(id)).sort(),
    }
}

// The lock situation as a text the pages remember when the key dialog is closed ("" when nothing is
// locked): the dialog opens on its own again only when it differs, e.g. flows locked by yet another
// key. The number of locked flows isn't part of it: one more flow on the same missing key is no news.
/** @param {LockState} lock */
function lockSignature(lock) {
    return lock.lockedFlows > 0 || lock.needsKey ? JSON.stringify({needsKey: lock.needsKey, missing: lock.missing}) : ""
}

// Whether the key dialog opens on its own: something is locked, and it isn't the situation last
// closed (dismissed: its signature; before 1.5.95 a boolean, see refreshVault in lib/vault.ts).
/** @param {string} signature @param {string | undefined} dismissed */
function promptsForKey(signature, dismissed) {
    return signature !== "" && signature !== dismissed
}

// The toolbar icon's badge and tooltip for a lock state (the service worker sets them).
/** @param {Pick<LockState, "lockedFlows" | "needsKey">} lock @returns {{text: string, title: string}} */
function lockBadge(lock) {
    if (lock.lockedFlows > 0) return {text: "!", title: vaultText("shared.badgeLocked")}
    if (lock.needsKey) return {text: "!", title: vaultText("shared.badgeNeedsKey")}
    return {text: "", title: "Auto Flow"}
}

// What a page load or Play all runs (autorunSteps in records-data.js) with its values decrypted,
// right before they are handed to the page. Locked flows are left out whole, and so is a flow with a
// value that doesn't decrypt, so a flow never runs half its steps.
/** @param {Records} data @param {string} pageUrl @returns {Promise<RunStep[]>} */
async function openRunSteps(data, pageUrl) {
    const {keys} = await readKeyring()
    return openSteps(autorunSteps(upgradeKeys(data), pageUrl, flow => isLockedFlow(flow, keys)), keys)
}

// The same for the given flows, Auto-run on or off.
/** @param {Flow[]} flows @returns {Promise<RunStep[]>} */
async function openFlowSteps(flows) {
    const {keys} = await readKeyring()
    return openSteps(flows.filter(flow => !isLockedFlow(flow, keys)).flatMap(runSteps), keys)
}

/** @param {RunStep[]} sealed @param {Map<string, CryptoKey>} keys @returns {Promise<RunStep[]>} */
async function openSteps(sealed, keys) {
    const skipped = new Set()
    const flowOf = (/** @type {RunStep} */ step) => step.source ? step.source.url + "\n" + step.source.id : ""
    const steps = await Promise.all(sealed.map(async step => {
        if (step.action !== "fill" || !isSealed(step.value)) return step
        try {
            const key = keys.get(sealedKeyId(step.value) || "")
            if (key) return {...step, value: await openValue(key, step.value)}
        } catch {}
        skipped.add(flowOf(step))
        return step
    }))
    return steps.filter(step => !skipped.has(flowOf(step)))
}

Object.assign(globalThis, {
    generateKey, parseKey, formatKey, isSealed, createKey, createPassphraseKey, unlockVerifier, matchKey, readKeyring, holdKey, ensureOwnKey, switchKey,
    aesKey, hasPlainValues, sealRecords, openRecords, sealForWrite, isLockedFlow, openRunSteps, openFlowSteps, recordsToShare,
    lockState, lockSignature, promptsForKey, lockBadge,
})
