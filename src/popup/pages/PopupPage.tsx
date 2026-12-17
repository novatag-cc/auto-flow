// The side panel, or the popup: the flows of the page in its tab, then the other pages of its site that have flows.
import {useCallback, useEffect, useMemo, useRef, useState} from "react"
import {Anchor, Stack, Text} from "@mantine/core"
import AppHeader, {openRecords} from "../components/AppHeader.tsx"
import PausedNotice from "../components/PausedNotice.tsx"
import SiteAccessNotice from "../components/SiteAccessNotice.tsx"
import EmptyState from "../components/EmptyState.tsx"
import Toast from "../components/Toast.tsx"
import RateStars from "../components/RateStars.tsx"
import UrlFlows from "../components/flows/UrlFlows.tsx"
import UrlRow from "../components/UrlRow.tsx"
import UrlModal from "../components/UrlModal.tsx"
import {listFlows, pageKey} from "../lib/records.ts"
import {otherPages} from "../lib/site.ts"
import {rich, t} from "../lib/i18n.ts"
import {useRecords} from "../hooks/useRecords.ts"
import {useTimedMessage} from "../hooks/useTimedMessage.ts"
import {FIX_STEP_KEY, playingKey} from "../lib/keys.ts"
import {TAB_ID, locksPanel, stopPlaying} from "../lib/tab.ts"
import {useChromeStorage, useOpenIn} from "../hooks/useChromeStorage.ts"
import {IS_PANEL, IS_POPUP} from "../theme.ts"
import {usePlaying} from "../hooks/usePlaying.ts"
import {sharedFileListeners} from "../lib/vault.ts"
import {askKey} from "../components/VaultDialog.tsx"

// How long a failed step's "Open flow to fix" stays valid.
const FIX_TTL = 10 * 60 * 1000
// Rows of the other pages of the site; past that, "See all on this site" opens All records filtered to it.
const MAX_OTHER_PAGES = 5

