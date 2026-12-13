// The records an extension page shows, read on mount. Runs in the side panel and the records page.
import {useCallback, useEffect, useRef, useState} from "react"
import {deleteRecords, writesDone} from "../lib/records.ts"
import {readOpenRecords, useVault} from "../lib/vault.ts"

/** null while loading; {data} once read; {error} when the read failed. */
export type RecordsState = {data: Records, error?: string} | {data?: undefined, error: string} | null

/** The records, read on mount and by load(), with their values decrypted (readOpenRecords). loads counts the reads done. onLoad runs right before a
 * successful read's records show (in the same render). remove(change, report) deletes through
 * deleteRecords and reads the records again when it worked. initial: records already read
 * elsewhere, shown at once (counted as the first read) instead of reading on mount. */
export function useRecords(onLoad?: () => void, initial?: Records) {
    const [records, setRecords] = useState<RecordsState>(initial ? {data: initial} : null)
    const [loads, setLoads] = useState(initial ? 1 : 0)
    const loaded = useRef(onLoad)
    loaded.current = onLoad
    const load = useCallback(async () => {
        try {
            // Read with no write of this page under way, so it never shows something older than what was just saved.
            let data: Records, writes: Promise<unknown>
            do {
                await (writes = writesDone())
                data = await readOpenRecords() // values decrypted where this profile can
            } while (writes !== writesDone())
            loaded.current?.()
            setRecords({data})
        } catch (err) {
            setRecords({error: (err as Error).message})
        }
        setLoads(n => n + 1)
    }, [])
    useEffect(() => { if (!initial) load() }, [load])
    // A key entered or forgotten changes which values can be shown: read them again. Not when this
    // profile's first key is made with nothing locked, where the values on screen stay the same and
    // a read would drop unsaved edits.
    const vault = useVault()
    const keys = vault && [...vault.held].sort().join()
    const shown = useRef(keys)
    useEffect(() => {
        if (shown.current != null && keys != null && shown.current !== keys && (shown.current !== "" || vault!.lockedFlows > 0)) load()
        shown.current = keys
    }, [keys])
    const remove = useCallback(async (change: (fresh: Records) => RecordsPatch, report: (text: string) => void) => {
        if (await deleteRecords(change, report)) load()
    }, [load])
    return {records, setRecords, load, loads, remove}
}
