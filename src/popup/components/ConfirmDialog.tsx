// The question every delete or clear asks first. Runs in the extension pages.
import {useState} from "react"
import type {ReactElement, ReactNode} from "react"
import type {TablerIcon} from "@tabler/icons-react"
import {Button, Group, Modal, Stack, Text} from "@mantine/core"
import {ICON} from "../theme.ts"
import {t} from "../lib/i18n.ts"

export interface Confirm {
    title: string
    /** The question, with what will be lost. */
    text: ReactNode
    /** The confirm button: its label and icon (it is always the danger color). */
    label: string
    Icon: TablerIcon
    /** Runs after the dialog closed. */
    run: () => void
}

interface ConfirmDialogProps {
    /** The open question, or null when closed. */
    confirm: Confirm | null
    onClose: () => void
}

/** A confirm dialog, above other modals (it also opens from the records page's URL modal). */
export default function ConfirmDialog({confirm, onClose}: ConfirmDialogProps) {
    return (
        <Modal opened={!!confirm} onClose={onClose} title={confirm?.title} centered zIndex={300}>
            {confirm &&
                <Stack gap="lg">
                    <Text size="sm" style={{overflowWrap: "anywhere"}}>{confirm.text}</Text>
                    <Group justify="flex-end">
                        <Button variant="default" onClick={onClose}>{t("common.cancel")}</Button>
                        <Button color="danger" leftSection={<confirm.Icon size={ICON.md}/>}
                                onClick={() => { onClose(); confirm.run() }}>{confirm.label}</Button>
                    </Group>
                </Stack>}
        </Modal>
    )
}

/** [ask, dialog]: ask(confirm) opens the dialog, which the component renders where it wants it. */
export function useConfirm(): [(confirm: Confirm) => void, ReactElement] {
    const [confirm, setConfirm] = useState<Confirm | null>(null)
    return [setConfirm, <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)}/>]
}
