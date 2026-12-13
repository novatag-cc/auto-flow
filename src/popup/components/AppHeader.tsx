// The bar on top of the side panel and of the records page.
import {ActionIcon, Box, Button, Group, Image, Menu, Switch, Text, Tooltip} from "@mantine/core"
import {useMediaQuery} from "@mantine/hooks"
import {
    IconDotsVertical, IconDownload, IconHelp, IconInfoCircle, IconListDetails, IconLock,
    IconPlayerPauseFilled, IconPlayerPlayFilled, IconSettings, IconUpload,
} from "@tabler/icons-react"
import {ICON, MULTILINE_TOOLTIP} from "../theme.ts"
import {RECORDS_ACTION_KEY} from "../lib/keys.ts"
import {useAutoSave, usePausedAll} from "../hooks/useChromeStorage.ts"
import {useVault} from "../lib/vault.ts"
import {closePopup} from "../lib/tab.ts"
import {askKey} from "./VaultDialog.tsx"
import {rich, t} from "../lib/i18n.ts"

/** The records page's pages, each opened from its bar. */
export type RecordsPageName = "records" | "settings" | "help" | "about"
const PAGES = [
    {page: "records", label: "nav.records", Icon: IconListDetails},
    {page: "settings", label: "nav.settings", Icon: IconSettings},
    {page: "help", label: "nav.help", Icon: IconHelp},
    {page: "about", label: "nav.about", Icon: IconInfoCircle},
] as const

// Opens the records page in a tab, or focuses it when it is already open.
// action: the dialog or page the records page then opens (see RECORDS_ACTION_KEY).
export async function openRecords(action: RecordsAction) {
    if (action) await chrome.storage.session.set({[RECORDS_ACTION_KEY]: action})
    chrome.runtime.openOptionsPage()
    closePopup()
}

interface AppHeaderProps {
    /** The side panel, or the popup. */
    isPanel?: boolean
    /** A flow is playing on the panel's page, so the switches and Export / Import are off limits. */
    locked?: boolean
    /** The records page's current page (none in the side panel). */
    page?: RecordsPageName
    /** The records page's dialogs and pages ("export", "settings"…); by default (side panel) it opens the
     * records page with that dialog or page. */
    onAction?: (action: RecordsAction) => void
}

/** Icon and name, the lock icon while some flows are locked here, the Auto save switch
 * and the pages: on the bar of the records page when they fit, else under "more". The records page
 * also has Export, Import and Pause as icons; the side panel has Pause under "more". */
export default function AppHeader({isPanel = false, locked = false, page, onAction = openRecords}: AppHeaderProps) {
    const [autoSave, setAutoSave] = useAutoSave()
    const [paused, setPaused] = usePausedAll()
    const vault = useVault()
    const vaultLocked = !!vault && (vault.lockedFlows > 0 || vault.needsKey)
    // Too narrow for the pages' buttons: they go under "more".
    const narrow = useMediaQuery("(max-width: 879.98px)", undefined, {getInitialValueInEffect: false})
    const menu = isPanel || narrow
    const PauseIcon = paused ? IconPlayerPlayFilled : IconPlayerPauseFilled
    const pauseLabel = t(paused ? "header.resumeAll" : "header.pauseAll")
    const barButton = {size: "xs", variant: "subtle", color: "gray", px: 8} as const
    return (
        <Group className={"app-header" + (menu ? "" : " app-header-bar")} justify="space-between" wrap="nowrap">
            <Group gap={8} wrap="nowrap">
                <Image src={chrome.runtime.getURL("images/icon-48.png")} w={24} h={24} alt=""/>
                <Text fw={700}>Auto Flow</Text>
            </Group>
            {!menu &&
                <Group component="nav" aria-label={t("nav.pages")} gap={4} justify="center">
                    {PAGES.map(({page: name, label, Icon}) =>
                        <Button key={name} {...barButton} {...(name === page && {variant: "light", color: "blue", "aria-current": "page"})}
                                leftSection={<Icon size={ICON.sm}/>} onClick={() => onAction(name)}>{t(label)}</Button>)}
                </Group>}
            <Group className="app-header-end" gap={12} wrap="nowrap">
            {vaultLocked &&
                <Tooltip {...MULTILINE_TOOLTIP} position="bottom-end" label={rich("header.lockedTip")}>
                    <ActionIcon color="orange" variant="light" aria-label={t("header.lockedLabel")} disabled={locked} onClick={askKey}>
                        <IconLock size={ICON.lg}/>
                    </ActionIcon>
                </Tooltip>}
            {!isPanel &&
                <Group gap={4} wrap="nowrap">
                    {[
                        {label: t("header.export"), Icon: IconDownload, run: () => onAction("export")},
                        {label: t("header.import"), Icon: IconUpload, run: () => onAction("import")},
                        {label: pauseLabel, Icon: PauseIcon, run: () => setPaused(!paused), disabled: paused === null},
                    ].map(({label, Icon, run, disabled}) =>
                        <Tooltip key={label} label={label} position="bottom">
                            <ActionIcon color="gray" aria-label={label} disabled={disabled} onClick={run}><Icon size={ICON.lg}/></ActionIcon>
                        </Tooltip>)}
                </Group>}
            <Tooltip {...MULTILINE_TOOLTIP} position="bottom-end" label={t(autoSave ? "header.autoSaveOn" : "header.autoSaveOff")}>
                <Box display="flex">
                    <Switch size="xs" label={t("header.autoSave")} checked={!!autoSave} disabled={autoSave === null || locked}
                            onChange={e => setAutoSave(e.currentTarget.checked)}/>
                </Box>
            </Tooltip>
            {/* The panel's (and the popup's) menu keeps three items:
                Settings opens the records page, where Export, Import, Help and About live. */}
            {menu &&
                <Menu position="bottom-end" withinPortal>
                    <Menu.Target>
                        <ActionIcon color="gray" aria-label={t("header.more")} title={t("header.more")}>
                            <IconDotsVertical size={ICON.lg}/>
                        </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                        {page !== "records" &&
                            <Menu.Item leftSection={<IconListDetails size={ICON.md}/>} onClick={() => onAction("records")}>
                                {t(isPanel ? "header.manageRecords" : "nav.records")}
                            </Menu.Item>}
                        {isPanel && <>
                            <Menu.Item leftSection={<PauseIcon size={ICON.md}/>} disabled={paused === null || locked}
                                       onClick={() => setPaused(!paused)}>{pauseLabel}</Menu.Item>
                            <Menu.Divider/>
                        </>}
                        {PAGES.filter(p => isPanel ? p.page === "settings" : p.page !== "records" && p.page !== page).map(({page: name, label, Icon}) =>
                            <Menu.Item key={name} leftSection={<Icon size={ICON.md}/>} onClick={() => onAction(name)}>{t(label)}</Menu.Item>)}
                    </Menu.Dropdown>
                </Menu>}
            </Group>
        </Group>
    )
}
