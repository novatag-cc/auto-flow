// Around a flow's card: the flows of other pages it comes from and continues in, each as one read-only line. For a
// flow with a redirect step and no link yet, the choice of one at that address. Runs in the side panel and the URL modal.
import type {HTMLAttributes, ReactNode} from "react"
import {ActionIcon, Badge, Box, Group, NativeSelect, Paper, Text} from "@mantine/core"
import {IconGripVertical, IconTrash} from "@tabler/icons-react"
import {pageKey, redirectUrl} from "../../lib/records.ts"
import {t} from "../../lib/i18n.ts"
import {ICON, SPACE} from "../../theme.ts"

/** The page a flow's last redirect step opens, or null. page: the address a path is resolved against. */
export function redirectPage(flow: Flow, page: string): PageKey | null {
    const step = flow.steps.findLast(s => s.action === "redirect")
    const url = step && redirectUrl(step.selector, page)
    return url ? pageKey(url) : null
}

const LinkLine = ({children, dragging = false, ...props}: {children: ReactNode, dragging?: boolean} & HTMLAttributes<HTMLDivElement>) =>
    <Paper withBorder radius="md" px={SPACE.cardP} py={6} bg="gray.0" className={"flow-link" + (dragging ? " dragging" : "")} {...props}>
        <Group gap={8} wrap="nowrap">{children}</Group>
    </Paper>

interface FlowLinkProps {
    /** link.comesFrom or link.continuesAt. */
    label: string
    /** The flow at the link's other end. */
    flow: Flow
    /** Takes the link away; missing: the flow that holds it is locked. */
    onRemove?: () => void
    /** useDragReorder's props for the card and its grip, when it can be dragged to another flow. */
    dragProps?: HTMLAttributes<HTMLDivElement>
    gripProps?: HTMLAttributes<HTMLDivElement> | null
    dragging?: boolean
}

export default function FlowLink({label, flow, onRemove, dragProps, gripProps, dragging}: FlowLinkProps) {
    const name = flow.name || t("flow.thisFlow")
    const steps = t("common.steps", {count: flow.steps.length})
    return (
        <LinkLine dragging={dragging} {...dragProps}>
            {gripProps &&
                <Box className="flow-grip" title={t("link.move")} {...gripProps} aria-label={t("link.move")}>
                    <IconGripVertical size={ICON.lg}/>
                </Box>}
            <Text size="sm" c="dimmed" truncate flex={1} miw={0} title={`${label} ${flow.url} · ${name} · ${steps}`}>
                {label} <Text span inherit c="dark" dir="ltr">{flow.url}</Text> · {name} · {steps}
            </Text>
            <Badge variant="light" size="sm" tt="none" flex="none">{t("link.otherPage")}</Badge>
            {onRemove && <ActionIcon color="danger" title={t("link.remove")} aria-label={t("link.remove")} onClick={onRemove}>
                <IconTrash size={ICON.md}/>
            </ActionIcon>}
        </LinkLine>
    )
}

interface FlowLinkChoiceProps {
    /** The page the link would lead to, and the flows there. */
    url: PageKey
    choices: Flow[]
    /** A flow to link to, "new" for one made there. */
    onLink: (to: Flow | "new") => void
}

export function FlowLinkChoice({url, choices, onLink}: FlowLinkChoiceProps) {
    return (
        <LinkLine>
            <Text size="sm" c="dimmed" truncate flex={1} miw={0} title={url}>
                {t("link.continueAt")} <Text span inherit c="dark" dir="ltr">{url}</Text>
            </Text>
            <NativeSelect aria-label={t("link.choose")} value="" data={[
                {value: "", label: t("link.choose")},
                {value: "new", label: t("link.new")},
                ...choices.map((flow, i) => ({value: String(i), label: flow.name || t("flow.defaultName", {n: i + 1})})),
            ]} onChange={e => {
                const {value} = e.currentTarget
                if (value) onLink(value === "new" ? "new" : choices[Number(value)])
            }}/>
        </LinkLine>
    )
}
