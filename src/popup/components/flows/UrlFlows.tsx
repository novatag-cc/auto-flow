// The flows screen of one URL: the bar, one FlowCard per flow, and Save all. The side panel shows it for
// the page under it (tabUrl set: wildcard flows that also run there are listed too, and Play / Target /
// Record work on that tab); the records page shows it in the URL's expanded row and the side panel in a modal (tabUrl null: those are hidden).
import {Fragment, useCallback, useEffect, useMemo, useRef, useState} from "react"
import type {ReactNode} from "react"
import {Button, Group, Paper, Stack, Text} from "@mantine/core"
import {IconArrowDown, IconDeviceFloppy, IconEraser, IconPlayerStopFilled} from "@tabler/icons-react"
import FlowCard from "./FlowCard.tsx"
import FlowLink, {FlowLinkChoice, redirectPage} from "./FlowLink.tsx"
import UrlBar from "./UrlBar.tsx"
import StatusLine from "../StatusLine.tsx"
import Toast from "../Toast.tsx"
import EmptyState from "../EmptyState.tsx"
import Notice from "../Notice.tsx"
import {useConfirm} from "../ConfirmDialog.tsx"
import {store, urlMatches, listFlows, deleteFlow, deleteUrl, reorderFlows, applyEditor, moveUrl, linkFlow, addLinkedFlow, flowAttempts, updateRecords, writesDone} from "../../lib/records.ts"
import {closePopup, locksPanel, playOnTab} from "../../lib/tab.ts"
import {isLockedFlow, openRecords, openRunSteps, readKeyring, useVault} from "../../lib/vault.ts"
import {rich, t} from "../../lib/i18n.ts"
import {dropFlow, linkKey, linkOf, linkSlot, movedTo, relink} from "../../lib/links.ts"
import type {LinkCard} from "../../lib/links.ts"
import {readOpenFlows, updateOpenFlows} from "../../lib/openFlows.ts"
import {settings} from "../../lib/settings.ts"
import {useAutoSave, useChromeStorage} from "../../hooks/useChromeStorage.ts"
import {useRecords} from "../../hooks/useRecords.ts"
import {useTimedMessage} from "../../hooks/useTimedMessage.ts"
import type {FlowPlace} from "../../hooks/useFlowEditor.ts"
import {useDragReorder} from "../../hooks/useDragReorder.tsx"
import {useScrollbarPadding} from "../../hooks/useScrollbarPadding.ts"
import {ICON, SPACE} from "../../theme.ts"

// A flow that exists only on screen until it is saved: right away with auto save, else by its Save,
// Save all, Record / Target (which save first) or a reorder. Auto-run starts off.
const newDraft = (url: PageKey, n: number): Flow => ({url, id: crypto.randomUUID(), name: t("flow.defaultName", {n}), steps: [], disabled: true, created: Date.now()})
const keyOf = (f: {url: PageKey, id: FlowId}) => `${f.url}\n${f.id}`
const sameFlow = (a: FlowRef, b: FlowRef) => keyOf(a) === keyOf(b)
/** What a card edits of its flow. */
const contentOf = (f: Flow) => JSON.stringify([f.name, !!f.disabled, f.steps])
const NO_KEYS = new Set<string>()

interface UrlFlowsProps {
    url: PageKey
    tabUrl?: string | null
    /** A step that failed in a run: its card opens with the step marked, until it remounts for another reason. */
    fix?: FixRequest | null
    /** What ends the bar (the modal's close button). */
    extra?: ReactNode
    /** The Play running on the tab ("all" or "<url>\n<flowId>", see usePlaying), or null. While set, a
     * notice (with onStop) shows on top and everything below is disabled by one <fieldset disabled>
     * (not by the panel's own Target, see locksPanel); the button that started the run shows it playing. */
    playing?: PlayWhich | null
    onStop?: () => void
    /** The flow a recording on the tab is at, whose card opens. */
    recording?: FlowRef | null
    /** The records already read (the records page's): shown at once instead of read again. */
    initialData?: Records
    /** Called after anything here wrote the records, so the caller knows to read them again. */
    onWrite?: () => void
    /** Called after the bar's address moved every flow to another one, with the records as written. */
    onMoved?: (from: PageKey, to: PageKey, records: Records) => void
    /** The empty state's line under its title, instead of the hint to add a flow. */
    emptyText?: ReactNode
    /** Shown after the cards, in their scroll box (the side panel's other pages of the site). */
    below?: ReactNode
}

