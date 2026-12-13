// The records page's Settings page: the defaults, the encryption key and sharing flows between profiles.
import {useEffect, useState} from "react"
import {Anchor, Button, Code, CopyButton, Group, Modal, NativeSelect, NumberInput, PasswordInput, Stack, Switch, Text} from "@mantine/core"
import {IconCheck, IconCopy, IconDeviceFloppy, IconEye, IconEyeOff, IconKey, IconLock, IconLockOpen, IconPencil, IconRefresh} from "@tabler/icons-react"
import {DEFAULT_SETTINGS, settings, saveSettings} from "../lib/settings.ts"
import {useOpenIn} from "../hooks/useChromeStorage.ts"
import {HOST_REPO_URL, useHostStatus} from "../hooks/useHostStatus.ts"
import {PageTitle, Section} from "../components/PageLayout.tsx"
import Toast from "../components/Toast.tsx"
import {useTimedMessage} from "../hooks/useTimedMessage.ts"
import HostStatusLine from "../components/HostStatusLine.tsx"
import {askKey, KeyForm} from "../components/VaultDialog.tsx"
import {useConfirm} from "../components/ConfirmDialog.tsx"
import {adoptSharedKey, createKeyNow, formatKey, lockProfile, newKey, setPassphrase, useVault} from "../lib/vault.ts"
import {store} from "../lib/records.ts"
import {rich, t} from "../lib/i18n.ts"
import {ICON} from "../theme.ts"

type Field = "defaultDelay" | "maxAttempts" | "stepTimeout"
// The defaults' fields: [key, label, description (i18n keys), minimum].
const FIELDS: [Field, string, string, number][] = [
    ["defaultDelay", "settings.delay", "settings.delayHint", 0],
    ["maxAttempts", "settings.attempts", "settings.attemptsHint", 1],
    ["stepTimeout", "settings.timeout", "settings.timeoutHint", 1],
]
// A field while it is edited: "" when empty.
type Values = Record<Field, number | string>