export default function PopupPage() {
    // The tab's URL, undefined while Auto Flow has no access to its page; null: not read yet.
    const [tab, setTab] = useState<{url?: string} | null>(null)
    // A step that failed in a run, to mark in its card.
    const [fix, setFix] = useState<FixRequest | null>(null)
    const tabUrl = tab?.url && /^https?:/.test(tab.url) ? tab.url : null
    // A flow playing on the tab, or Record or Target at work there: everything is locked until it ends
    // (not by this panel's own Target).
    const playing = usePlaying(TAB_ID)
    const locked = locksPanel(playing)
    // The flow a recording on the tab is at: it changes as the recording goes on at another address.
    const [recording] = useChromeStorage("session", playingKey(TAB_ID), entry => (entry as PlayingEntry | undefined)?.recording?.flow ?? null)
    // Read here (and handed to the page's flows) for the other pages of the site; read again after
    // the modal of one of them wrote. Those pages never include a flow listed for this tab.
    const {records, load} = useRecords()
    // Why the tab's recording or run ended, when its page couldn't say it.
    const [notice, setNotice] = useTimedMessage<string>(8000)
    const [openUrl, setOpenUrl] = useState<PageKey | null>(null)
    const others = useMemo(() => records?.data && tabUrl ? otherPages(listFlows(records.data), tabUrl) : [],
        [records?.data, tabUrl])
    // Settings now opens Auto Flow in the popup: the panel goes away.
    const [openIn] = useOpenIn()
    useEffect(() => { if (IS_PANEL && openIn === "popup") window.close() }, [openIn])
    const othersCount = others.reduce((n, page) => n + page.count, 0)

    // Looks at the tab (which the panel outlives every page of) and for a step to fix left for it.
    const reads = useRef(0)
    const refresh = useCallback(async () => {
        const read = ++reads.current
        const [current, {[FIX_STEP_KEY]: request}] = await Promise.all([
            chrome.tabs.get(TAB_ID).catch(() => null),
            chrome.storage.local.get<LocalStorage>(FIX_STEP_KEY).catch((): LocalStorage => ({})),
        ])
        if (request?.tabId === TAB_ID) {
            chrome.storage.local.remove(FIX_STEP_KEY)
            if (Date.now() - request.at < FIX_TTL) setFix(request)
        }
        if (read === reads.current) setTab({url: current?.url})
    }, [])
    useEffect(() => {
        const onUpdated = (tabId: number) => { if (tabId === TAB_ID) refresh() }
        const onMessage = (message: ToPanel | {type: "autorun-changed"}, _: unknown, sendResponse: (answer: true) => void) => {
            // autorun-changed: another page of the extension saved.
            if (message.type === "records-changed" || message.type === "autorun-changed") load()
            if (message.type === "notice" && message.tabId === TAB_ID) setNotice(message.text)
            if (message.type === "panel-refresh" && message.tabId === TAB_ID) {
                refresh()
                askKey() // the icon clicked again: the key dialog too, when something is locked
                sendResponse(true)
            }
        }
        chrome.tabs.onUpdated.addListener(onUpdated)
        chrome.runtime.onMessage.addListener(onMessage)
        sharedFileListeners.add(load) // another profile saved to the shared file
        chrome.permissions.onAdded.addListener(refresh)
        chrome.permissions.onRemoved.addListener(refresh)
        refresh()
        return () => {
            chrome.tabs.onUpdated.removeListener(onUpdated)
            chrome.runtime.onMessage.removeListener(onMessage)
            sharedFileListeners.delete(load)
            chrome.permissions.onAdded.removeListener(refresh)
            chrome.permissions.onRemoved.removeListener(refresh)
        }
    }, [refresh, load])
    // Esc in the side panel is its Stop (the page has its own). An open dialog keeps its Esc.
    useEffect(() => {
        if (!IS_PANEL || !playing) return
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape" || document.querySelector("[aria-modal]")) return
            e.preventDefault()
            stopPlaying(TAB_ID)
        }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [playing])
    // What was written from the page, once it is over. Not after the panel's own Target: its card saves the
    // selector, and a read that started before that save would put the old steps back.
    const wasPlaying = useRef(playing)
    useEffect(() => {
        if (locksPanel(wasPlaying.current) && !playing) load()
        wasPlaying.current = playing
    }, [playing, load])

    if (!tab || !records) return null
    const site = tabUrl && new URL(tabUrl)
    return (
        <div className="app">
            <AppHeader isPanel locked={locked}/>
            <PausedNotice locked={locked}/>
            <SiteAccessNotice tabUrl={tabUrl}/>
            {tabUrl
                ? <UrlFlows key={pageKey(tabUrl)} url={pageKey(tabUrl)} tabUrl={tabUrl} fix={fix}
                            playing={playing} recording={recording} onStop={() => stopPlaying(TAB_ID)} initialData={records.data}
                            emptyText={othersCount > 0 ? t("popup.onOtherPages", {count: othersCount}) : undefined}
                            below={<>{site && others.length > 0 && <>
                                <div className="flows-divider"/>
                                <Stack gap="xs">
                                    <Text size="xs" c="dimmed" fw={700} tt="uppercase">
                                        {rich("popup.otherPages", {host: <Text span inherit tt="none" dir="ltr">{site.host}</Text>})}
                                    </Text>
                                    {others.slice(0, MAX_OTHER_PAGES).map(({url, count}) =>
                                        <UrlRow key={url} url={url} label={url.slice(site.origin.length) || "/"} count={count}
                                                onOpen={() => { if (!locked) setOpenUrl(url) }}/>)}
                                    {others.length > MAX_OTHER_PAGES &&
                                        <Anchor component="button" size="sm" onClick={() => openRecords({site: site.origin})}>
                                            {t("popup.seeAll")}
                                        </Anchor>}
                                </Stack></>}<RateStars/></>}/>
                : <Stack className="flows" gap="sm">
                    {tab.url || IS_POPUP
                        ? <EmptyState title={t("popup.notWeb")}>{rich("popup.notWebHint")}</EmptyState>
                        : <EmptyState title={t("popup.noAccess")}>{t("popup.noAccessHint")}</EmptyState>}
                    <RateStars/>
                </Stack>}
            {notice && <Toast kind="warn">{notice}</Toast>}
            <UrlModal url={openUrl} data={records.data} onClose={wrote => {
                setOpenUrl(null)
                if (wrote) load()
            }}/>
        </div>
    )
}