export default function UrlFlows({url, tabUrl = null, fix = null, extra = null, playing = null, onStop, recording = null, initialData, onWrite, onMoved, emptyText, below}: UrlFlowsProps) {
    // New flows not read back from storage yet. A page with no flows shows the empty state,
    // never a placeholder flow, so deleting the last one really leaves none. A read drops them.
    const [drafts, setDrafts] = useState<Flow[]>([])
    // A failed read draws no editor at all, so nothing can be saved over the real records.
    // loadCount: the cards' keys, so they remount after every read.
    const {records, setRecords, load, loads: loadCount, remove} = useRecords(() => setDrafts([]), initialData)
    const writeRef = useRef(onWrite)
    writeRef.current = onWrite
    const wrote = () => writeRef.current?.()
    const [error, setError] = useTimedMessage<string>(5000)
    const [ask, confirmDialog] = useConfirm()
    // Each card's open state (FlowPlace.card). Cards remount after every reload (Clear all…);
    // this keeps an open card open and a closed one closed, wherever it ends up.
    const openCards = useRef<Record<string, boolean>>({})
    // How each flow's card was left the last time.
    const [savedOpen] = useState(readOpenFlows)
    // Each flow's place by key: what its card keeps when its address changes.
    const places = useRef(new Map<string, FlowPlace>())
    const placeOf = ({url, id}: Flow) => {
        let place = places.current.get(keyOf({url, id}))
        if (!place) places.current.set(keyOf({url, id}), place = {url, id, card: crypto.randomUUID()})
        return place
    }
    const flowsBox = useRef<HTMLDivElement>(null)
    useScrollbarPadding(flowsBox, SPACE.pagePx) // .flows' padding, --af-page-px
    const [autoSave] = useAutoSave()
    // A flow sealed with a key this profile doesn't hold is locked: listed, never edited or run.
    const vault = useVault()
    const held = vault?.held ?? NO_KEYS
    const needsKey = !!vault?.needsKey
    // Cards with unsaved changes (FlowPlace.card -> true), for the footer's Save all; saveAll bumps to run it.
    const [unsaved, setUnsaved] = useState<Record<string, boolean>>({})
    const [saveAll, setSaveAll] = useState(0)

    // The records read again by the caller: a flow changed elsewhere (Record or Target, another page
    // of the extension) has its card remounted, so it shows and later saves the new steps; a card
    // with unsaved edits stays as it is, unless it is the one Record or Target wrote. seen: each
    // card's flow as last read or saved here. remounts: part of each card's key.
    const seen = useRef(new Map<string, string>())
    const [remounts, setRemounts] = useState<Record<string, number>>({})
    const tool = useRef<{card: string, resume: () => void} | null>(null)
    const latest = useRef({unsaved, playing})
    latest.current = {unsaved, playing}
    useEffect(() => {
        if (!initialData) return
        setRecords({data: initialData})
        const changed: string[] = []
        for (const flow of listFlows(initialData)) {
            const {card} = placeOf(flow)
            const before = seen.current.get(card), now = contentOf(flow)
            seen.current.set(card, now)
            if (before !== undefined && before !== now && (!latest.current.unsaved[card] || tool.current?.card === card)) changed.push(card)
        }
        // The tool wrote the flow (remounted), or ended without writing anything (its card goes on).
        if (tool.current && changed.includes(tool.current.card)) tool.current = null
        else if (tool.current && !latest.current.playing) {
            tool.current.resume()
            tool.current = null
        }
        if (changed.length) setRemounts(r => ({...r, ...Object.fromEntries(changed.map(card => [card, (r[card] ?? 0) + 1]))}))
    }, [initialData])
    const onTool = useCallback(({card}: FlowPlace, resume: () => void) => {
        if (latest.current.playing) tool.current = {card, resume}
        else resume() // stopped while it started: the read that follows its end may be over already
    }, [])
    // Where the fix shows: the mount of its card it came in.
    const fixMount = useRef<{at: number, mount: string} | null>(null)

    const data = records?.data
    const flows = useMemo(() => data ? listFlows(data) : [], [data])
    // The flows that run on the page, oldest first: its own and the wildcard ones.
    const onPage = tabUrl ? flows.filter(f => f.url === url || urlMatches(tabUrl, f.url)).sort((a, b) => a.created - b.created) : []
    // The Settings page's limit, followed live: that page may be open in another tab.
    const [defaultAttempts] = useChromeStorage("local", "settings", v => (v as Partial<Settings> | undefined)?.maxAttempts)
    // The address in the bar, which Add flow and Clear all act on: the one typed there; else the page's
    // own, unless only wildcard flows run on it.
    const [typed, setTyped] = useState<PageKey | null>(null)
    const address = typed ?? (onPage.some(f => f.url === url) ? url : onPage[0]?.url ?? url)
    const own = flows.filter(f => f.url === address)
    // Saved flows in run order (creation order), then the new unsaved ones.
    const saved = tabUrl ? onPage : own
    const added = drafts.filter(d => !saved.some(f => f.id === d.id))
    const shown = [...saved, ...added]
    // Reordering rewrites every flow's place, locked ones included, which this profile can't change.
    const anyLocked = shown.some(f => isLockedFlow(f, held))
    const canDrag = shown.length > 1 && !anyLocked
    // Flows a link can't be moved to: locked, or not saved yet.
    const refusesLink = (flow: Flow) => isLockedFlow(flow, held) || added.includes(flow)

    const addFlow = () => setDrafts([...added, newDraft(address, own.length + added.length + 1)])
    // The cards' callbacks: the same functions on every render (FlowCard is memoized), told which flow.
    const removeFlow = useCallback((flow: {url: PageKey, id: FlowId}) => {
        updateOpenFlows(saved => { delete saved[keyOf(flow)] })
        setDrafts(ds => ds.filter(d => d.id !== flow.id))
        setRecords(r => ({...r, data: {...r!.data, ...deleteFlow(r!.data!, flow.url, flow.id)}}))
        wrote()
    }, [])
    const onSaved = useCallback((written: Records, place?: FlowPlace) => {
        const flow = place && listFlows(written).find(f => f.url === place.url && f.id === place.id)
        if (flow) seen.current.set(place.card, contentOf(flow))
        setRecords({data: written})
        wrote()
    }, [])
    const onDirtyChange = useCallback((card: string, dirty: boolean) =>
        setUnsaved(u => !!u[card] === dirty ? u : {...u, [card]: dirty}), [])
    const onOpenChange = useCallback(({url, id, card}: FlowPlace, open: boolean) => {
        openCards.current[card] = open
        updateOpenFlows(saved => { saved[keyOf({url, id})] = open })
    }, [])

    // A new address in the bar: every flow of the old one moves there, saved at once. The cards stay as
    // they are, unsaved edits included.
    async function changeAddress(to: PageKey) {
        const from = address
        if (own.length || added.length) {
            try {
                let ids: Record<FlowId, FlowId> = {}
                const written = await updateRecords(fresh => {
                    if (listFlows(fresh).some(f => f.url === from && isLockedFlow(f, held))) throw new Error(t("flows.lockedOne"))
                    const moved = moveUrl(fresh, from, to)
                    ids = moved.ids
                    return moved.patch
                })
                updateOpenFlows(saved => {
                    for (const place of places.current.values()) {
                        if (place.url !== from) continue
                        delete saved[keyOf(place)]
                        Object.assign(place, {url: to, id: ids[place.id] ?? place.id})
                        if (place.card in openCards.current) saved[keyOf(place)] = openCards.current[place.card]
                    }
                })
                const data = await openRecords(written, (await readKeyring()).keys) // cards of flows already there may show up
                places.current = new Map([...places.current.values()].map(place => [keyOf(place), place]))
                setDrafts(ds => ds.map(d => d.url === from ? {...d, url: to} : d))
                onMoved?.(from, to, data)
                onSaved(data)
            } catch (err) {
                setError(t("flows.cantMove", {reason: (err as Error).message}))
                return false
            }
        }
        setTyped(to)
        return true
    }

    // Drag-and-drop of whole flows; only the card's grip starts it. The new order shows in the same
    // frame as the drop (no reload in between, which flashed the old order), the cards slide into it,
    // and it is saved in the background. Cards don't remount, so open/closed state and unsaved edits stay.
    const drag = useDragReorder({items: shown, keyOf, box: flowsBox, moved: "flow.moved", onMove: order => {
        wrote()
        // New flows get saved (empty) too, so they can hold their place.
        const reorder = (records: Records) => {
            let next = records
            for (const draft of added) {
                next = {...next, ...applyEditor(next, draft.url, draft.id, {name: draft.name, steps: [], enabled: !draft.disabled, created: draft.created})}
            }
            return {...next, ...reorderFlows(next, order)}
        }
        setRecords(r => ({...r, data: reorder(r!.data!)}))
        setDrafts([])
        updateRecords(reorder).catch(err => {
            setError(t("flows.cantReorder", {reason: err.message}))
            load()
        })
    }, guests: {
        slotOf: key => linkSlot(shown, linkOf(flows, key)!),
        canDrop: (key, at) => {
            const link = linkOf(flows, key)
            return !!link && !!dropFlow(shown, link, at, refusesLink)
        },
        onDrop: (key, at) => {
            const link = linkOf(flows, key)!, flow = dropFlow(shown, link, at, refusesLink)!
            const moved = movedTo(link, flow)
            moveLink(link, moved)
            return {key: linkKey(moved.side, moved.holder), said: t("link.moved", {name: flow.name || t("flow.thisFlow")})}
        },
    }})

    // Shown in the same frame as the drop, like a reorder, and saved in the background.
    async function moveLink(from: LinkCard, to: LinkCard) {
        const show = (a: LinkCard, b: LinkCard) => setRecords(r => r?.data ? {...r, data: {...r.data, ...relink(r.data, a, b)}} : r)
        show(from, to)
        try {
            let fits = true
            const written = await updateRecords(fresh => {
                const patch = relink(fresh, from, to)
                fits = !!patch.flows
                return patch
            })
            if (fits) wrote()
            else onSaved(await openRecords(written, (await readKeyring()).keys)) // changed elsewhere: shows what is saved
        } catch (err) {
            show(to, from)
            setError(t("editor.cantSave", {reason: (err as Error).message}))
        }
    }
    // What a link's card gets from the flow that holds it: nothing when that one is locked.
    const linkProps = (side: LinkCard["side"], holder: Flow) => {
        if (isLockedFlow(holder, held)) return {}
        const key = linkKey(side, holder)
        return {
            onRemove: () => link(holder, null, null),
            dragProps: drag.guestProps(key), gripProps: shown.length > 1 ? drag.gripProps : null, dragging: drag.dragging === key,
        }
    }

    // The flow a card's flow continues in, on another page; "new": one made there, empty, with Auto-run off.
    async function link(flow: Flow, page: PageKey | null, to: Flow | "new" | null) {
        try {
            const written = await updateRecords(fresh => {
                if (to !== "new") return linkFlow(fresh, placeOf(flow), to)
                const n = listFlows(fresh).filter(f => f.url === page).length + 1
                return addLinkedFlow(fresh, placeOf(flow), page!, t("flow.defaultName", {n})).patch
            })
            onSaved(await openRecords(written, (await readKeyring()).keys))
        } catch (err) {
            setError(t("editor.cantSave", {reason: (err as Error).message}))
        }
    }

    const lockedHere = own.filter(f => isLockedFlow(f, held)).length
    const askClearUrl = () => ask({
        title: t("flows.clearTitle"),
        text: <>{rich("common.deleteAll", {count: own.length, url: address})}{lockedHere > 0 && " " + t("common.lockedPart", {count: lockedHere})} {t("common.continue")}</>,
        label: t("common.clearAll"), Icon: IconEraser, run: () => remove(fresh => deleteUrl(fresh, address), setError).then(wrote),
    })

    // Same as a page load: the saved, enabled flows that match the page, in creation order.
    // Manual, so it isn't counted against max attempts.
    async function playAll() {
        try {
            await writesDone()
            const steps = await openRunSteps(await store.get(), tabUrl!) // locked flows left out, values decrypted
            if (!steps.length) return setError(t(anyLocked ? "flows.noneLocked" : "flows.none"))
            if (await playOnTab(steps, "all") === "busy") return setError(t("flow.busy"))
            closePopup()
        } catch (err) {
            setError(t("flow.cantPlay", {reason: (err as Error).message}))
        }
    }

    const unsavedCount = shown.filter(f => unsaved[placeOf(f).card]).length
    return (
        <div className="url-flows">
            {playing &&
                <Notice className="playing-notice" color="blue" actionColor="red"
                        actionLabel={t("common.stop")} actionIcon={IconPlayerStopFilled} onAction={onStop!}>
                    {t(playing === "record" ? "flows.recording" : playing === "pick" ? "flows.picking" : "flows.playing")}
                </Notice>}
            {/* display: contents, so the bar, the cards and the footer stay the column's own items. */}
            <fieldset className="lock" disabled={locksPanel(playing)}>
            <UrlBar address={address} addressLocked={lockedHere > 0} onAddressChange={changeAddress} tabUrl={tabUrl} count={shown.length} ownCount={own.length} playingAll={playing === "all"} canAdd={!!data}
                    onClearAll={askClearUrl} onPlayAll={playAll} onAdd={addFlow} extra={extra}/>

            <Stack ref={flowsBox} className="flows" gap="sm">
                {records?.error &&
                    <StatusLine kind="error">
                        {t("flows.readError", {reason: records.error})}
                    </StatusLine>}
                {data && !shown.length &&
                    <EmptyState title={t("flows.empty")}>{emptyText ?? rich("flows.emptyHint")}</EmptyState>}
                {/* The flows run one after another, top to bottom: an arrow between each two. */}
                {data && shown.map((flow, i) => {
                    const {card} = placeOf(flow)
                    const mount = `${loadCount}:${card}:${remounts[card] ?? 0}`
                    let flowFix = fix?.url === flow.url && fix.id === flow.id ? fix : null
                    if (flowFix && fixMount.current?.at !== flowFix.at) fixMount.current = {at: flowFix.at, mount}
                    const key = mount + (flowFix ? `:${flowFix.at}` : "")
                    if (fixMount.current?.mount !== mount) flowFix = null
                    const locked = isLockedFlow(flow, held)
                    const next = flow.next && flows.find(f => sameFlow(f, flow.next!))
                    const page = redirectPage(flow, flow.url.includes("*") ? tabUrl ?? "" : flow.url)
                    const comesFrom = flows.filter(f => f.next && sameFlow(f.next, flow))
                    const arrow = <div className="flow-arrow" {...drag.arrowProps}><IconArrowDown size={ICON.xl}/></div>
                    const linked = added.includes(flow) ? null
                        : next ? <FlowLink label={t("link.continuesAt")} flow={next} {...linkProps("next", flow)}/>
                        : page && !locked ? <FlowLinkChoice url={page} choices={flows.filter(f => f.url === page && keyOf(f) !== keyOf(flow))} onLink={to => link(flow, page, to)}/>
                        : null
                    return [
                    drag.placeholder(i),
                    i > 0 && <Fragment key={`arrow:${keyOf(flow)}`}>{arrow}</Fragment>,
                    <Group key={key} {...drag.itemProps(i, keyOf(flow))} gap={8} align="flex-start" wrap="nowrap"
                           className={"flow-row" + (drag.dragging === keyOf(flow) ? " dragging" : "")}>
                        <Stack flex={1} miw={0} gap="sm">
                        {comesFrom.length > 0 && <>
                            <Stack gap={6}>
                                {comesFrom.map(f => <FlowLink key={keyOf(f)} label={t("link.comesFrom")} flow={f} {...linkProps("from", f)}/>)}
                            </Stack>
                            {arrow}
                        </>}
                        <Paper withBorder radius="md" p={SPACE.cardP} bg="white">
                            <FlowCard flow={flow} place={placeOf(flow)} tabUrl={tabUrl}
                                      maxAttempts={flowAttempts(data.maxAttempts, flow, tabUrl) || defaultAttempts || settings.maxAttempts}
                                      isNew={drafts.includes(flow)} showUrl={flow.url !== address}
                                      playing={playing === keyOf(flow)} recorded={!!recording && keyOf(recording) === keyOf(flow)} locked={locked} needsKey={needsKey}
                                      autoSave={autoSave} unsaved={added.includes(flow)} saveAllTick={saveAll}
                                      fix={flowFix}
                                      onSaved={onSaved} onDirtyChange={onDirtyChange} onOpenChange={onOpenChange} onTool={onTool} onDeleted={removeFlow}
                                      gripProps={canDrag ? drag.gripProps : null}
                                      initiallyOpen={!!flowFix || (openCards.current[card] ?? (drafts.includes(flow) || !!savedOpen[keyOf(flow)]))}/>
                        </Paper>
                        {linked && <>{arrow}{linked}</>}
                        </Stack>
                    </Group>,
                    ]
                })}
                {drag.placeholder(shown.length)}
                {below}
            </Stack>

            {/* Auto save off: Save all, for every card with changes (new flows included). */}
            {autoSave === false && unsavedCount > 0 &&
                <Group className="url-footer" justify="space-between" wrap="nowrap" gap="md">
                    <Text size="sm" c="dimmed">{t("flows.unsaved", {count: unsavedCount})}</Text>
                    <Button leftSection={<IconDeviceFloppy size={ICON.md}/>} disabled={!shown.length}
                            onClick={() => setSaveAll(n => n + 1)}>
                        {t("flows.saveAll")}
                    </Button>
                </Group>}
            </fieldset>

            {error && <Toast kind="error">{error}</Toast>}
            {confirmDialog}
        </div>
    )
}
