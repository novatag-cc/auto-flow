// The empty state of a list (no flows, no steps, no records). Runs in the extension pages.
import type {ReactNode} from "react"
import {Text} from "@mantine/core"
import type {MantineColor} from "@mantine/core"

interface EmptyStateProps {
    /** The bold first line. */
    title: ReactNode
    /** The title's color, when it isn't the text color (inside a card it is lighter). */
    titleColor?: MantineColor
    /** What to do about it, in dimmed text. */
    children: ReactNode
}

/** A dashed box standing in for a list that has nothing in it yet. */
export default function EmptyState({title, titleColor, children}: EmptyStateProps) {
    return (
        <div className="empty">
            <Text fw={700} c={titleColor}>{title}</Text>
            <Text size="sm" c="dimmed">{children}</Text>
        </div>
    )
}
