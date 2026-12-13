// The index math of drag-and-drop reordering, shared by the flow cards and the steps of a card.
// "at" is a slot: 0 before the first item, list.length after the last.

// Where a drop would change the order: null for no slot yet, or for the slots right before and
// right after the dragged item itself (no placeholder there).
export function dropIndex(at: number | null, from: number): number | null {
    return at !== null && at !== from && at !== from + 1 ? at : null
}

// The list with the item at from moved into slot at.
export function moveItem<T>(list: T[], from: number, at: number): T[] {
    const next = [...list]
    const [moved] = next.splice(from, 1)
    next.splice(at > from ? at - 1 : at, 0, moved)
    return next
}

// The slot an item dragged over item i (top and height on screen) points at, with the pointer at
// y: before i in its top half, after it in its bottom half.
export function slotAt(i: number, y: number, top: number, height: number): number {
    return i + (y > top + height / 2 ? 1 : 0)
}
