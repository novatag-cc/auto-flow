// The records page's Settings, Help and About pages: their title and their boxes.
import type {ReactNode} from "react"
import {ActionIcon, Group, Paper, Stack, Title} from "@mantine/core"
import {IconArrowLeft} from "@tabler/icons-react"
import {ACTION_SIZE} from "../theme.ts"
import {t} from "../lib/i18n.ts"

/** A page's title with the way back to All records before it. */
export function PageTitle({title, onBack}: {title: string, onBack: () => void}) {
    return (
        <Group gap={8} wrap="nowrap">
            <ActionIcon size={ACTION_SIZE.lg} onClick={onBack} aria-label={t("nav.back")} title={t("nav.back")}>
                <IconArrowLeft size={22} className="back-arrow"/>{/* bigger than ICON.lg: it stands next to a heading */}
            </ActionIcon>
            <Title order={2} size="h3">{title}</Title>
        </Group>
    )
}

/** One titled white box of a page. */
export function Section({title, children}: {title: ReactNode, children: ReactNode}) {
    return (
        <Paper withBorder radius="md" p="lg" bg="white">
            <Stack gap="sm">
                <Title order={3} size="h4">{title}</Title>
                {children}
            </Stack>
        </Paper>
    )
}
