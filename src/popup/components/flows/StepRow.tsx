// One step of a flow card. Runs in the side panel and the URL modal.
import type {HTMLAttributes} from "react"
import {ActionIcon, Center, Group, NativeSelect, NumberInput, TextInput} from "@mantine/core"
import {IconArrowDown, IconFocus2, IconGripVertical, IconTrash} from "@tabler/icons-react"
import {isAddress} from "../../lib/steps.ts"
import type {StepRow as Row} from "../../lib/steps.ts"
import {isSealed} from "../../lib/vault.ts"
import {highlightOnTab} from "../../lib/tab.ts"
import {useNarrow} from "../../hooks/useNarrow.ts"
import {ICON, SPACE} from "../../theme.ts"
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
    onSelectorFocus: (field: HTMLElement) => void
    onSelectorBlur: (field: HTMLElement) => void
    /** Another field lost focus. */
    onBlur: () => void
    onPick: () => void
    onRemove: () => void
}

/** A box: a grey rail with the grip on top and the arrow to the next step at the bottom; then Action | CSS selector (with Target), or a redirect's address | Value (fill only) or where it opens (redirect only) | Delay | Remove. */
export default function StepRow({row, dragProps, gripProps, arrowProps, canPick, canFill, onChange, onSelectorFocus, onSelectorBlur, onBlur, onPick, onRemove}: StepRowProps) {
    const fill = row.action === "fill"
    const redirect = row.action === "redirect"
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
            in a bottom-aligned group with Delay (which never shows an error), centered in a box as tall as its input. */}
        <Group gap={gap} p={8} flex={1} miw={0} align="flex-start">
            <Group gap={gap} flex="1 1 250px" miw={0} align="flex-start" wrap="nowrap">
            {/* A native option can't hold the lock icon or open the key dialog: its text and the select's tooltip say why. */}
            <NativeSelect label={t("step.action")} miw={90} value={row.action}
                          title={!canFill && !fill ? t("step.fillLockedTip") : undefined}
                          data={[{value: "click", label: t("step.click")}, {value: "fill", label: t(!canFill && !fill ? "step.fillLocked" : "step.fill"), disabled: !canFill && !fill}, {value: "redirect", label: t("step.redirect")}]}
                          onChange={e => {
                              const action = e.currentTarget.value as StepAction
                              // An address is no selector, nor the other way around.
                              onChange({action, ...(redirect || action === "redirect" ? {selector: ""} : {})}, true)
                          }}/>
            <TextInput data-field="selector" label={t(redirect ? "step.address" : "step.selector")} flex={1} miw={0} dir="ltr"
                       placeholder={t(redirect ? "step.addressPlaceholder" : "step.selectorPlaceholder")} spellCheck={false}
                       value={row.selector}
                       error={redirect && row.selector.trim() && !isAddress(row.selector) ? t("step.badAddress") : row.invalid.selector || false}
                       onChange={e => onChange({selector: e.currentTarget.value})}
                       onFocus={e => onSelectorFocus(e.currentTarget)}
                       onBlur={e => onSelectorBlur(e.currentTarget)}
                       leftSectionPointerEvents="all"
                       leftSection={canPick && !redirect &&
                           // Fills the section, so it is as tall as the field.
                           <ActionIcon color="gray" w="100%" h="100%"
                                       title={t("step.pickTip")} aria-label={t("step.pick")}
                                       onMouseEnter={() => highlightOnTab(row.selector)} onMouseLeave={() => highlightOnTab(null)}
                                       onClick={onPick}>
                               <IconFocus2 size={ICON.md}/>
                           </ActionIcon>}/>
            </Group>
            <Group gap={gap} flex={fill ? "1 1 250px" : "none"} miw={0} ms="auto" align="flex-start" wrap="nowrap">
            {fill &&
                <TextInput data-field="value" label={t("step.value")} flex={1} miw={0}
                            placeholder={t(sealed ? "step.locked" : "step.valuePlaceholder")} spellCheck={false} autoComplete="off"
                            value={sealed ? "" : row.value} error={row.invalid.value || false}
                            onChange={e => onChange({value: e.currentTarget.value})}
                            onBlur={onBlur}/>}
            {redirect &&
                <NativeSelect label={t("step.openIn")} miw={90} value={row.target ?? "self"} data={["self", "blank"]} title={t("step.openInTip")}
                              onChange={e => onChange({target: e.currentTarget.value === "blank" ? "blank" : undefined}, true)}/>}
            <Group gap={gap} align="flex-end" wrap="nowrap">
            <NumberInput label={t("step.delay")} w={narrow ? 84 : 110} min={0} step={100} placeholder="0"
                         value={row.delay} hideControls
                         title={t("step.delayTip")}
                         onChange={value => onChange({delay: value})}
                         onBlur={onBlur}/>
            <Center h={30}>
                <ActionIcon color="danger" title={t("step.remove")} aria-label={t("step.remove")}
                            tabIndex={-1} onClick={onRemove}>
                    <IconTrash size={ICON.md}/>
                </ActionIcon>
            </Center>
            </Group>
            </Group>
        </Group>
        </div>
    )
}