export default function SettingsPage({onBack}: {onBack: () => void}) {
    const [values, setValues] = useState<Values>(() => ({defaultDelay: settings.defaultDelay, maxAttempts: settings.maxAttempts, stepTimeout: settings.stepTimeout}))
    const [saved, setSaved] = useTimedMessage<boolean>(2000)
    const [granted, setGranted] = useState<boolean | null>(null)
    const [status, check] = useHostStatus()
    const vault = useVault()
    const [openIn, setOpenIn] = useOpenIn()
    const [showKey, setShowKey] = useState(false)
    const [keyError, setKeyError] = useState<string | null>(null)
    const [ask, confirmDialog] = useConfirm()
    const [askPassphrase, setAskPassphrase] = useState(false)
    const askNewKey = () => ask({
        title: t("settings.newKeyTitle"),
        text: t("settings.newKeyText"),
        label: t("settings.generate"), Icon: IconKey,
        run: () => { setKeyError(null); newKey().catch(err => setKeyError(t("settings.newKeyFailed", {reason: (err as Error).message}))) },
    })

    useEffect(() => { chrome.permissions.contains({permissions: ["nativeMessaging"]}).then(setGranted) }, [])
    // Why this profile's flows couldn't join the shared ones (store.js), read again after each check;
    // a read first, which does the merge once sharing was just turned on. needsKey: the shared file
    // uses another key, asked for in a modal; until it is entered the switch shows off.
    const [shareError, setShareError] = useState<string | null>(null)
    const [shareNeedsKey, setShareNeedsKey] = useState(false)
    const readShareState = async () => {
        if (granted) await store.get().catch(() => {})
        const local = await chrome.storage.local.get<LocalStorage>(["sharingError", "sharingNeedsKey"])
        setShareNeedsKey(!!granted && !!local.sharingNeedsKey)
        setShareError(granted && !local.sharingNeedsKey ? local.sharingError ?? null : null)
    }
    useEffect(() => { readShareState() }, [granted, status, vault?.code])

    const errors = Object.fromEntries(FIELDS.map(([key, , , min]) => {
        const v = values[key]
        return [key, v === "" || !Number.isInteger(v) ? t("settings.wholeNumber") : (v as number) < min ? t("settings.atLeast", {min}) : null]
    }))
    const valid = Object.values(errors).every(e => !e)
    const set = (key: Field, value: number | string) => {
        setValues(v => ({...v, [key]: value}))
        setSaved(false)
    }
    const save = async () => {
        await saveSettings(values as Pick<Settings, Field>) // valid: whole numbers only
        setSaved(true)
    }

    // permissions.request must run straight from the click (a user gesture), before any await.
    const toggleShare = (on: boolean) => {
        const done = (ok: boolean) => {
            // Chrome adds chrome.runtime.sendNativeMessage only to pages opened after the grant, so
            // without a reload this page would keep answering "Local app not found".
            if (on && ok && typeof chrome.runtime.sendNativeMessage !== "function") return location.reload()
            setGranted(on ? ok : !ok)
            check()
        }
        if (on) chrome.permissions.request({permissions: ["nativeMessaging"]}).then(done, () => done(false))
        // Off: the next time it is turned on, this profile's records are merged into the file again
        // (add-only), so flows saved here meanwhile aren't left out.
        else chrome.permissions.remove({permissions: ["nativeMessaging"]})
            .then(ok => chrome.storage.local.remove(["migratedToShared", "sharingError", "sharingNeedsKey"]).then(() => done(ok)), () => done(false))
    }

    return (
        <Stack gap="md">
            <PageTitle title={t("nav.settings")} onBack={onBack}/>
            <Section title={t("settings.language")}>
                {/* Saved at once; every open page of the extension redraws itself in it (main.tsx). */}
                <NativeSelect aria-label={t("settings.language")} w={360} value={globalThis.autoFlowI18n.lang}
                              description={t("settings.languageHint")}
                              data={globalThis.autoFlowI18n.languages().map(({code, name}) => ({value: code, label: name}))}
                              onChange={e => saveSettings({language: e.currentTarget.value})}/>
            </Section>
            <Section title={t("settings.defaults")}>
                {FIELDS.map(([key, label, description, min]) =>
                    <NumberInput key={key} label={t(label)} description={t(description)} w={360} min={min}
                                 allowDecimal={false} allowNegative={false} placeholder={String(DEFAULT_SETTINGS[key])}
                                 value={values[key]} error={errors[key]} onChange={value => set(key, value)}/>)}
                <Group gap="sm">
                    <Button leftSection={<IconDeviceFloppy size={ICON.md}/>} disabled={!valid} onClick={save}>{t("common.save")}</Button>
                    {saved && <Toast kind="saved">{t("common.saved")}</Toast>}
                </Group>
            </Section>
            <Section title={t("settings.window")}>
                <NativeSelect label={t("settings.openIn")} w={360} disabled={openIn === null} value={openIn ?? "panel"}
                              description={t("settings.openInHint")}
                              data={[{value: "panel", label: t("settings.sidePanel")}, {value: "popup", label: t("settings.popup")}]}
                              onChange={e => setOpenIn(e.currentTarget.value as "panel" | "popup")}/>
            </Section>
            <Section title={t("settings.key")}>
                {vault?.code && <>
                    <Group gap="sm">
                        <Code fz="md" dir="ltr" aria-label={t(vault.passphrase ? "common.passphrase" : "settings.key")}>
                            {showKey ? shown(vault.code, vault.passphrase) : vault.passphrase ? "••••••••" : "••••-••••"}
                        </Code>
                        <Button size="xs" variant="default" leftSection={showKey ? <IconEyeOff size={ICON.sm}/> : <IconEye size={ICON.sm}/>}
                                onClick={() => setShowKey(v => !v)}>{t(showKey ? "settings.hide" : "settings.show")}</Button>
                        <CopyButton value={shown(vault.code, vault.passphrase)}>
                            {({copied, copy}) =>
                                <Button size="xs" variant="default" leftSection={copied ? <IconCheck size={ICON.sm}/> : <IconCopy size={ICON.sm}/>}
                                        onClick={copy}>{t(copied ? "settings.copied" : "settings.copy")}</Button>}
                        </CopyButton>
                    </Group>
                    <Text size="sm" c="dimmed">
                        {t(vault.passphrase ? "settings.thisPassphrase" : "settings.thisKey")}
                    </Text>
                </>}
                {vault && !vault.code &&
                    <Text size="sm">
                        {t(vault.needsKey ? "settings.needsKey" : "settings.noKeyYet")}
                    </Text>}
                {vault && vault.lockedFlows > 0 &&
                    <Text size="sm">
                        {t("settings.lockedFlows", {count: vault.lockedFlows})}
                    </Text>}
                {vault &&
                    <Group gap="sm">
                        {(vault.lockedFlows > 0 || vault.needsKey) &&
                            <Button leftSection={<IconLockOpen size={ICON.md}/>} onClick={askKey}>{t("settings.enterKey")}</Button>}
                        {!vault.code &&
                            <Button variant="default" leftSection={<IconKey size={ICON.md}/>} onClick={() => {
                                setKeyError(null)
                                createKeyNow().catch(err => setKeyError(t("settings.createFailed", {reason: (err as Error).message})))
                            }}>{t("settings.createKey")}</Button>}
                        {vault.code && <>
                            <Button variant="default" leftSection={<IconKey size={ICON.md}/>} onClick={askNewKey}>{t("settings.newKey")}</Button>
                            <Button variant="default" leftSection={<IconPencil size={ICON.md}/>} onClick={() => setAskPassphrase(true)}>
                                {t("settings.setPassphrase")}
                            </Button>
                            <Button variant="default" leftSection={<IconLock size={ICON.md}/>} onClick={() => lockProfile()}
                                    title={t("settings.lockTip")}>
                                {t("settings.lock")}
                            </Button>
                        </>}
                    </Group>}
                {keyError && <Text c="red" size="sm">{keyError}</Text>}
                {confirmDialog}
                <Modal opened={askPassphrase} onClose={() => setAskPassphrase(false)} centered title={t("settings.setPassphrase")}>
                    {askPassphrase && <PassphraseForm onClose={() => setAskPassphrase(false)}/>}
                </Modal>
            </Section>
            <Section title={t("settings.share")}>
                <Text size="sm">{t("settings.shareText")}</Text>
                <Switch label={t("settings.share")} checked={!!granted && !shareNeedsKey} disabled={granted === null}
                        onChange={e => toggleShare(e.currentTarget.checked)}/>
                {/* Sharing waits for the shared file's key: entered, this profile adopts it and its flows
                    join the shared ones; cancelled, sharing is turned off again. */}
                <Modal opened={shareNeedsKey} onClose={() => toggleShare(false)} centered title={t("settings.sharedKeyTitle")}>
                    {shareNeedsKey &&
                        <KeyForm cancelLabel={t("settings.dontShare")} onCancel={() => toggleShare(false)}
                                 onSubmit={async input => { await adoptSharedKey(input); await readShareState() }}>
                            <Text size="sm">{t("shared.needsKey")}</Text>
                            <Text size="sm" c="dimmed">{t("settings.sharedKeyHint")}</Text>
                        </KeyForm>}
                </Modal>
                <Group gap="sm">
                    <HostStatusLine status={status}/>
                    <Button size="xs" variant="default" leftSection={<IconRefresh size={ICON.sm}/>} loading={status === null}
                            onClick={check}>{t("settings.testAgain")}</Button>
                </Group>
                {shareError && <Text c="red" size="sm">{shareError}</Text>}
                <Text size="sm">
                    {rich("settings.installNote", {}, {a: (children, key) => <Anchor key={key} href={HOST_REPO_URL} target="_blank">{children}</Anchor>})}
                </Text>
                <Text size="xs" c="dimmed">{t("settings.storedEncrypted")}</Text>
            </Section>
        </Stack>
    )
}

