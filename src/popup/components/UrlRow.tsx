// One URL of the records page's All records list, and of the side panel's other pages of its site.
import {useRef} from "react"
import type {ReactNode} from "react"
import {ActionIcon, Box, Collapse, Group, Paper, Text} from "@mantine/core"
import {IconChevronRight, IconTrash} from "@tabler/icons-react"
import SiteTitle from "./SiteTitle.tsx"
import {ICON, SPACE} from "../theme.ts"
import {t} from "../lib/i18n.ts"

interface UrlRowProps {
    url: PageKey
    /** The text shown instead of the whole URL (see SiteTitle). */
    label?: string
    /** How many flows it has. */
    count: number
    /** How many of them are locked in this profile. */
    locked?: number
    /** A click (or Enter) anywhere but its buttons. */
    onOpen: () => void
    /** Without it there is no Delete button (the side panel). */
    onDelete?: () => void
    /** Expanded: children show under the row. */
    open?: boolean
    /** What the row expands to; without it the row only calls onOpen (the side panel). */
    children?: ReactNode
}

/** The URL, its flow count and Delete; it opens that URL's flows. */
export default function UrlRow({url, label, count, locked = 0, onOpen, onDelete, open = false, children}: UrlRowProps) {
    // Built on the first expand, then kept, so collapsing doesn't drop unsaved edits.
    const opened = useRef(false)
    if (open) opened.current = true
    return (
        <Paper withBorder radius="md" bg="white" className="url-row">
            <Group justify="space-between" wrap="nowrap" gap="md" p={SPACE.cardP} className="url-row-header"
                   role="button" tabIndex={0} aria-expanded={children === undefined ? undefined : open}
                   onClick={e => { if (!(e.target as Element).closest("button, a")) onOpen() }}
                   onKeyDown={e => {
                       if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return
                       e.preventDefault() // Space would scroll the page
                       onOpen()
                   }}>
                <Box flex={1} miw={0}><SiteTitle url={url} label={label}/></Box>
                <Group gap={8} wrap="nowrap">
                    <Text size="sm" c="dimmed" className="nowrap">
                        {locked > 0 ? t("urlRow.locked", {locked, count}) : t("common.flows", {count})}
                    </Text>
                    {onDelete &&
                        <ActionIcon color="danger" aria-label={t("urlRow.delete")} title={t("urlRow.delete")} onClick={onDelete}>
                            <IconTrash size={ICON.md}/>
                        </ActionIcon>}
                    <IconChevronRight size={ICON.lg} className={"chevron" + (open ? " open" : "")}/>
                </Group>
            </Group>
            {children !== undefined && <Collapse in={open}>{opened.current && children}</Collapse>}
        </Paper>
    )
}
