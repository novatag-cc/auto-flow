// Drag-and-drop reordering of a list, shared by the flow cards and the steps of a card. Runs in the
// extension pages. Only a grip starts a drag. While an item is dragged it stays in place (the caller
// fades it), and a placeholder marks where it would land; on drop the items slide from where they
// were into the new order (FLIP) and the arrows between them fade back in. What a move means (save
// at once, or edit the flow) is up to the caller's onMove.
// The keyboard does the same: Alt+ArrowUp / Alt+ArrowDown on a focused grip moves its item one place,
// keeps the focus on that grip and says the new position to screen readers.
import {useId, useLayoutEffect, useMemo, useRef, useState} from "react"
import type {DragEvent, KeyboardEvent, MouseEvent, ReactNode, RefObject} from "react"
import {dropIndex, moveItem, slotAt} from "../lib/reorder.ts"
import {reducedMotion} from "../lib/motion.ts"
import {t} from "../lib/i18n.ts"

interface DragReorderOptions<T> {
    items: T[]
    keyOf: (item: T) => string
    /** The element around the items, the placeholder and the arrows. */
    box: RefObject<HTMLElement | null>
    /** Gets the items in their new order, in the drop's event. */
    onMove: (next: T[]) => void
    /** Inside another draggable list: its drag start stops here, so the outer list doesn't see it,
     * and the drag image is a copy of the item. */
    nested?: boolean
    /** The keyboard move's announcement, an i18n key with {position} and {total} ("Step moved to position 2 of 3"). */
    moved: string
    /** Cards inside the items that are dragged to another slot on their own (the link cards), by key. */
    guests?: {
        /** The slot it is in now. */
        slotOf: (key: string) => number
        canDrop: (key: string, at: number) => boolean
        /** Returns the key it has once moved, and what to say of a keyboard move. */
        onDrop: (key: string, at: number) => {key: string, said: string}
    }
}

// One polite live region for the whole page, made on first use: the moves are announced there.
function announce(text: string) {
    let live = document.getElementById("af-live")
    if (!live) {
        live = document.createElement("div")
        live.id = "af-live"
        live.className = "visually-hidden"
        live.setAttribute("role", "status")
        document.body.append(live)
    }
    live.textContent = text
}

