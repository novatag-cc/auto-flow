// chrome.storage subscriptions shared by every component of an extension page: one onChanged
// listener for the page, one read and one store per watched key, however many components use it.
import {useCallback, useSyncExternalStore} from "react"

type Area = "local" | "session"
type Listener = (value: unknown) => void

// "area:key" -> what to call when that key changes (removed keys too: value undefined).
const listeners = new Map<string, Set<Listener>>()
function dispatch(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    for (const [key, change] of Object.entries(changes)) listeners.get(`${area}:${key}`)?.forEach(l => l(change.newValue))
}

/** Calls listener with the new value whenever key changes in area. Returns the unsubscribe. */
export function onStorageChange(area: Area, key: string, listener: Listener): () => void {
    if (!listeners.size) chrome.storage.onChanged.addListener(dispatch)
    const id = `${area}:${key}`
    const set = listeners.get(id) ?? new Set()
    listeners.set(id, set.add(listener))
    return () => {
        set.delete(listener)
        if (!set.size) listeners.delete(id)
        if (!listeners.size) chrome.storage.onChanged.removeListener(dispatch)
    }
}

// The plain values (preferences): the stored value, read once and then kept up to date, for as long
// as some component watches it. Dropped with the last watcher, so a later one reads afresh.
const UNREAD = Symbol("unread")
interface Entry { value: unknown; notify: Set<() => void>; stop: () => void }
const entries = new Map<string, Entry>()

function subscribe(area: Area, key: string, notify: () => void) {
    const id = `${area}:${key}`
    let entry = entries.get(id)
    if (!entry) {
        const e: Entry = {value: UNREAD, notify: new Set(), stop: () => {}}
        const update = (value: unknown) => {
            e.value = value
            e.notify.forEach(n => n())
        }
        let changed = false // a change that comes in before the read answers is newer than it
        e.stop = onStorageChange(area, key, value => {
            changed = true
            update(value)
        })
        chrome.storage[area].get(key).then(r => { if (!changed) update(r[key]) })
        entries.set(id, entry = e)
    }
    const e = entry
    e.notify.add(notify)
    return () => {
        e.notify.delete(notify)
        if (e.notify.size) return
        e.stop()
        entries.delete(id)
    }
}

/** A value kept in chrome.storage[area] under key, through read(): null until it was read. Every
 * component (and page) that uses it follows changes made anywhere. set writes it. */
export function useChromeStorage<T>(area: Area, key: string, read: (stored: unknown) => T): [T | null, (next: T) => void] {
    const watch = useCallback((notify: () => void) => subscribe(area, key, notify), [area, key])
    // An unset key reads as undefined, which is a real answer: only a missing entry means unread.
    const stored = useSyncExternalStore(watch, () => {
        const entry = entries.get(`${area}:${key}`)
        return entry ? entry.value : UNREAD
    })
    const set = useCallback((next: T) => {
        const entry = entries.get(`${area}:${key}`)
        if (entry) {
            entry.value = next
            entry.notify.forEach(n => n())
        }
        chrome.storage[area].set({[key]: next})
    }, [area, key])
    return [stored === UNREAD ? null : read(stored), set]
}

/** The header's Auto save switch (on unless turned off). Per profile. */
export const useAutoSave = () => useChromeStorage("local", "autoSave", v => v !== false)
/** Where the toolbar icon opens Auto Flow (the service worker follows it). Per profile. */
export const useOpenIn = () => useChromeStorage<"panel" | "popup">("local", "openIn", v => v === "popup" ? "popup" : "panel")
/** Pause all: while on, autorun.js runs nothing on page load (Play still works). Per profile. */
export const usePausedAll = () => useChromeStorage("local", "pausedAll", v => v === true)
