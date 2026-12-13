// The encryption keys as the extension pages see them (side panel and records page): this profile's key,
// which keys it can open values with, how many flows are locked here, and the actions that change
// that. The crypto is in src/vault.js, shared with the service worker, which makes the key on install.
// One state for the whole page, followed by every component.
import "../../vault.js"
import {useSyncExternalStore} from "react"
import {store} from "./records.ts"
import {t} from "./i18n.ts"

export const {
    parseKey, formatKey, isSealed, hasPlainValues, sealRecords, openRecords, isLockedFlow, openRunSteps, readKeyring,
} = globalThis
const {createKey, createPassphraseKey, generateKey, holdKey, matchKey, switchKey, lockState, lockSignature} = globalThis
/** chrome.storage.local: this profile's key and the ones it held before (vault.js). */
const VAULT_KEY = "vaultKey"
const OLD_KEYS = "oldKeys"
/** chrome.storage.local: the lock situation the key dialog was last closed on (lockSignature). */
const PROMPT_KEY = "keyPromptDismissed"

interface VaultState {
    /** This profile's 8-character key, or null when it has none. */
    code: string | null
    /** code is the user's own passphrase, not a generated key. */
    passphrase: boolean
    /** The ids of the keys this profile can open values with (its key and the ones it held before). */
    held: Set<string>
    /** How many flows are locked here: sealed with a key this profile doesn't hold. */
    lockedFlows: number
    /** It has no key of its own while the records use keys: values can't be saved until a key is
     * entered (or Settings creates one). Without keys in the records, the first saved value makes one. */
    needsKey: boolean
    /** The lock situation now, "" when nothing is locked (lockSignature in vault.js). */
    signature: string
    /** The one the key dialog was last closed on: it opens on its own only for another one. */
    dismissed: string
}

let state: VaultState | null = null
const watchers = new Set<() => void>()
function set(next: VaultState) {
    state = next
    watchers.forEach(w => w())
}

/** Reads the records and this profile's keys again. */
export async function refreshVault() {
    const [data, ring, local] = await Promise.all([store.get(), readKeyring(), chrome.storage.local.get<LocalStorage>(PROMPT_KEY)])
    const held = new Set(ring.keys.keys())
    const lock = lockState(data, held, !!ring.current)
    const signature = lockSignature(lock)
    // Nothing locked: the next lock is news again. Before 1.5.95 the stored value was true (the
    // dialog had opened once): taken as closed on the situation there is now, so the update doesn't
    // open it by itself.
    let dismissed = local[PROMPT_KEY]
    if (!signature && dismissed !== undefined) chrome.storage.local.remove(PROMPT_KEY)
    else if (dismissed === true) chrome.storage.local.set({[PROMPT_KEY]: dismissed = signature})
    set({
        code: ring.current?.code ?? null, passphrase: ring.current?.kind === "passphrase", held, needsKey: lock.needsKey,
        lockedFlows: lock.lockedFlows, signature, dismissed: typeof dismissed === "string" ? dismissed : "",
    })
    // The toolbar icon's badge (service worker) follows what this page just read.
    chrome.runtime.sendMessage({type: "lock-state", lock}).catch(() => {})
    // Values saved before they were encrypted (an older version, an import into the local app's file)
    // don't wait for the next save: the write seals them (store.js, sealForWrite). It reads again from
    // the store the write goes to: with sharing on and the local app not answering, nothing is written.
    // Once per page: a failed write must not retry in a loop (a failed read writes nothing, so it may).
    if (writing || lock.needsKey || autoSealed || !hasPlainValues(data)) return
    const fresh = await store.readForVault!()
    autoSealed = true
    if (hasPlainValues(fresh)) await store.set({flows: fresh.flows, ...(fresh.autos ? {autos: fresh.autos} : {})})
}
let autoSealed = false

// While this page re-encrypts the values, a read could show some flows locked for a moment (and
// reload the flows, dropping unsaved edits). The action reads the state itself once it is done.
let writing = false
async function whileWriting(job: () => Promise<void>) {
    writing = true
    try {
        await job()
    } finally {
        writing = false
        await refreshVault()
    }
}

