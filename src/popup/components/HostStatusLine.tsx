// The Settings page's line about the local app.
import {Text} from "@mantine/core"
import StatusLine from "./StatusLine.tsx"
import type {StatusKind} from "./StatusLine.tsx"
import {t} from "../lib/i18n.ts"

const LINES: Record<HostStatus, [StatusKind, string]> = {
    ok: ["success", "host.ok"],
    missing: ["off", "host.missing"],
    denied: ["off", "host.denied"],
}

/** Whether the local app answers; status null while it is being checked. */
export default function HostStatusLine({status}: {status: HostStatus | null}) {
    if (status === null) return <Text size="sm" c="dimmed">{t("host.checking")}</Text>
    const [kind, text] = LINES[status]
    return <StatusLine kind={kind}>{t(text)}</StatusLine>
}
