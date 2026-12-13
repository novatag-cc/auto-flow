// A message at the bottom of the window (#toasts in options.html), over everything and never in
// the way of a click. It shows while mounted: the caller clears it (useTimedMessage).
import type {ReactNode} from "react"
import {Paper, Portal} from "@mantine/core"
import StatusLine from "./StatusLine.tsx"
import type {StatusKind} from "./StatusLine.tsx"

export default function Toast({kind, children}: {kind: StatusKind, children: ReactNode}) {
    return (
        <Portal target="#toasts">
            <Paper className="toast" withBorder radius="md" shadow="md" px="md" py="xs" bg="white">
                <StatusLine kind={kind}>{children}</StatusLine>
            </Paper>
        </Portal>
    )
}
