// The URL screen's bar: the page and its page-level actions. Runs in the side panel, the URL modal and the records page.
import type {ReactNode} from "react"
import {ActionIcon, Button, Center, Group, Stack, Text, Tooltip} from "@mantine/core"
import {IconEraser, IconPlus} from "@tabler/icons-react"
import AddressField from "./AddressField.tsx"
import PlayIcon from "./PlayIcon.tsx"
import {OpenInTab} from "../SiteTitle.tsx"
import {useNarrow} from "../../hooks/useNarrow.ts"
import {t} from "../../lib/i18n.ts"
import {ICON} from "../../theme.ts"

interface UrlBarProps {
    /** The address of the page's own flows: Add flow adds to it, Clear all clears it. */
    address: PageKey
    /** One of them is locked, so the address can't be changed. */
    addressLocked: boolean
    onAddressChange: (address: PageKey) => Promise<boolean>
    /** The page under the side panel, or null (records page). */
    tabUrl: string | null
    /** The flows listed (the ones of other addresses that run on the page included). */
    count: number
    /** The saved flows of address. */
    ownCount: number
    /** Play all is running. */
    playingAll: boolean
    /** Add flow works once the records were read. */
    canAdd: boolean
    onClearAll: () => void
    onPlayAll: () => void
    onAdd: () => void
    /** What ends the bar (the modal's close button). */
    extra: ReactNode
}

/** "This page · n flows" over the address; Clear all, Play all, Add flow. */
export default function UrlBar({address, addressLocked, onAddressChange, tabUrl, count, ownCount, playingAll, canAdd, onClearAll, onPlayAll, onAdd, extra}: UrlBarProps) {
    const narrow = useNarrow()
    return (
        <Stack className="url-bar" gap={2}>
            <Text size="xs" c="dimmed" fw={700} tt="uppercase">
                {t(tabUrl ? "bar.thisPage" : "bar.page", {count})}
            </Text>
            {/* Aligned at the top, as the field's error grows it downwards: the buttons next to it are centered
                in boxes as tall as its input (30). */}
            <Group justify="space-between" align="flex-start" wrap={narrow ? "wrap" : "nowrap"} gap={narrow ? 8 : "md"}>
            {/* In the side panel that page is the open tab: no link to open it again. */}
            <Group gap={6} wrap="nowrap" align="flex-start" flex={narrow ? "1 1 100%" : 1} miw={0}>
                <AddressField address={address} tabUrl={tabUrl} locked={addressLocked} onChange={onAddressChange}/>
                {!tabUrl && <Center h={30}><OpenInTab url={address}/></Center>}
            </Group>
            <Group gap={8} wrap={narrow ? "wrap" : "nowrap"} mih={narrow ? undefined : 30} flex={narrow ? 1 : undefined} justify="flex-end">
                {/* Clear all and Play all only show when there is a flow to act on. */}
                {ownCount > 0 &&
                    <Button variant="subtle" color="danger" leftSection={<IconEraser size={ICON.md}/>} onClick={onClearAll}>
                        {t("common.clearAll")}
                    </Button>}
                {tabUrl && count > 1 &&
                    <Button variant="outline" onClick={onPlayAll}
                            leftSection={<PlayIcon playing={playingAll}/>}
                            title={t("bar.playAllTip")}>
                        {t(playingAll ? "common.playing" : "bar.playAll")}
                    </Button>}
                {narrow
                    ? <Tooltip label={t("bar.addFlow")}>
                        <ActionIcon variant="filled" aria-label={t("bar.addFlow")} disabled={!canAdd} onClick={onAdd}><IconPlus size={ICON.md}/></ActionIcon>
                    </Tooltip>
                    : <Button leftSection={<IconPlus size={ICON.md}/>} disabled={!canAdd} onClick={onAdd}>
                        {t("bar.addFlow")}
                    </Button>}
                {extra}
            </Group>
            </Group>
        </Stack>
    )
}
