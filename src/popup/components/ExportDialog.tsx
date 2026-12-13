// The records page's Export dialog: every record, encrypted with a passphrase, downloaded as one .json file.
// Values are decrypted with this profile's key first, so the file opens on any profile with only the
// export passphrase (the keys' verifiers stay out of it).
import {useState} from "react"
import {Button, Group, Modal, PasswordInput, Stack, Text} from "@mantine/core"
import {IconDownload} from "@tabler/icons-react"
import {ICON} from "../theme.ts"
import {store} from "../lib/records.ts"
import {encryptExport} from "../lib/crypto.ts"
import {openRecords, readKeyring} from "../lib/vault.ts"
import {rich, t} from "../lib/i18n.ts"

// The records as the file holds them: values decrypted (all of them, or an error), no keys.
async function exportable() {
    const {vault, keys, ...data} = await store.get()
    try {
        return await openRecords(data, (await readKeyring()).keys, true)
    } catch {
        throw new Error(t("export.locked"))
    }
}

export default function ExportDialog({opened, onClose}: {opened: boolean, onClose: () => void}) {
    return (
        <Modal opened={opened} onClose={onClose} title={t("export.title")} centered>
            <ExportForm onClose={onClose}/>
        </Modal>
    )
}

// Inside the modal, so every opening starts empty.
function ExportForm({onClose}: {onClose: () => void}) {
    const [passphrase, setPassphrase] = useState("")
    const [again, setAgain] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [saved, setSaved] = useState<string | null>(null) // the downloaded file's name

    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            const file = await encryptExport(await exportable(), passphrase)
            const name = `auto-flow-${new Date().toLocaleDateString("en-CA")}.json` // en-CA: YYYY-MM-DD, local date
            const link = document.createElement("a")
            link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], {type: "application/json"}))
            link.download = name
            link.click()
            setTimeout(() => URL.revokeObjectURL(link.href), 60000)
            setSaved(name)
        } catch (err) {
            setError(t("export.failed", {reason: (err as Error).message}))
        } finally {
            setBusy(false)
        }
    }

    if (saved) return (
        <Stack gap="lg">
            <Text size="sm">{rich("export.saved", {file: saved})}</Text>
            <Group justify="flex-end"><Button onClick={onClose}>{t("common.close")}</Button></Group>
        </Stack>
    )
    return (
        <Stack gap="md">
            <Text size="sm">{t("export.intro")}</Text>
            <PasswordInput label={t("common.passphrase")} value={passphrase} onChange={e => setPassphrase(e.currentTarget.value)} data-autofocus/>
            <PasswordInput label={t("common.confirmPassphrase")} value={again} onChange={e => setAgain(e.currentTarget.value)}
                           error={again && again !== passphrase ? t("common.passphrasesDiffer") : null}/>
            {error && <Text c="red" size="sm">{error}</Text>}
            <Group justify="flex-end">
                <Button variant="default" onClick={onClose}>{t("common.cancel")}</Button>
                <Button leftSection={<IconDownload size={ICON.md}/>} loading={busy} disabled={!passphrase || passphrase !== again}
                        onClick={run}>{t("export.button")}</Button>
            </Group>
        </Stack>
    )
}
