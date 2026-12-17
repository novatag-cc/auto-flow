// One flow (a page can have several) as an accordion card: header, steps, Add step, footer. The URL screen
// (UrlFlows) renders one per flow, in the side panel and in the records page's modal. Without tabUrl (the
// modal) Target, Record and Play are hidden, since they work on the tab under the side panel.
// Memoized: the list re-renders on every save and drag-over, and a card only needs to when its own
// props change (see sameProps).
import {memo, useEffect, useId, useRef, useState} from "react"
import type {HTMLAttributes} from "react"
import {flushSync} from "react-dom"
import {Box, Button, Collapse, Stack} from "@mantine/core"
import {IconEraser, IconGripVertical, IconPlayerRecordFilled, IconPlus, IconTrash} from "@tabler/icons-react"
import FlowHeader from "./FlowHeader.tsx"
import StepRow from "./StepRow.tsx"
import FlowFooter from "./FlowFooter.tsx"
import EmptyState from "../EmptyState.tsx"
import Toast from "../Toast.tsx"
import {useConfirm} from "../ConfirmDialog.tsx"
import {deleteFlow, deleteRecords, normalize, writesDone} from "../../lib/records.ts"
import {settings} from "../../lib/settings.ts"
import {closePopup, playOnTab, startOnPage, targetFromPanel} from "../../lib/tab.ts"
import {isComplete, missingFields, readRow, toRow} from "../../lib/steps.ts"
import type {StepRow as Row} from "../../lib/steps.ts"
import {rich, t} from "../../lib/i18n.ts"
import {useDragReorder} from "../../hooks/useDragReorder.tsx"
import {useFlowEditor} from "../../hooks/useFlowEditor.ts"
import type {FlowEditorOptions, FlowPlace} from "../../hooks/useFlowEditor.ts"
import {reducedMotion} from "../../lib/motion.ts"
import {markOpenedForRecording, openedForRecording} from "../../lib/openFlows.ts"
import {ICON, IS_PANEL, SPACE} from "../../theme.ts"

// The list's callbacks get the flow, so it can pass the same functions to every card.
interface FlowCardProps extends Omit<FlowEditorOptions, "reveal" | "onDirtyChange"> {
    initiallyOpen: boolean
    /** Tells the list, which remounts the cards after a reload, so it can keep each one as it was. */
    onOpenChange?: (place: FlowPlace, open: boolean) => void
    /** Tells the list what is unsaved. */
    onDirtyChange?: (card: string, dirty: boolean) => void
    /** Record started writing this flow's steps; resume: to call if it ends without a change. */
    onTool?: (place: FlowPlace, resume: () => void) => void
    /** Just added with Add flow: brought into view. */
    isNew: boolean
    showUrl: boolean
    /** The list's drag grip props (useDragReorder), when the flows can be reordered: the grip shows
     * in the header, left of the chevron, and makes the whole row draggable. */
    gripProps?: HTMLAttributes<HTMLElement> | null
    /** This flow's Play is running on the tab; its Play buttons show it (the list disables the rest). */
    playing?: boolean
    /** A recording on the tab is at this flow: the card opens and comes into view, once. */
    recorded?: boolean
    /** It fills values sealed with a key this profile doesn't hold: shown with a lock, nothing in it
     * can be changed or run; it can only be deleted. */
    locked?: boolean
    onDeleted: (flow: {url: PageKey, id: FlowId}) => void
}

