// The local app (native host) behind "Share flows between profiles". Runs in the records page.
import {useCallback, useEffect, useState} from "react"
import {store} from "../lib/records.ts"

/** Where the install steps of the local app (native/) live: the README of the public repository. */
export const HOST_REPO_URL = "https://github.com/novatag-cc/auto-flow#share-flows-between-chrome-profiles-optional-local-app"

/** "denied" (the optional nativeMessaging permission is off), "ok" or "missing". */
export async function hostStatus(): Promise<HostStatus> {
    if (!await chrome.permissions.contains({permissions: ["nativeMessaging"]})) return "denied"
    try {
        await store.ping!()
        return "ok"
    } catch (err) {
        // A host from before "ping" existed still answers, so it is installed.
        return /^unknown op/.test((err as Error).message) ? "ok" : "missing"
    }
}

/** The local app's state: null while checking. check() asks again. */
export function useHostStatus(): [HostStatus | null, () => void] {
    const [status, setStatus] = useState<HostStatus | null>(null)
    const check = useCallback(() => {
        setStatus(null)
        hostStatus().then(setStatus)
    }, [])
    useEffect(() => { check() }, [check])
    return [status, check]
}
