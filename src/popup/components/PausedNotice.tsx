// Under the header while Pause all is on, in the side panel and on the records page.
import {IconPlayerPlayFilled} from "@tabler/icons-react"
import Notice from "./Notice.tsx"
import {usePausedAll} from "../hooks/useChromeStorage.ts"
import {t} from "../lib/i18n.ts"

/** Says auto-runs are paused, with Resume. locked: a flow plays on the tab, so Resume is off. */
export default function PausedNotice({locked = false}: {locked?: boolean}) {
    const [paused, setPaused] = usePausedAll()
    if (!paused) return null
    return (
        <Notice className="paused-notice" color="yellow" disabled={locked}
                actionLabel={t("paused.resume")} actionIcon={IconPlayerPlayFilled} onAction={() => setPaused(false)}>
            {t("paused.text")}
        </Notice>
    )
}
