// The UI's only theme, plus the app's own layout tokens and the sizes the components share.
import {ActionIcon, Button, DEFAULT_THEME, createTheme, rem} from "@mantine/core"
import type {CSSVariablesResolver, MantineColorsTuple} from "@mantine/core"

/** This page is the side panel, or the toolbar popup (Settings, "Open Auto Flow in"), rather than the records page. */
export const IS_PANEL = new URLSearchParams(location.search).has("panel")
export const IS_POPUP = new URLSearchParams(location.search).has("popup")

// Layout tokens next to Mantine's spacing scale (which stays as it is), in px. The same values are
// CSS variables (cssVariablesResolver) for options.css: --af-page-px, --af-card-p.
export const SPACE = {
    pagePx: IS_PANEL ? 12 : 20, // the page's side padding: headers, bars, notices and the cards' scroll box
    cardP: 16, // inside a card; also the space between its steps, which its sticky header and footer bleed over
} as const
// Behind the white cards (side panel scroll box and records page): --af-page-bg.
const PAGE_BG = "#f3f4f6"

// Icon sizes: sm in xs buttons, md in buttons and menus, lg in action icons and status lines,
// xl for the arrows between flows and steps.
export const ICON = {sm: 14, md: 16, lg: 18, xl: 20} as const

// Action icons: md (32) in headers and rows, the default; lg (36) next to the inputs of a card and
// for the page title's back arrow, where they line up with 36px-tall fields.
export const ACTION_SIZE = {md: 32, lg: 36} as const
// A card's own actions (play, delete, record, remove step): outlined.
export const CARD_ACTION = {variant: "outline", size: ACTION_SIZE.lg} as const
// The tooltips that explain a switch in a sentence or two: wrapped at a fixed width.
export const MULTILINE_TOOLTIP = {multiline: true, w: 260} as const

const red = DEFAULT_THEME.colors.red
// Record's own red, darker than danger: Mantine draws a color with its shade 6, here red.9; the
// shades above are darker still for hover and pressed. Stop stays plain red.
const record: MantineColorsTuple = [red[0], red[1], red[2], red[3], red[4], red[5], red[9], "#b02525", "#9c2020", "#871b1b"]

// "danger" marks destructive actions (delete, clear) whatever the variant: color="danger".
// The whole font scale one step smaller than Mantine's (md 16 -> 14, sm 14 -> 12) so more fits in the side panel.
export const theme = createTheme({
    primaryColor: "blue",
    respectReducedMotion: true, // Collapse, Modal and Tooltip skip their transitions when the system asks for less motion
    colors: {danger: red, record},
    fontSizes: {xs: rem(10), sm: rem(12), md: rem(14), lg: rem(16), xl: rem(18)},
    components: {
        ActionIcon: ActionIcon.extend({defaultProps: {variant: "subtle", size: ACTION_SIZE.md}}),
        Button: Button.extend({defaultProps: {size: "sm"}}), // xs only inside a Notice and for small secondary actions
    },
})

export const cssVariablesResolver: CSSVariablesResolver = () => ({
    variables: {"--af-page-px": `${SPACE.pagePx}px`, "--af-card-p": `${SPACE.cardP}px`, "--af-page-bg": PAGE_BG},
    light: {},
    dark: {},
})
