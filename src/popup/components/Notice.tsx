// The notices under the header (a flow playing, auto-runs paused). Runs in the extension pages.
import type {ReactNode} from "react"
import type {TablerIcon} from "@tabler/icons-react"
import {Alert, Button, Group, Text} from "@mantine/core"
import type {MantineColor} from "@mantine/core"
import {ICON, SPACE} from "../theme.ts"

interface NoticeProps {
    /** The bar's color; its button's too unless actionColor says otherwise. */
    color: MantineColor
    /** Sets the bottom border (options.css). */
    className: string
    /** The message. */
    children: ReactNode
    /** The button on the right: its label, icon and click. */
    actionLabel: string
    actionIcon: TablerIcon
    onAction: () => void
    actionColor?: MantineColor
    disabled?: boolean
}

/** A full-width bar under the header that says what is going on, with one button to change it. */
export default function Notice({color, className, children, actionLabel, actionIcon: Icon, onAction, actionColor = color, disabled = false}: NoticeProps) {
    return (
        <Alert className={className} color={color} radius={0} p="xs" px={SPACE.pagePx}>
            <Group justify="space-between" gap="xs">
                <Text size="sm" flex="1 1 200px">{children}</Text>
                <Button size="xs" color={actionColor} disabled={disabled} leftSection={<Icon size={ICON.sm}/>} onClick={onAction}>
                    {actionLabel}
                </Button>
            </Group>
        </Alert>
    )
}
