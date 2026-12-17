// The extension's tab (options page): All records, plus the Settings, Help and About pages, switched
// by the URL's hash (no router). All records has one row per URL; a click expands that URL's flows,
// without Target / Record / Play (no page under it).
import {useCallback, useEffect, useMemo, useRef, useState} from "react"
import {Button, Container, Group, Stack, Text} from "@mantine/core"
import {IconTrash, IconX} from "@tabler/icons-react"
import AppHeader from "../components/AppHeader.tsx"
import type {RecordsPageName} from "../components/AppHeader.tsx"
import PausedNotice from "../components/PausedNotice.tsx"
import SiteAccessNotice from "../components/SiteAccessNotice.tsx"
import StatusLine from "../components/StatusLine.tsx"
import Toast from "../components/Toast.tsx"
import EmptyState from "../components/EmptyState.tsx"
import RateStars from "../components/RateStars.tsx"
import {isLockedFlow, sharedFileListeners, useVault} from "../lib/vault.ts"
import UrlRow from "../components/UrlRow.tsx"
import ExportDialog from "../components/ExportDialog.tsx"
import ImportDialog from "../components/ImportDialog.tsx"
import {useConfirm} from "../components/ConfirmDialog.tsx"
import UrlFlows from "../components/flows/UrlFlows.tsx"
import SettingsPage from "./SettingsPage.tsx"
import HelpPage from "./HelpPage.tsx"
import AboutPage from "./AboutPage.tsx"
import {listFlows, deleteUrl, writesDone} from "../lib/records.ts"
import {RECORDS_ACTION_KEY} from "../lib/keys.ts"
import {rich, t} from "../lib/i18n.ts"
import {onSite} from "../lib/site.ts"
import {ICON} from "../theme.ts"
import {onStorageChange} from "../hooks/useChromeStorage.ts"
import {useTimedMessage} from "../hooks/useTimedMessage.ts"
import {useRecords} from "../hooks/useRecords.ts"

// The current page is the URL's hash ("options.html#settings"), so a reload and Back / Forward work.
function pageInUrl(): RecordsPageName {
    const name = location.hash.slice(1)
    return name === "settings" || name === "help" || name === "about" ? name : "records"
}

