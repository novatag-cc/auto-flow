// The UI's only theme, plus the app's own layout tokens and the sizes the components share.
import {ActionIcon, Button, CloseButton, PasswordInput, DEFAULT_THEME, createTheme, rem} from "@mantine/core"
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

// Icon sizes: md in buttons and menus, lg in grips and status lines, xl for the arrows between flows.
export const ICON = {md: 16, lg: 18, xl: 20} as const

// The tooltips that explain a switch in a sentence or two: wrapped at a fixed width.
export const MULTILINE_TOOLTIP = {multiline: true, w: 260} as const

const red = DEFAULT_THEME.colors.red
// Record's own red, darker than danger: Mantine draws a color with its shade 6, here red.9; the
// shades above are darker still for hover and pressed. Stop stays plain red.
const record: MantineColorsTuple = [red[0], red[1], red[2], red[3], red[4], red[5], red[9], "#b02525", "#9c2020", "#871b1b"]

const field = {defaultProps: {size: "xs"}} // 30px

// "danger" marks destructive actions (delete, clear) whatever the variant: color="danger".
// The whole font scale one step smaller than Mantine's (md 16 -> 14, sm 14 -> 12) so more fits in the side panel.
export const theme = createTheme({
    primaryColor: "blue",
    respectReducedMotion: true, // Collapse, Modal and Tooltip skip their transitions when the system asks for less motion
    colors: {danger: red, record},
    fontSizes: {xs: rem(10), sm: rem(12), md: rem(14), lg: rem(16), xl: rem(18)},
    shadows: {xs: "none", sm: "none", md: "none", lg: "none", xl: "none"}, // dialogs and menus have one by default
    components: {
        // Every button is 22px tall, an icon alone 22x22.
        ActionIcon: ActionIcon.extend({defaultProps: {variant: "subtle", size: "sm"}}),
        Button: Button.extend({defaultProps: {size: "compact-xs"}}),
        CloseButton: CloseButton.extend({defaultProps: {size: "sm", iconSize: ICON.md}}),
        TextInput: field, NumberInput: field, NativeSelect: field,
        FileInput: {defaultProps: {...field.defaultProps, clearButtonProps: {w: 22, h: 22}}}, // it passes its own size on to that button
        // Mantine would draw an xs field's error and description at 8px.
        InputWrapper: {vars: () => ({error: {"--input-error-size": rem(10)}, description: {"--input-description-size": rem(10)}})},
        PasswordInput: PasswordInput.extend({...field, vars: () => ({root: {"--psi-icon-size": `${ICON.md}px`}})}),
    },
})

export const cssVariablesResolver: CSSVariablesResolver = () => ({
    variables: {"--af-page-px": `${SPACE.pagePx}px`, "--af-card-p": `${SPACE.cardP}px`, "--af-page-bg": PAGE_BG},
    light: {},
    dark: {},
})
