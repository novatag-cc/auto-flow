// Runs in the extension pages (the cards' scroll box of the URL screen).
import {useEffect} from "react"
import type {RefObject} from "react"

/** Keeps a scroll box's content the same width whether or not its scrollbar shows: while it shows,
 * its width comes off the end padding (the scrollbar's side, right or left with the text
 * direction). Watches the box and every child, since a card opening or closing is what makes the scrollbar come and go. */
export function useScrollbarPadding(ref: RefObject<HTMLElement | null>, padding: number) {
    useEffect(() => {
        const box = ref.current
        if (!box) return
        const update = () => {
            const bar = box.offsetWidth - box.clientWidth // 0 without a scrollbar
            box.style.paddingInlineEnd = `${Math.max(0, padding - bar)}px`
        }
        const resize = new ResizeObserver(update)
        const watch = () => {
            resize.disconnect()
            resize.observe(box)
            for (const child of box.children) resize.observe(child)
            update()
        }
        const mutations = new MutationObserver(watch)
        mutations.observe(box, {childList: true})
        watch()
        return () => { resize.disconnect(); mutations.disconnect() }
    }, [ref, padding])
}
