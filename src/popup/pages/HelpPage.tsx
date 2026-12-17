// The records page's Help page.
import {List, Stack, Text} from "@mantine/core"
import {PageTitle, Section} from "../components/PageLayout.tsx"
import {rich, t} from "../lib/i18n.ts"

/** What flows, Record, linked flows, Target, URL matching, auto-run, the encryption key, Pause all and Export / Import are. Static copy. */
export default function HelpPage({onBack}: {onBack: () => void}) {
    const text = (key: string) => <Text size="sm">{rich(key)}</Text>
    return (
        <Stack gap="md">
            <PageTitle title={t("nav.help")} onBack={onBack}/>
            <Section title={t("help.panel.title")}>{text("help.panel.text")}</Section>
            <Section title={t("help.flows.title")}>{text("help.flows.text")}</Section>
            <Section title={t("help.record.title")}>{text("help.record.text")}</Section>
            <Section title={t("help.links.title")}>{text("help.links.text")}</Section>
            <Section title={t("help.target.title")}>{text("help.target.text")}</Section>
            <Section title={t("help.urls.title")}>
                <List size="sm">
                    {["help.urls.page", "help.urls.exact", "help.urls.wildcard", "help.urls.access"].map(key =>
                        <List.Item key={key}>{rich(key)}</List.Item>)}
                </List>
            </Section>
            <Section title={t("help.autorun.title")}>
                {text("help.autorun.text")}
                {text("help.autorun.access")}
            </Section>
            <Section title={t("help.key.title")}>{text("help.key.text")}</Section>
            <Section title={t("help.pause.title")}>{text("help.pause.text")}</Section>
            <Section title={t("help.export.title")}>{text("help.export.text")}</Section>
        </Stack>
    )
}
