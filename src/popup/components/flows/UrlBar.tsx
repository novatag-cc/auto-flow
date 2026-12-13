// The URL screen's bar: the page and its page-level actions. Runs in the side panel, the URL modal and the records page.
import type {ReactNode} from "react"
import {Button, Group, Loader, Stack, Text} from "@mantine/core"
import {IconEraser, IconPlayerPlayFilled, IconPlus} from "@tabler/icons-react"
import AddressField from "./AddressField.tsx"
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
    /** Play All Flows is running. */
    playingAll: boolean
    /** Add flow works once the records were read. */
    canAdd: boolean
    onClearAll: () => void
    onPlayAll: () => void
    onAdd: () => void
    /** What ends the bar (the modal's close button). */
    extra: ReactNode
}

/** "This page · n flows" over the address; Clear all, Play All Flows, Add flow. */
export default function UrlBar({address, addressLocked, onAddressChange, tabUrl, count, ownCount, playingAll, canAdd, onClearAll, onPlayAll, onAdd, extra}: UrlBarProps) {
    const narrow = useNarrow()
    const size = narrow ? "xs" : "sm"
    return (
        <Group className="url-bar" justify="space-between" wrap={narrow ? "wrap" : "nowrap"} gap={narrow ? 8 : "md"}>
            <Stack gap={2} flex={narrow ? "1 1 100%" : 1} miw={0}>
                <Text size="xs" c="dimmed" fw={700} tt="uppercase">
                    {t(tabUrl ? "bar.thisPage" : "bar.page", {count})}
                </Text>
                {/* In the side panel that page is the open tab: no link to open it again. */}
                <Group gap={6} wrap="nowrap" align="flex-start">
                    <AddressField address={address} tabUrl={tabUrl} locked={addressLocked} onChange={onAddressChange}/>
                    {!tabUrl && <OpenInTab url={address}/>}
                </Group>
            </Stack>
            <Group gap={8} wrap="wrap" flex={narrow ? 1 : undefined} justify="flex-end">
                {/* Clear all and Play All Flows only show when there is a flow to act on. */}
                {ownCount > 0 &&
                    <Button size={size} variant="subtle" color="danger" leftSection={<IconEraser size={ICON.md}/>} onClick={onClearAll}>
                        {t("common.clearAll")}
                    </Button>}
                {tabUrl && count > 1 &&
                    <Button size={size} variant="outline" onClick={onPlayAll}
                            leftSection={playingAll ? <Loader size={ICON.md} color="currentColor"/> : <IconPlayerPlayFilled size={ICON.md}/>}
                            title={t("bar.playAllTip")}>
                        {t(playingAll ? "common.playing" : "bar.playAll")}
                    </Button>}
                <Button size={size} leftSection={<IconPlus size={ICON.md}/>} disabled={!canAdd} onClick={onAdd}>
                    {t("bar.addFlow")}
                </Button>
                {extra}
            </Group>
        </Group>
    )
}
