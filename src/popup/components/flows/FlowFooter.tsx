// A flow card's footer. Runs in the side panel and the URL modal.
import {Button, Group} from "@mantine/core"
import {IconDeviceFloppy, IconEraser, IconTrash} from "@tabler/icons-react"
import PlayIcon from "./PlayIcon.tsx"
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
    return (
        <Group className="flow-footer" gap={narrow ? 8 : "md"} wrap={narrow ? "wrap" : "nowrap"}>
            <Button me="auto" variant="subtle" color="danger" leftSection={<IconTrash size={ICON.md}/>}
                    onClick={onDelete}>{t("common.deleteFlow")}</Button>
            {/* Clear all and Play only show when the flow has steps. */}
            {steps > 0 &&
            <Button variant="subtle" color="danger" onClick={onClearAll} leftSection={<IconEraser size={ICON.md}/>}>
                {t("common.clearAll")}
            </Button>}
            {/* Save needs a step to save; a new, empty flow is saved by Add step + Save. */}
            {showSave
                ? <Button leftSection={<IconDeviceFloppy size={ICON.md}/>} disabled={!steps} onClick={onSave}
                          title={steps ? undefined : t("flow.addToSave")}>
                    {t("common.save")}
                </Button>
                : canPlay && <Button onClick={onPlay}
                                     leftSection={<PlayIcon playing={playing}/>}>
                    {t(playing ? "common.playing" : "common.play")}
                </Button>}
        </Group>
    )
}
