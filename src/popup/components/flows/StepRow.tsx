// One step of a flow card. Runs in the side panel and the URL modal.
import type {HTMLAttributes} from "react"
import {ActionIcon, Group, NativeSelect, NumberInput, TextInput} from "@mantine/core"
import {IconArrowDown, IconFocus2, IconGripVertical, IconTrash} from "@tabler/icons-react"
import type {StepRow as Row} from "../../lib/steps.ts"
import {isSealed} from "../../lib/vault.ts"
import {highlightOnTab} from "../../lib/tab.ts"
import {useNarrow} from "../../hooks/useNarrow.ts"
import {CARD_ACTION, ICON, SPACE} from "../../theme.ts"
import {t} from "../../lib/i18n.ts"

interface StepRowProps {
    row: Row
    /** The props that make it a drag item (useDragReorder), and its grip's, when it can move. */
    dragProps: HTMLAttributes<HTMLElement> & Record<`data-${string}`, unknown>
    gripProps: HTMLAttributes<HTMLElement> | null
    /** Another step follows: an arrow to it, with these props (useDragReorder). */
    arrowProps: Record<`data-${string}`, string> | null
    /** Target is offered: it needs the page under the side panel. */
    canPick: boolean
    /** Fill can be picked: off while this profile has no key, since its value couldn't be saved. */
    canFill: boolean
    /** A field changed; now: saved at once (no typing delay). */
    onChange: (patch: Partial<Row>, now?: boolean) => void
    /** The selector field lost focus. */
    onSelectorBlur: () => void
    /** Another field lost focus. */
    onBlur: () => void
    onPick: () => void
    onRemove: () => void
}

/** A box: a grey rail with the grip on top and the arrow to the next step at the bottom; then Action | CSS selector (with Target) | Value (fill only) | Delay | Remove. */
export default function StepRow({row, dragProps, gripProps, arrowProps, canPick, canFill, onChange, onSelectorBlur, onBlur, onPick, onRemove}: StepRowProps) {
    const fill = row.action === "fill"
    const narrow = useNarrow()
    const gap = narrow ? 8 : SPACE.cardP
    // A value this profile can't decrypt (its card is locked): never shown as the ciphertext.
    const sealed = isSealed(row.value)
    return (
        <div {...dragProps} data-step-row>
        {(gripProps || arrowProps) &&
            <div className="step-rail">
                {gripProps &&
                    <div className="drag" title={t("step.dragTip")} {...gripProps} aria-label={t("step.move")}>
                        <IconGripVertical size={ICON.lg}/>
                    </div>}
                {arrowProps && <IconArrowDown size={ICON.lg} className="step-arrow" {...arrowProps}/>}
            </div>}
        {/* One line when it all fits, else two: Action and selector, then the rest together.
            Fields align at the top, so a field's error text grows it downwards; the delete button sits
            in a bottom-aligned group with Delay (which never shows an error), so it stays level with its input. */}
        <Group gap={gap} p={8} flex={1} miw={0} align="flex-start">
            <Group gap={gap} flex="1 1 250px" miw={0} align="flex-start" wrap="nowrap">
            {/* A native option can't hold the lock icon or open the key dialog: its text and the select's tooltip say why. */}
            <NativeSelect label={t("step.action")} miw={90} value={row.action}
                          title={!canFill && !fill ? t("step.fillLockedTip") : undefined}
                          data={[{value: "click", label: t("step.click")}, {value: "fill", label: t(!canFill && !fill ? "step.fillLocked" : "step.fill"), disabled: !canFill && !fill}]}
                          onChange={e => onChange({action: e.currentTarget.value as StepAction}, true)}/>
            <TextInput data-field="selector" label={t("step.selector")} flex={1} miw={0} dir="ltr"
                       placeholder={t("step.selectorPlaceholder")} spellCheck={false}
                       value={row.selector} error={row.invalid.selector || false}
                       onChange={e => onChange({selector: e.currentTarget.value})}
                       onBlur={onSelectorBlur}
                       leftSectionPointerEvents="all"
                       leftSection={canPick &&
                           // md (28): fits inside the input.
                           <ActionIcon color="gray" size="md"
                                       title={t("step.pickTip")} aria-label={t("step.pick")}
                                       onMouseEnter={() => highlightOnTab(row.selector)} onMouseLeave={() => highlightOnTab(null)}
                                       onClick={onPick}>
                               <IconFocus2 size={ICON.lg}/>
                           </ActionIcon>}/>
            </Group>
            <Group gap={gap} flex={fill ? "1 1 250px" : "none"} miw={0} ms="auto" align="flex-start" wrap="nowrap">
            {fill &&
                <TextInput data-field="value" label={t("step.value")} flex={1} miw={0}
                            placeholder={t(sealed ? "step.locked" : "step.valuePlaceholder")} spellCheck={false} autoComplete="off"
                            value={sealed ? "" : row.value} error={row.invalid.value || false}
                            onChange={e => onChange({value: e.currentTarget.value})}
                            onBlur={onBlur}/>}
            <Group gap={gap} align="flex-end" wrap="nowrap">
            <NumberInput label={t("step.delay")} w={narrow ? 84 : 110} min={0} step={100} placeholder="0"
                         value={row.delay} hideControls
                         title={t("step.delayTip")}
                         onChange={value => onChange({delay: value})}
                         onBlur={onBlur}/>
            <ActionIcon {...CARD_ACTION} variant="subtle" color="danger" title={t("step.remove")} aria-label={t("step.remove")}
                        tabIndex={-1} onClick={onRemove}>
                <IconTrash size={ICON.lg}/>
            </ActionIcon>
            </Group>
            </Group>
        </Group>
        </div>
    )
}