function FlowCard({initiallyOpen, onOpenChange, onDirtyChange, onTool, isNew, showUrl, gripProps = null, playing = false, recorded = false, locked = false, onDeleted, ...rest}: FlowCardProps) {
    const options = {...rest, onDirtyChange: (dirty: boolean) => onDirtyChange?.(rest.place.card, dirty)}
    const {flow, place, tabUrl, fix} = options
    const {url} = flow
    const root = useRef<HTMLDivElement>(null)
    const stepsBox = useRef<HTMLDivElement>(null)
    const recordedKey = `${url}\n${flow.id}`
    const [open, setOpen] = useState(initiallyOpen || recorded && !openedForRecording(recordedKey))
    const bodyId = useId() // the expand button's aria-controls
    const editor = useFlowEditor({...options, reveal: () => setOpen(true)})
    const {rows, setRows, name, autoSave, dirty, touch, update, save, flush, saveNow, checkUnique, flowTarget, error, warn} = editor
    const [ask, confirmDialog] = useConfirm()
    useEffect(() => { onOpenChange?.(place, open) }, [open])
    // A flow just added shows up at the end of the page: bring it into view.
    useEffect(() => {
        if (isNew) root.current!.scrollIntoView({behavior: reducedMotion() ? "auto" : "smooth", block: "nearest"})
    }, [isNew])
    useEffect(() => {
        if (!recorded || openedForRecording(recordedKey)) return
        setOpen(true)
        // Into view once the card has opened; a step recorded before that remounts it, which starts this over.
        const timer = setTimeout(() => {
            markOpenedForRecording(recordedKey)
            root.current!.scrollIntoView({behavior: reducedMotion() ? "auto" : "smooth", block: "nearest"})
        }, 250)
        return () => clearTimeout(timer)
    }, [recorded])
    // A failed step: bring it into view once the card has opened.
    useEffect(() => {
        if (!fix) return
        const timer = setTimeout(() => root.current!.querySelectorAll("[data-step-row]")[fix.index]
            ?.scrollIntoView({behavior: reducedMotion() ? "auto" : "smooth", block: "center"}), 250)
        return () => clearTimeout(timer)
    }, [])
    const steps = rows.length

    const live = useRef(editor) // as it is when the pick comes back
    live.current = editor
    async function pick(row: Row) {
        const field = root.current!.querySelectorAll<HTMLElement>('[data-field="selector"]')[rows.indexOf(row)]
        const index = rows.filter(isComplete).indexOf(row) // -1 for a new or unfinished row: appended
        const target = {flow: flowTarget(), index, ...readRow(row), language: settings.language}
        focused.current = field
        try {
            if (IS_PANEL) {
                const selector = await targetFromPanel(target, field)
                if (selector === null) focusToType(field) // stopped: the selector can be typed
                if (!selector) return
                flushSync(() => live.current.update(row.id, {selector}, true))
                if (live.current.autoSave === false) await live.current.save()
                return
            }
            // The popup closes, as it would at the click on the page, and the picker saves the step itself, into
            // this flow at the row's position. This flow's unsaved edits are saved first so they survive.
            editor.hold(true)
            if (!await startOnPage("pick", target, () => save(t("flow.savedBeforePicking")))) return editor.hold(false)
            closePopup()
        } catch (err) {
            editor.hold(false)
            focusToType(field)
            error(t("flow.cantPick", {reason: (err as Error).message}))
        }
    }
    // In the side panel, an empty selector field starts Target when it gets the focus. Not the field
    // that has it already: the browser focuses it again whenever the panel's window gets the focus back.
    const focused = useRef<HTMLElement | null>(null)
    function onSelectorFocus(row: Row, field: HTMLElement) {
        if (focused.current === field) return
        focused.current = field
        if (IS_PANEL && tabUrl && row.action !== "redirect" && !row.selector.trim()) pick(row)
    }
    function focusToType(field?: HTMLElement | null) {
        if (!field) return
        focused.current = field
        field.focus()
    }
    // Records clicks and edited fields on the page as new steps of this flow; like picking, the
    // recorder saves each step itself. It replaces the flow's steps, so with steps there it asks first.
    function askRecord() {
        if (!steps) return record()
        ask({
            title: t("flow.recordTitle"),
            text: t("flow.recordText", {count: steps}),
            label: t("flow.recordConfirm"), Icon: IconPlayerRecordFilled, run: record,
        })
    }
    // The existing steps are cleared by the recorder itself (clear), once it was injected and
    // runs, so when it can't be injected the flow keeps them. Other unsaved edits are saved first.
    async function record() {
        try {
            editor.hold(true)
            if (!await startOnPage("record", {flow: flowTarget(), firstDelay: settings.defaultDelay, clear: true, language: settings.language},
                () => save(t("flow.savedBeforeRecording")))) return editor.hold(false)
            onTool?.(place, () => editor.hold(false))
            closePopup()
        } catch (err) {
            editor.hold(false)
            error(t("flow.cantRecord", {reason: (err as Error).message}))
        }
    }
    // A new step only once the last one is complete, so the flow never grows a half-filled step;
    // otherwise point at what is missing.
    function addStep() {
        const last = rows[rows.length - 1]
        const missing = last ? missingFields(last) : []
        if (missing.length) {
            setRows(rs => rs.map(r => r === last ? {...r, invalid: Object.fromEntries(missing.map(f => [f, true]))} : r))
            focusToType(lastRow()?.querySelector<HTMLElement>(`[data-field="${missing[0]}"]`))
            return error(t(missing[0] === "value" ? "flow.finishValue" : last.action === "redirect" ? "flow.finishAddress" : "flow.finishSelector", {n: rows.length}))
        }
        setRows(rs => [...rs, toRow(normalize({selector: "", delay: settings.defaultDelay}))])
        touch(true)
        setOpen(true)
        setTimeout(() => lastRow()?.querySelector<HTMLElement>('[data-field="selector"]')?.focus())
    }
    const lastRow = () => [...root.current!.querySelectorAll("[data-step-row]")].at(-1)
    // Starts the saved flow on the tab: the bar on the page shows the progress and has Stop. Only offered
    // when there is nothing unsaved (with auto save, a waiting save runs first), so what runs is what is saved. A failure opens the card so its message shows.
    async function play() {
        flush()
        await writesDone() // a new address may be on its way
        const {url, id} = place
        // source: where each step is saved, so a failed step can be opened to fix.
        const runSteps = rows.filter(isComplete).map((row, index) => ({...readRow(row), source: {url, id, index}}))
        const failed = (text: string) => {
            setOpen(true)
            error(text)
        }
        try {
            if (await playOnTab(runSteps, `${url}\n${id}`) === "busy") return failed(t("flow.busy"))
            closePopup()
        } catch (err) {
            failed(t("flow.cantPlay", {reason: (err as Error).message}))
        }
    }
    async function clearAll() {
        if (await save(t("flow.allRemoved"), [])) setRows([])
    }
    // Nothing to lose in a flow without steps: delete it without asking. A locked one may be the last
    // copy of values nobody can decrypt anymore, or of a key another profile still holds.
    const askDeleteFlow = () => locked ? ask({
        title: t("flow.deleteLockedTitle"),
        text: t("flow.deleteLockedText"),
        label: t("common.deleteFlow"), Icon: IconTrash, run: removeFlow,
    }) : rows.length === 0 ? removeFlow() : ask({
        title: t("flow.deleteTitle"),
        text: rich("flow.deleteText", {name: name || t("flow.thisFlow"), count: steps, url}),
        label: t("common.deleteFlow"), Icon: IconTrash, run: removeFlow,
    })
    async function removeFlow() {
        editor.dropPending()
        if (await deleteRecords(fresh => deleteFlow(fresh, place.url, place.id), error)) onDeleted(place)
    }
    function removeStep(row: Row, i: number) {
        const remove = () => {
            setRows(rs => rs.filter(r => r.id !== row.id))
            touch(true)
            if (!autoSave) warn(t("flow.stepRemoved"))
        }
        // A blank step goes without asking.
        if (!row.selector?.trim() && !String(row.value ?? "").trim()) return remove()
        ask({
            title: t("flow.removeStepTitle", {n: i + 1}),
            text: <>{rich(row.selector ? "flow.removeStepTextOn" : "flow.removeStepText",
                {n: i + 1, action: t(`step.${row.action}`), selector: row.selector})}{!autoSave && " " + t("flow.saveAfter")}</>,
            label: t("step.remove"), Icon: IconTrash, run: remove,
        })
    }
    // Drag-and-drop reorder within this flow; only the handle starts a drag. A move is an edit,
    // saved at once with auto save.
    const drag = useDragReorder({items: rows, keyOf: r => String(r.id), box: stepsBox, nested: true, moved: "step.moved", onMove: next => {
        setRows(next)
        touch(true)
    }})

    const grip = gripProps &&
        <Box className="flow-grip" title={t("flow.dragTip")} data-no-toggle {...gripProps}
             aria-label={t("flow.move")}>
            <IconGripVertical size={ICON.lg}/>
        </Box>
    // Play runs the saved steps: with auto save they are the complete ones on screen.
    const canPlay = !!tabUrl && !locked && rows.some(isComplete) && (autoSave === true || !dirty)
    // Locked: one <fieldset disabled> turns every field and button off (the header still opens it).
    // While this profile has no key it can save values with, Record (it may record values) and Fill
    // are off in every flow.
    const profileLocked = !!options.needsKey
    return (
        <fieldset className="lock" disabled={locked}>
        <Stack ref={root} gap={0} className={"flow" + (open ? "" : " flow-closed")}>
            <FlowHeader editor={editor} url={url} open={open} bodyId={bodyId} onToggle={() => setOpen(o => !o)} grip={grip} showUrl={showUrl}
                        canPlay={canPlay} playing={playing} canRecord={!!tabUrl && !profileLocked} recordLocked={!!tabUrl && profileLocked} locked={locked}
                        onPlay={play} onDelete={askDeleteFlow} onRecord={askRecord}/>
            {/* The one spacing that can't be a gap: a gap stays even while the Collapse is closed (0px tall),
                so the space below the header is padding inside it. */}
            <Collapse in={open} id={bodyId}>
                <Stack gap={SPACE.cardP} pt={SPACE.cardP}>
                    <Stack gap={SPACE.cardP} ref={stepsBox}>
                        {!steps &&
                            <EmptyState title={t("flow.noSteps")} titleColor="gray.7">
                                {rich("flow.noStepsHint")}
                            </EmptyState>}
                        {rows.map((row, i) => {
                            const key = String(row.id)
                            return (
                                <Stack key={row.id} gap={SPACE.cardP}>
                                    {drag.placeholder(i)}
                                    <StepRow row={row} canPick={!!tabUrl} canFill={!profileLocked}
                                             dragProps={{...drag.itemProps(i, key), className: "option" + (drag.dragging === key ? " dragging" : "")}}
                                             gripProps={steps > 1 && !locked ? drag.gripProps : null}
                                             arrowProps={i < steps - 1 ? drag.arrowProps : null}
                                             onChange={(patch, now) => update(row.id, patch, now)}
                                             onSelectorFocus={field => onSelectorFocus(row, field)}
                                             onSelectorBlur={field => {
                                                 if (document.activeElement !== field) focused.current = null // else only the window lost it
                                                 flush()
                                                 if (autoSave && row.action !== "redirect" && row.selector.trim()) checkUnique(warn)
                                             }}
                                             onBlur={flush} onPick={() => pick(row)} onRemove={() => removeStep(row, i)}/>
                                </Stack>
                            )
                        })}
                        {drag.placeholder(rows.length)}
                    </Stack>
                    <Button variant="outline" fullWidth leftSection={<IconPlus size={ICON.md}/>} onClick={addStep}>{t("flow.addStep")}</Button>
                    <FlowFooter steps={steps} showSave={autoSave === false && dirty}
                                canPlay={canPlay} playing={playing} onDelete={askDeleteFlow} onSave={saveNow} onPlay={play}
                                onClearAll={() => ask({
                                    title: t("flow.clearTitle"),
                                    text: rich("flow.clearText", {count: steps, name: name || t("flow.thisFlowInText"), url}),
                                    label: t("common.clearAll"), Icon: IconEraser, run: clearAll,
                                })}/>
                </Stack>
            </Collapse>
            {editor.feedback && <Toast key={editor.feedback.at} kind={editor.feedback.kind}>{editor.feedback.text}</Toast>}
            {confirmDialog}
        </Stack>
        </fieldset>
    )
}

// After a save the list reads its flows anew, so flow is a new object with the same flow in it. The
// card only reads it when it mounts (its editor keeps the state since), except for url, id and
// created, so those decide; every other prop must be the same value.
function sameProps(prev: FlowCardProps, next: FlowCardProps) {
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)] as (keyof FlowCardProps)[])
    keys.delete("flow")
    return prev.flow.url === next.flow.url && prev.flow.id === next.flow.id && prev.flow.created === next.flow.created
        && [...keys].every(k => Object.is(prev[k], next[k]))
}

export default memo(FlowCard, sameProps)
