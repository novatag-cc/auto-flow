// The records page's Import dialog: decrypts an export and adds the flows the saved records lack
// (importRecords). A flow already saved is kept as it is, so nothing saved is changed or removed.
import {useState} from "react"
import {Button, FileInput, Group, Modal, PasswordInput, Stack, Text} from "@mantine/core"
import {IconUpload} from "@tabler/icons-react"
import {ICON} from "../theme.ts"
import {importRecords, isRecords, listFlows, updateRecords} from "../lib/records.ts"
import {decryptExport, MAX_IMPORT_BYTES} from "../lib/crypto.ts"
import {afterValuesSaved, hasPlainValues} from "../lib/vault.ts"
import {t} from "../lib/i18n.ts"

interface ImportDialogProps {
    opened: boolean
    onClose: () => void
    /** After a successful import, with the result line: the flows actually added, and the ones
     * skipped because they already existed. */
    onImported: (text: string) => void
}

export default function ImportDialog({opened, onClose, onImported}: ImportDialogProps) {
    return (
        <Modal opened={opened} onClose={onClose} title={t("import.title")} centered>
            <ImportForm onClose={onClose} onImported={onImported}/>
        </Modal>
    )
}

// Inside the modal, so every opening starts empty.
function ImportForm({onClose, onImported}: Omit<ImportDialogProps, "opened">) {
    const [file, setFile] = useState<File | null>(null)
    const [passphrase, setPassphrase] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            if (file!.size > MAX_IMPORT_BYTES) throw new Error(t("import.tooLarge"))
            let envelope
            try { envelope = JSON.parse(await file!.text()) } catch { throw new Error(t("import.notExport")) }
            const imported = await decryptExport(envelope, passphrase)
            if (!isRecords(imported)) throw new Error(t("import.noRecords"))
            // The file's values are stored encrypted with this profile's key (the write does it, see
            // sealForWrite). A profile without a key while the records use others is refused.
            let added = 0
            await updateRecords(fresh => {
                const patch = importRecords(fresh, imported)
                added = listFlows(patch).length - listFlows(fresh).length
                return patch
            })
            if (hasPlainValues(imported)) afterValuesSaved()
            const kept = listFlows(imported).length - added
            onImported(t("import.added", {count: added}) + (kept ? " " + t("import.kept", {count: kept}) : ""))
        } catch (err) {
            setError(t("import.failed", {reason: (err as Error).message}))
            setBusy(false)
        }
    }

    return (
        <Stack gap="md">
            <FileInput label={t("import.file")} placeholder={t("import.choose")} accept=".json,application/json" clearable
                       value={file} onChange={f => { setFile(f); setError(null) }}/>
            <PasswordInput label={t("common.passphrase")} value={passphrase} onChange={e => { setPassphrase(e.currentTarget.value); setError(null) }}/>
            {error && <Text c="red" size="sm">{error}</Text>}
            <Group justify="flex-end">
                <Button variant="default" onClick={onClose}>{t("common.cancel")}</Button>
                <Button leftSection={<IconUpload size={ICON.md}/>} loading={busy} disabled={!file || !passphrase} onClick={run}>{t("import.button")}</Button>
            </Group>
        </Stack>
    )
}
