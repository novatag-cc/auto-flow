// A control that stays usable inside a locked flow card, or takes the place of one that is off
// because of a lock: by default the orange lock, like the header's, with why in its tooltip, and a
// click opens "Enter the encryption key" (Record in a profile without a key); a locked card's Delete
// passes its own icon, color and click. A span with the button role rather than a <button>: a locked
// flow card's <fieldset disabled> would turn a real button off too.
import type {KeyboardEvent, MouseEvent, ReactNode} from "react"
import {ActionIcon, Button, Tooltip} from "@mantine/core"
import type {MantineSize} from "@mantine/core"
import {IconLock} from "@tabler/icons-react"
import type {TablerIcon} from "@tabler/icons-react"
import {askKey} from "./VaultDialog.tsx"
import {ICON, MULTILINE_TOOLTIP} from "../theme.ts"

interface LockedButtonProps {
    /** The tooltip and the accessible name. */
    label: string
    /** The ActionIcon size of the control it replaces. */
    size?: MantineSize | number
    iconSize?: number
    /** A text button's text (Clear all); without it, an icon button. */
    children?: ReactNode
    /** Instead of asking for the key. */
    onClick?: () => void
    Icon?: TablerIcon
    color?: string
    /** An icon button's look: tinted by default, "subtle" for a Delete (plain, tinted on hover). */
    variant?: "light" | "subtle"
}

export default function LockedButton({label, size, iconSize = ICON.md, children, onClick = askKey, Icon = IconLock, color = "orange", variant = "light"}: LockedButtonProps) {
    // The row or card header around it opens on a click: this one only does its own job.
    const open = (e: MouseEvent | KeyboardEvent) => {
        e.stopPropagation()
        onClick()
    }
    const common = {
        component: "span", role: "button", tabIndex: 0, color, "aria-label": label, onClick: open,
        onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(e) } },
    } as const
    return (
        <Tooltip {...MULTILINE_TOOLTIP} label={label}>
            {children
                ? <Button {...common} variant="subtle" leftSection={<Icon size={iconSize}/>}>{children}</Button>
                : <ActionIcon {...common} variant={variant} size={size}><Icon size={iconSize}/></ActionIcon>}
        </Tooltip>
    )
}