// A key saved, forgotten or replaced here or in another page of this profile, or flows and keys
// that arrived through Chrome sync.
function onChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    if (writing) return
    if (area === "local" && (VAULT_KEY in changes || OLD_KEYS in changes) || area === "sync" && ("keys" in changes || "flows" in changes))
        refreshVault().catch(() => {})
}
function subscribe(watcher: () => void) {
    if (!watchers.size) {
        chrome.storage.onChanged.addListener(onChanged)
        refreshVault().catch(() => {})
    }
    watchers.add(watcher)
    return () => {
        watchers.delete(watcher)
        if (!watchers.size) chrome.storage.onChanged.removeListener(onChanged)
    }
}

/** The key state, null until read. */
export const useVault = () => useSyncExternalStore(subscribe, () => state)

/** The flows' values as the editor shows them: decrypted where this profile holds the key. */
export async function readOpenRecords(): Promise<Records> {
    const [data, {keys}] = await Promise.all([store.get(), readKeyring()])
    return openRecords(data, keys)
}

/** After values were saved: the write may have just made this profile's key (sealForWrite). */
export function afterValuesSaved() {
    if (state && !state.code) refreshVault().catch(() => {})
}

/** Writes the re-encrypted values (switchKey in vault.js). */
const write = (patch: RecordsPatch) => store.set(patch)

/** Adopts another profile's key, as typed: checked against the verifiers in the records, it becomes
 * this profile's key and every value this profile can open is encrypted again with it, so the flows
 * locked by it open and every profile ends up on one key. Throws "That key doesn't match". */
export const adoptKey = (input: string) => whileWriting(async () => {
    const data = await store.readForVault!()
    const {current} = await readKeyring()
    await switchKey(await matchKey(data.keys, input, current?.id), data, write)
})

/** Sharing turned on while the shared file uses another key (store.js readFrom): the key as typed is
 * checked against the file's verifiers and adopted, then this profile's flows join the shared ones
 * (sealed with it, recordsToShare in vault.js). Throws "That key doesn't match", or why the merge failed. */
export const adoptSharedKey = (input: string) => whileWriting(async () => {
    const file = await store.readShared!()
    const {current} = await readKeyring()
    await holdKey(await matchKey(file.keys, input, current?.id))
    await store.get() // the first merge, now with the file's key
    const local = await chrome.storage.local.get<LocalStorage>(["sharingError", "migratedToShared"])
    if (!local.migratedToShared) throw new Error(local.sharingError || t("vault.noAnswer"))
})

/** Forgets this profile's keys: its values can't be read, edited or run until a key is entered again. */
export async function lockProfile() {
    await chrome.storage.local.remove([VAULT_KEY, OLD_KEYS])
    await refreshVault()
}

/** The key dialog was closed: it doesn't open by itself again here until the lock situation changes. */
export async function dismissKeyPrompt() {
    if (!state?.signature) return
    const {signature} = state
    set({...state, dismissed: signature})
    await chrome.storage.local.set({[PROMPT_KEY]: signature})
}

/** Run when the shared file changed while this page is open (store.watch, started in main.tsx), after
 * the keys state is read again: the pages read their records again too. */
export const sharedFileListeners = new Set<() => void>()
export function sharedFileChanged() {
    if (!writing) refreshVault().catch(() => {})
    sharedFileListeners.forEach(listener => listener())
}

/** Settings' "Create a key for this profile", for a profile without one (locked, or updated while the
 * records used another profile's key): flows sealed with other keys stay locked. */
export const createKeyNow = () => whileWriting(async () => {
    await holdKey(await createKey(generateKey()))
})

/** A new key: every value this profile can open is encrypted again with it. Other profiles see those
 * flows locked until they enter the new key. */
export const newKey = () => whileWriting(async () => {
    const data = await store.readForVault!()
    await switchKey(await createKey(generateKey()), data, write)
})

/** The user's own passphrase as this profile's key, in place of the one it has, like newKey. */
export const setPassphrase = (passphrase: string) => whileWriting(async () => {
    const data = await store.readForVault!()
    await switchKey(await createPassphraseKey(passphrase), data, write)
})
