// The records page's About page.
import {Anchor, Group, Stack, Text} from "@mantine/core"
import {PageTitle, Section} from "../components/PageLayout.tsx"
import {HOST_REPO_URL, useHostStatus} from "../hooks/useHostStatus.ts"
import {t} from "../lib/i18n.ts"

/** The version, where the records are stored, and links to GitHub and Help. */
export default function AboutPage({onBack, onHelp}: {onBack: () => void, onHelp: () => void}) {
    // The manifest's name is a __MSG_ placeholder; the name is the same in every language.
    const {version} = chrome.runtime.getManifest()
    const [status] = useHostStatus()
    return (
        <Stack gap="md">
            <PageTitle title={t("nav.about")} onBack={onBack}/>
            <Section title="Auto Flow">
                <Text size="sm">{t("about.version", {version})}</Text>
                <Text size="sm">
                    {t("about.storage", {where: t(status === null ? "about.checking" : status === "ok" ? "about.shared" : "about.local")})}
                </Text>
                <Group gap="md">
                    <Anchor size="sm" href={HOST_REPO_URL} target="_blank">GitHub</Anchor>
                    <Anchor size="sm" component="button" onClick={onHelp}>{t("nav.help")}</Anchor>
                </Group>
            </Section>
        </Stack>
    )
}
