// Whether the page is too narrow (the side panel, usually) for rows meant for a wide window: they wrap.
// Never the popup, which is 780px wide but starts out smaller.
import {useMediaQuery} from "@mantine/hooks"
import {IS_POPUP} from "../theme.ts"

export const useNarrow = () => !!useMediaQuery("(max-width: 699.98px)", undefined, {getInitialValueInEffect: false}) && !IS_POPUP
