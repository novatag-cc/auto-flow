// A page URL as a one-line title. Runs in the extension pages.
import {useEffect, useRef} from "react"
import {ActionIcon, Box, Group, Text} from "@mantine/core"
import {IconExternalLink} from "@tabler/icons-react"
import {ICON} from "../theme.ts"
import {t} from "../lib/i18n.ts"

// CSS can only put the "…" at the end of a text. This keeps as much of the URL as
// fits, split evenly between its start and its end, with the "…" in the middle.
function fitMiddle(element: HTMLElement, text: string) {
    const cut = (n: number) => text.slice(0, Math.ceil(n / 2)) + "…" + text.slice(text.length - Math.floor(n / 2))
    const fits = () => element.scrollWidth <= element.clientWidth
    element.textContent = text
    if (fits()) return
    let lo = 0, hi = text.length - 1 // binary search for the most characters that fit
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        element.textContent = cut(mid)
        if (fits()) lo = mid
        else hi = mid - 1
    }
    element.textContent = cut(lo)
}

interface SiteTitleProps {
    url: string
    /** The text shown instead of the whole URL (the side panel's other pages show only their path). */
    label?: string
}

/** The URL in bold, cut in the middle when it doesn't fit, with an open-in-a-new-tab button. */
export default function SiteTitle({url, label = url}: SiteTitleProps) {
    const ref = useRef<HTMLParagraphElement>(null)
    useEffect(() => {
        const element = ref.current! // the ref is already null when the observer fires between unmount and this cleanup
        const observer = new ResizeObserver(() => fitMiddle(element, label))
        observer.observe(element)
        return () => observer.disconnect()
    }, [label])
    // The title box shrinks to the text so the link icon sits right after it; fitMiddle puts
    // the whole URL back before measuring, so the box first grows to the room it really has.
    return (
        <Group gap={6} wrap="nowrap">
            <Box flex="0 1 auto" miw={0}>
                <Text ref={ref} className="site-title" fw={700} title={url} dir="ltr">{label}</Text>
            </Box>
            <OpenInTab url={url}/>
        </Group>
    )
}

/** The button that opens url in a new tab; nothing for a wildcard. */
export function OpenInTab({url}: {url: string}) {
    return /^https?:\/\/[^*]+$/.test(url) &&
        <ActionIcon title={t("site.openInTab")} aria-label={t("site.openInTab")}
                    onClick={() => chrome.tabs.create({url})}>
            <IconExternalLink size={ICON.md}/>
        </ActionIcon>
}