export default function RecordsPage() {
    const [page, setPage] = useState(pageInUrl)
    const {records, setRecords, load, remove} = useRecords()
    // The expanded row, one at a time, kept in localStorage ("": none). Each row's React key, which a URL keeps when its address changes, so the
    // row stays as it is, unsaved edits included.
    const [openUrl, setOpenUrl] = useState<PageKey>(() => localStorage.getItem("openUrl") ?? "")
    const rowKeys = useRef(new Map<PageKey, string>())
    const rowKey = (url: PageKey) => {
        let key = rowKeys.current.get(url)
        if (!key) rowKeys.current.set(url, key = crypto.randomUUID())
        return key
    }
    const expand = (url: PageKey) => {
        setOpenUrl(url)
        localStorage.setItem("openUrl", url)
    }
    const [ask, confirmDialog] = useConfirm()
    const [dialog, setDialog] = useState<"export" | "import" | null>(null)
    const [notice, setNotice] = useTimedMessage<string>(5000) // the last import's result line
    const [site, setSite] = useState<string | null>(null) // All records shows only this origin's URLs

    // A menu item picked here or in the side panel: open that dialog or page.
    const act = useCallback((action: RecordsAction) => {
        if (typeof action === "object") {
            setSite(action.site)
            action = "records"
        }
        if (action === "export" || action === "import") return setDialog(action)
        if (action !== pageInUrl()) location.hash = action // hashchange, below, shows it
        else if (action === "records") load()
    }, [load])
    useEffect(() => {
        const show = () => {
            setPage(pageInUrl())
            if (pageInUrl() === "records") load() // may have changed while another page showed
        }
        window.addEventListener("hashchange", show)
        return () => window.removeEventListener("hashchange", show)
    }, [load])
    // Another profile saved to the shared file while this page is open.
    useEffect(() => {
        sharedFileListeners.add(load)
        return () => { sharedFileListeners.delete(load) }
    }, [load])
    // Left by the side panel's menu, on load or when this tab was already open. Taken once.
    useEffect(() => {
        const take = async () => {
            const {[RECORDS_ACTION_KEY]: action} = await chrome.storage.session.get<SessionStorage>(RECORDS_ACTION_KEY).catch((): SessionStorage => ({}))
            if (!action) return
            chrome.storage.session.remove(RECORDS_ACTION_KEY)
            if (action === "records") setSite(null) // the menu's Manage all records: every site again
            act(action)
        }
        take()
        return onStorageChange("session", RECORDS_ACTION_KEY, action => { if (action) take() })
    }, [act])

    const counts = useMemo(() => {
        const counts: Record<PageKey, number> = {}
        for (const flow of records?.data ? listFlows(records.data) : []) counts[flow.url] = (counts[flow.url] || 0) + 1
        return counts
    }, [records?.data])
    const allUrls = Object.keys(counts) // listFlows is already sorted by URL
    const urls = site ? allUrls.filter(url => onSite(url, site)) : allUrls
    // How many flows of each URL are locked here (sealed with a key this profile doesn't hold).
    const held = useVault()?.held
    const lockedCounts = useMemo(() => {
        const counts: Record<PageKey, number> = {}
        for (const f of records?.data && held ? listFlows(records.data) : []) if (isLockedFlow(f, held!)) counts[f.url] = (counts[f.url] || 0) + 1
        return counts
    }, [records?.data, held])
    // Same as the URL screen's Clear all: every flow saved under that URL, in every profile.
    const askDeleteUrl = (url: PageKey) => ask({
        title: t("records.deleteTitle"),
        text: <>{rich("common.deleteAll", {count: counts[url], url})}{lockedCounts[url] > 0 && " " + t("common.lockedPart", {count: lockedCounts[url]})} {t("common.continue")}</>,
        label: t("common.delete"), Icon: IconTrash,
        run: () => remove(fresh => deleteUrl(fresh, url), error => setRecords(r => ({...r, error}))),
    })
    // A row wrote (or is about to: a reorder is announced first): read again once it is saved.
    const onWrite = () => { setTimeout(() => writesDone().then(load, load)) }
    const onMoved = (from: PageKey, to: PageKey, data: Records) => {
        if (!counts[to]) rowKeys.current.set(to, rowKey(from)) // else its flows join that row
        rowKeys.current.delete(from)
        expand(to)
        setRecords({data})
    }
    const back = () => act("records")

    return (
        <div className="app">
            <AppHeader page={page} onAction={act}/>
            <PausedNotice/>
            <SiteAccessNotice/>
            <Container size="md" w="100%" py={24}>
                {page === "settings" && <SettingsPage onBack={back}/>}
                {page === "help" && <HelpPage onBack={back}/>}
                {page === "about" && <AboutPage onBack={back} onHelp={() => act("help")}/>}
                {page === "records" &&
                <Stack gap="sm">
                    <Text fw={700} size="lg">{t("nav.records")}</Text>
                    {site &&
                        <Group>
                            <Button variant="light" rightSection={<IconX size={ICON.md}/>} onClick={() => setSite(null)}
                                    title={t("records.showAll")} aria-label={t("records.removeFilter", {site: new URL(site).host})}>
                                {t("records.site", {site: new URL(site).host})}
                            </Button>
                        </Group>}
                    {records?.error &&
                        <StatusLine kind="error">
                            {t("records.readError", {reason: records.error})}
                        </StatusLine>}
                    {records?.data && !allUrls.length &&
                        <EmptyState title={t("records.empty")}>{t("records.emptyHint")}</EmptyState>}
                    {records?.data && allUrls.length > 0 && !urls.length &&
                        <EmptyState title={t("records.emptySite")}>{t("records.emptySiteHint")}</EmptyState>}
                    {urls.map(url =>
                        <UrlRow key={rowKey(url)} url={url} count={counts[url]} locked={lockedCounts[url]} open={url === openUrl}
                                onOpen={() => expand(url === openUrl ? "" : url)} onDelete={() => askDeleteUrl(url)}>
                            <UrlFlows url={url} initialData={records!.data} onWrite={onWrite} onMoved={onMoved}/>
                        </UrlRow>)}
                </Stack>}
            </Container>
            <RateStars/>

            {notice && <Toast kind="success">{notice}</Toast>}
            {confirmDialog}
            <ExportDialog opened={dialog === "export"} onClose={() => setDialog(null)}/>
            <ImportDialog opened={dialog === "import"} onClose={() => setDialog(null)} onImported={text => {
                setDialog(null)
                setNotice(text)
                act("records")
            }}/>
        </div>
    )
}
