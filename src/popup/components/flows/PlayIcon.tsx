// The icon of every Play button, or the spinner that takes its place while it plays.
import {Center, Loader} from "@mantine/core"
import {IconPlayerPlayFilled} from "@tabler/icons-react"
import {ICON} from "../../theme.ts"

// The play icon draws about 11px of its 16px box; the loader fills its own.
const SPINNER = 11

export default function PlayIcon({playing}: {playing: boolean}) {
    return (
        <Center w={ICON.md} h={ICON.md}>
            {playing ? <Loader size={SPINNER} color="currentColor"/> : <IconPlayerPlayFilled size={ICON.md}/>}
        </Center>
    )
}