export function useDragReorder<T>({items, keyOf, box, onMove, nested = false, moved, guests}: DragReorderOptions<T>) {
    // A list's own items, placeholder and arrows; the id keeps a card's steps apart from the cards.
    const id = useId()
    const [drag, setDrag] = useState<{key: string, at: number | null} | null>(null)
    // Where each item was (key -> top) just before a drop; once the new order renders, every item
    // slides from there to its new place instead of jumping.
    const before = useRef<Record<string, number> | null>(null)
    const [flip, setFlip] = useState(0)
    // The item moved with the keyboard, whose grip gets the focus back once it is in its new place.
    const refocus = useRef<string | null>(null)
    // The grip's handlers read these, so they stay the same functions from render to render.
    const latest = useRef({items, keyOf, onMove, guests})
    latest.current = {items, keyOf, onMove, guests}

    const from = drag ? items.findIndex(item => keyOf(item) === drag.key) : -1
    const dropAt = !drag ? null
        : from >= 0 ? dropIndex(drag.at, from)
        : drag.at !== null && guests?.canDrop(drag.key, drag.at) ? drag.at : null
    const all = (attr: string) => [...box.current!.querySelectorAll<HTMLElement>(`[${attr}="${id}"]`)]

    function onDrop(e: DragEvent) {
        e.preventDefault()
        if (dropAt === null) return setDrag(null)
        const tops = Object.fromEntries(all("data-drag-item").map(el => [el.dataset.dragKey!, el.getBoundingClientRect().top]))
        // The dropped item starts from the placeholder, where it was let go, not from its old slot.
        const [slot] = all("data-drag-drop")
        if (slot) tops[drag!.key] = slot.getBoundingClientRect().top
        before.current = tops
        if (from < 0) guests!.onDrop(drag!.key, dropAt)
        else onMove(moveItem(items, from, dropAt))
        setDrag(null)
        setFlip(n => n + 1)
    }

    useLayoutEffect(() => {
        const tops = before.current
        if (!tops || !box.current) return
        before.current = null
        const key = refocus.current
        refocus.current = null
        if (key !== null) all("data-drag-grip").find(el => el.closest<HTMLElement>("[data-drag-key]")?.dataset.dragKey === key)?.focus()
        if (reducedMotion()) return
        for (const el of all("data-drag-item")) {
            const dy = tops[el.dataset.dragKey!] - el.getBoundingClientRect().top
            if (dy) el.animate([{transform: `translateY(${dy}px)`}, {transform: "none"}],
                {duration: 300, easing: "cubic-bezier(.2, .8, .2, 1)"})
        }
        // The arrows can't slide with "their" item (they belong to positions, not items): they
        // fade back in once the items have mostly settled.
        for (const arrow of all("data-drag-arrow")) {
            arrow.animate([{opacity: 0}, {opacity: 1}], {duration: 150, delay: 200, fill: "backwards"})
        }
    }, [flip])

    function dragStart(e: DragEvent<HTMLElement>, key: string) {
        // Only the item itself: a nested list's items drag on their own.
        if (e.target !== e.currentTarget) return
        if (nested) e.stopPropagation()
        e.dataTransfer.effectAllowed = "move"
        e.dataTransfer.setData("text/plain", nested ? "" : key)
        if (nested) {
            const rect = e.currentTarget.getBoundingClientRect()
            const ghost = e.currentTarget.cloneNode(true) as HTMLElement
            ghost.classList.add("drag-ghost")
            ghost.style.width = `${rect.width}px`
            document.body.append(ghost)
            e.dataTransfer.setDragImage(ghost, e.clientX - rect.left, e.clientY - rect.top)
            setTimeout(() => ghost.remove())
        }
        // Faded on the next render, after the browser took the drag image.
        setDrag({key, at: null})
    }

    // The grip's props: it makes its item draggable while it is held, and moves it with Alt+Arrow keys.
    // Not while the list is locked (a disabled fieldset around it: a flow plays).
    const gripProps = useMemo(() => {
        const itemOf = (el: HTMLElement) => el.closest<HTMLElement>("[data-drag-key]")!
        const setDraggable = (e: MouseEvent<HTMLElement>, on: boolean) => { itemOf(e.currentTarget).draggable = on }
        return {
            "data-drag-grip": id,
            tabIndex: 0,
            role: "button",
            "aria-keyshortcuts": "Alt+ArrowUp Alt+ArrowDown",
            onMouseDown: (e: MouseEvent<HTMLElement>) => setDraggable(e, true),
            onMouseUp: (e: MouseEvent<HTMLElement>) => setDraggable(e, false),
            onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
                if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return
                e.preventDefault()
                e.stopPropagation()
                if (e.currentTarget.closest("fieldset:disabled")) return
                const {items, keyOf, onMove, guests} = latest.current
                const key = itemOf(e.currentTarget).dataset.dragKey!
                const from = items.findIndex(item => keyOf(item) === key)
                if (from < 0 && !guests) return
                const by = e.key === "ArrowUp" ? -1 : 1
                let to = (from < 0 ? guests!.slotOf(key) : from) + by
                if (from < 0) while (to >= 0 && to <= items.length && !guests!.canDrop(key, to)) to += by
                if (to < 0 || to >= items.length + (from < 0 ? 1 : 0)) return
                before.current = Object.fromEntries([...box.current!.querySelectorAll<HTMLElement>(`[data-drag-item="${id}"]`)]
                    .map(el => [el.dataset.dragKey!, el.getBoundingClientRect().top]))
                let now = {key, said: t(moved, {position: to + 1, total: items.length})}
                if (from < 0) now = guests!.onDrop(key, to)
                else onMove(moveItem(items, from, to > from ? to + 1 : to))
                refocus.current = now.key
                setFlip(n => n + 1)
                announce(now.said)
            },
        }
    }, [id, box, moved])

    return {
        /** The key of the item being dragged, or null. */
        dragging: drag?.key ?? null,
        /** Spread on item i (shown in items' order). */
        itemProps: (i: number, key: string) => ({
            "data-drag-item": id,
            "data-drag-key": key,
            onDragStart: (e: DragEvent<HTMLElement>) => dragStart(e, key),
            onDragOver: (e: DragEvent<HTMLElement>) => {
                if (!drag) return // another list's drag (the cards' while a card's steps are under it)
                e.preventDefault()
                e.dataTransfer.dropEffect = "move"
                const rect = e.currentTarget.getBoundingClientRect()
                const at = slotAt(i, e.clientY, rect.top, rect.height)
                if (at !== drag.at) setDrag({...drag, at})
            },
            onDrop,
            onDragEnd: (e: DragEvent<HTMLElement>) => {
                e.currentTarget.draggable = false
                setDrag(null)
            },
        }),
        /** Spread on a guest card, anywhere inside the items. */
        guestProps: (key: string) => ({
            "data-drag-key": key,
            onDragStart: (e: DragEvent<HTMLElement>) => dragStart(e, key),
            onDragEnd: (e: DragEvent<HTMLElement>) => {
                e.currentTarget.draggable = false
                setDrag(null)
            },
        }),
        /** Spread on an item's or a guest's grip (the same object on every render); the caller adds its aria-label. */
        gripProps,
        /** Spread on the arrows between the items, which fade in after a drop. */
        arrowProps: {"data-drag-arrow": id},
        /** The placeholder when the drop would land in slot at (0: before the first item), else null.
         * Never right before or after the dragged item: dropping there changes nothing. */
        placeholder: (at: number): ReactNode => dropAt === at &&
            <div key="drop-here" className="flow-drop" data-drag-drop={id} onDragOver={e => e.preventDefault()} onDrop={onDrop}>
                {t("drag.dropHere")}
            </div>,
    }
}
