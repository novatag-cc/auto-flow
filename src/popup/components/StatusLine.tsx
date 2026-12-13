// The one-line status messages of the cards, the lists and the dialogs. Runs in the extension pages.
import type {ReactNode} from "react"
import {Group} from "@mantine/core"
import {IconAlertTriangle, IconCheck, IconCircleCheck, IconCircleX} from "@tabler/icons-react"
import {ICON} from "../theme.ts"

export type StatusKind = "success" | "error" | "warn" | "saved" | "off"

// Each kind's icon and color. saved: auto save's quiet "Saved", which fades out with its toast (.saved-status);
// off: a state that isn't an error (the local app not installed).
const KINDS = {
    success: {Icon: IconCircleCheck, color: "green.8"},
    error: {Icon: IconCircleX, color: "red.7"},
    warn: {Icon: IconAlertTriangle, color: "orange.8"},
    saved: {Icon: IconCheck, color: "dimmed"},
    off: {Icon: IconCircleX, color: "dimmed"},
}

interface StatusLineProps {
    /** Picks the icon and the color. */
    kind: StatusKind
    /** The message. */
    children: ReactNode
}

/** An icon and a short colored message: feedback after an action, or a state. Screen readers read it
 * when it shows: errors at once (alert), the rest when idle (status). */
export default function StatusLine({kind, children}: StatusLineProps) {
    const {Icon, color} = KINDS[kind]
    return (
        <Group className={"status-line" + (kind === "saved" ? " saved-status" : "")} gap={8} wrap="nowrap"
               role={kind === "error" ? "alert" : "status"}
               fz="sm" lh="sm" fw={kind === "saved" ? 400 : 700} c={color}>
            <Icon size={ICON.lg}/>
            {children}
        </Group>
    )
}
