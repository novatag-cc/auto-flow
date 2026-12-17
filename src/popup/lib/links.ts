// The rules for moving a link card ("comes from …" / "continues at …") to another flow of the list.
// Slots are reorder.ts's: 0 before the first flow, shown.length after the last.
import {linkFlow, listFlows} from "./records.ts"

/** A link, and the side its card shows: "next" under the flow that holds it, "from" above the flow it leads to. */
export interface LinkCard { side: "next" | "from"; holder: FlowRef; to: FlowRef }

const same = (a: FlowRef, b: FlowRef) => a.url === b.url && a.id === b.id

/** Names a card within the list: a flow holds one link at most. */
export const linkKey = (side: LinkCard["side"], {url, id}: FlowRef) => `${side}\n${url}\n${id}`

/** The card linkKey named, or null when its flow holds no link. */
export function linkOf(flows: Flow[], key: string): LinkCard | null {
    const [side, url, id] = key.split("\n")
    const holder = flows.find(f => same(f, {url, id}))
    return holder?.next ? {side: side as LinkCard["side"], holder, to: holder.next} : null
}

/** The slot a card is in now. */
export const linkSlot = (shown: Flow[], {side, holder, to}: LinkCard) =>
    side === "next" ? shown.findIndex(f => same(f, holder)) + 1 : shown.findIndex(f => same(f, to))

/** The flow a card dropped in slot at would belong to: the one above for "next", below for "from". Null where
 * nothing would change, there is no such flow, it is refused (locked, not saved yet), it would link to itself or it already has a link. */
export function dropFlow(shown: Flow[], {side, holder, to}: LinkCard, at: number, refused: (flow: Flow) => boolean): Flow | null {
    const flow = shown[side === "next" ? at - 1 : at]
    if (!flow || refused(flow) || same(flow, to)) return null
    return (side === "next" ? flow.next : same(flow, holder)) ? null : flow
}

/** The link once its card belongs to flow. */
export const movedTo = (link: LinkCard, {url, id}: FlowRef): LinkCard =>
    link.side === "next" ? {...link, holder: {url, id}} : {...link, to: {url, id}}

/** Turns the link before into after, in one patch. Empty when the records changed meanwhile and it no longer fits. */
export function relink(data: Records, before: LinkCard, after: LinkCard): RecordsPatch {
    const flows = listFlows(data)
    const find = (ref: FlowRef) => flows.find(f => same(f, ref))
    const link = find(before.holder)?.next, holder = find(after.holder)
    if (!link || !same(link, before.to) || !holder || !find(after.to)) return {}
    if (holder.next && !same(holder, before.holder)) return {}
    const removed = linkFlow(data, before.holder, null)
    return {...removed, ...linkFlow({...data, ...removed}, after.holder, after.to)}
}