/** The key as Settings shows and copies it: a generated key as XXXX-XXXX, a passphrase as it is. */
const shown = (code: string, passphrase: boolean) => passphrase ? code : formatKey(code)

const PASSPHRASE_MIN = 8

/** "Set my own passphrase": typed twice, used exactly as typed. Inside the modal, so every opening starts empty. */
function PassphraseForm({onClose}: {onClose: () => void}) {
    const [passphrase, setValue] = useState("")
    const [again, setAgain] = useState("")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const short = passphrase.length < PASSPHRASE_MIN
    const run = async () => {
        setBusy(true)
        setError(null)
        try {
            await setPassphrase(passphrase)
            onClose()
        } catch (err) {
            setError(t("settings.passphraseFailed", {reason: (err as Error).message}))
            setBusy(false)
        }
    }
    return (
        <form onSubmit={e => { e.preventDefault(); if (!short && passphrase === again) run() }}>
            <Stack gap="md">
                <Text size="sm">{t("settings.passphraseText")}</Text>
                <PasswordInput label={t("common.passphrase")} description={t("settings.passphraseHint", {count: PASSPHRASE_MIN})}
                               value={passphrase} data-autofocus autoComplete="new-password"
                               error={passphrase && short ? t("settings.atLeastChars", {count: PASSPHRASE_MIN}) : null}
                               onChange={e => { setValue(e.currentTarget.value); setError(null) }}/>
                <PasswordInput label={t("common.confirmPassphrase")} value={again} autoComplete="new-password"
                               error={again && again !== passphrase ? t("common.passphrasesDiffer") : null}
                               onChange={e => { setAgain(e.currentTarget.value); setError(null) }}/>
                {error && <Text c="red" size="sm">{error}</Text>}
                <Group justify="flex-end">
                    <Button variant="default" onClick={onClose}>{t("common.cancel")}</Button>
                    <Button type="submit" color="danger" leftSection={<IconKey size={ICON.md}/>} loading={busy}
                            disabled={short || passphrase !== again}>{t("settings.setPassphraseButton")}</Button>
                </Group>
            </Stack>
        </form>
    )
}
