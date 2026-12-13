// Under the header, in the side panel and on the records page: sites with saved flows that Auto Flow has no
// access to yet. The side panel shows those of the open page's flows and of every flow with Auto-run on
// (flowSites in records-data.js); the records page all of them. One click asks for all of them; "Not now" hides it for those sites until the next update.
import {useCallback, useEffect, useState} from "react"
import {Alert, Button, Group, Text} from "@mantine/core"
import {IconWorld} from "@tabler/icons-react"
import {flowSites, saveListeners, store} from "../lib/records.ts"
import {PENDING_AUTORUN_KEY} from "../lib/keys.ts"
import {useChromeStorage} from "../hooks/useChromeStorage.ts"
import {rich, t} from "../lib/i18n.ts"
import {ICON, SPACE} from "../theme.ts"

// "https://example.com/*" -> "example.com"
const siteName = (pattern: string) => pattern.replace(/^[^:]+:\/\//, "").replace(/\/\*$/, "")

interface SiteAccessNoticeProps {
    /** The side panel: the page under it, or null when it isn't a web page. Left out: every site with flows. */
    tabUrl?: string | null
}

export default function SiteAccessNotice({tabUrl}: SiteAccessNoticeProps) {
    const [missing, setMissing] = useState<string[]>([])
    const [dismissed, setDismissed] = useChromeStorage("local", "autorunDismissed", v => (v ?? []) as string[])
    const check = useCallback(async () => {
        const sites = flowSites(await store.get(), tabUrl)
        const granted = await Promise.all(sites.map(p => chrome.permissions.contains({origins: [p]}).catch(() => true))) // not one Chrome takes: nothing to ask
        setMissing(sites.filter((_, i) => !granted[i]))
    }, [tabUrl])
    useEffect(() => {
        const recheck = () => { check().catch(() => {}) }
        recheck()
        // The panel opening also has the worker put back a missing auto-run registration.
        chrome.runtime.sendMessage({type: "autorun-changed"}).catch(() => {})
        // Access granted or removed anywhere, and the worker's sync after a save (its autorunSites).
        const onStorage = (changes: Record<string, unknown>, area: string) => {
            if (area === "local" && "autorunSites" in changes || area === "sync" && "flows" in changes) recheck()
        }
        saveListeners.add(recheck)
        chrome.permissions.onAdded.addListener(recheck)
        chrome.permissions.onRemoved.addListener(recheck)
        chrome.storage.onChanged.addListener(onStorage)
        return () => {
            saveListeners.delete(recheck)
            chrome.permissions.onAdded.removeListener(recheck)
            chrome.permissions.onRemoved.removeListener(recheck)
            chrome.storage.onChanged.removeListener(onStorage)
        }
    }, [check])
    const shown = missing.filter(p => !dismissed?.includes(p))
    if (!dismissed || !shown.length) return null
    // Straight from the click: permissions.request needs the user gesture.
    const allow = () => {
        // An Auto-run switch that never got its answer must not be turned on by this grant.
        chrome.storage.session.remove(PENDING_AUTORUN_KEY)
        chrome.permissions.request({origins: shown}).then(check, check)
    }
    const names = shown.map(siteName)
    const first = names.slice(0, 3).join(t("common.listSeparator"))
    const listed = names.length > 3 ? t("access.more", {list: first, count: names.length - 3}) : first
    return (
        <Alert className="site-notice" color="blue" radius={0} p="xs" px={SPACE.pagePx}>
            <Group justify="space-between" gap="xs">
                <Text size="sm" flex="1 1 280px">
                    {rich("access.text", {count: shown.length, sites: <span dir="ltr">{listed}</span>})}
                </Text>
                <Group gap={8} wrap="nowrap" ms="auto">
                    <Button size="xs" variant="default" onClick={() => setDismissed([...dismissed, ...shown])}>{t("common.notNow")}</Button>
                    <Button size="xs" leftSection={<IconWorld size={ICON.sm}/>} onClick={allow}>
                        {t("access.allow", {count: shown.length})}
                    </Button>
                </Group>
            </Group>
        </Alert>
    )
}
