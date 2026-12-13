// One URL's flows in a modal, opened from the side panel's other pages of the site.
import {useRef} from "react"
import {ActionIcon, Modal} from "@mantine/core"
import {IconX} from "@tabler/icons-react"
import UrlFlows from "./flows/UrlFlows.tsx"
import {useNarrow} from "../hooks/useNarrow.ts"
import {ICON} from "../theme.ts"
import {t} from "../lib/i18n.ts"

interface UrlModalProps {
    /** The URL to show; null keeps the modal closed. */
    url: PageKey | null
    /** The records the caller already read, shown at once. */
    data?: Records
    /** wrote: something in the modal changed the records (added, edited, reordered, deleted or
     * cleared flows), so the caller should read them again. */
    onClose: (wrote: boolean) => void
}

/** UrlFlows without Target / Record / Play (no page under it), with a close button in its bar. */
export default function UrlModal({url, data, onClose}: UrlModalProps) {
    const wrote = useRef(false)
    const narrow = useNarrow()
    const close = () => {
        onClose(wrote.current)
        wrote.current = false
    }
    return (
        <Modal opened={!!url} onClose={close} size="xl" fullScreen={narrow} padding={0} withCloseButton={false} centered
               classNames={{content: "url-modal", body: "url-modal-body"}}>
            {url &&
                <UrlFlows url={url} initialData={data} onWrite={() => { wrote.current = true }} extra={
                    <ActionIcon color="gray" title={t("common.close")} aria-label={t("common.close")} onClick={close}>
                        <IconX size={ICON.lg}/>
                    </ActionIcon>}/>}
        </Modal>
    )
}
