// The end of every page of the extension: five empty stars, each a link to the extension's reviews in the
// Chrome Web Store. The rating is given there: nothing is kept here, whichever star is clicked. Links, so
// they also work while a flow plays (<fieldset disabled> turns only buttons and fields off).
import {useState} from "react"
import type {MouseEvent} from "react"
import {Group, Stack, Text} from "@mantine/core"
import {IconStar} from "@tabler/icons-react"
import {reducedMotion} from "../lib/motion.ts"
import {ICON} from "../theme.ts"
import {t} from "../lib/i18n.ts"

const REVIEWS_URL = "https://chromewebstore.google.com/detail/ddhmbolfgfkpebgobjelgkdagnggjmap/reviews"
const PICK_MS = 300 // as long as rate-pick in options.css

export default function RateStars() {
    const [picked, setPicked] = useState(0)
    // The chosen stars pop, then the store opens. A click with a modifier key stays Chrome's own.
    function onClick(e: MouseEvent, star: number) {
        if (reducedMotion() || e.ctrlKey || e.metaKey || e.shiftKey) return
        e.preventDefault()
        if (picked) return
        setPicked(star)
        setTimeout(() => {
            setPicked(0)
            chrome.tabs.create({url: REVIEWS_URL})
        }, PICK_MS)
    }
    return (
        <Stack className="rate" align="center" gap={4} role="group" aria-label={t("rate.text")}>
            <Group className="rate-stars" gap={0} wrap="nowrap">
                {[1, 2, 3, 4, 5].map(star =>
                    <a key={star} className={"rate-star" + (star <= picked ? " picked" : "")} href={REVIEWS_URL} target="_blank"
                       rel="noreferrer" draggable={false} aria-label={t("rate.stars", {count: star})} onClick={e => onClick(e, star)}>
                        <IconStar size={ICON.xl} aria-hidden/>
                    </a>)}
            </Group>
            <Text size="sm" c="dimmed" ta="center">{t("rate.text")}</Text>
        </Stack>
    )
}
