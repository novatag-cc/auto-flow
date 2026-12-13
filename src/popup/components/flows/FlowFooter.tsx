// A flow card's footer. Runs in the side panel and the URL modal.
import {Button, Group, Loader} from "@mantine/core"
import {IconDeviceFloppy, IconEraser, IconPlayerPlayFilled, IconTrash} from "@tabler/icons-react"
import {useNarrow} from "../../hooks/useNarrow.ts"
import {ICON} from "../../theme.ts"
import {t} from "../../lib/i18n.ts"

interface FlowFooterProps {
    steps: number
    /** Save instead of Play: auto save is off and there are changes. */
    showSave: boolean
    canPlay: boolean
    playing: boolean
    onDelete: () => void
    onClearAll: () => void
    onSave: () => void
    onPlay: () => void
}

/** Delete flow | Clear all, then Save or Play. */
export default function FlowFooter({steps, showSave, canPlay, playing, onDelete, onClearAll, onSave, onPlay}: FlowFooterProps) {
    const narrow = useNarrow()
    const size = narrow ? "xs" : "sm"
    return (
        <Group className="flow-footer" gap={narrow ? 8 : "md"} wrap={narrow ? "wrap" : "nowrap"}>
            <Button me="auto" size={size} variant="subtle" color="danger" leftSection={<IconTrash size={ICON.md}/>}
                    onClick={onDelete}>{t("common.deleteFlow")}</Button>
            {/* Clear all and Play only show when the flow has steps. */}
            {steps > 0 &&
            <Button size={size} variant="subtle" color="danger" onClick={onClearAll} leftSection={<IconEraser size={ICON.md}/>}>
                {t("common.clearAll")}
            </Button>}
            {/* Save needs a step to save; a new, empty flow is saved by Add step + Save. */}
            {showSave
                ? <Button size={size} leftSection={<IconDeviceFloppy size={ICON.md}/>} disabled={!steps} onClick={onSave}
                          title={steps ? undefined : t("flow.addToSave")}>
                    {t("common.save")}
                </Button>
                : canPlay && <Button size={size} onClick={onPlay}
                                     leftSection={playing ? <Loader size={ICON.md} color="currentColor"/> : <IconPlayerPlayFilled size={ICON.md}/>}>
                    {t(playing ? "common.playing" : "common.play")}
                </Button>}
        </Group>
    )
}
