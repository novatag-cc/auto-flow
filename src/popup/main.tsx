// The extension page's entry (ui/options.html): the side panel and the records page.
import {StrictMode, useEffect, useState} from "react"
import {createRoot} from "react-dom/client"
import {DirectionProvider, MantineProvider} from "@mantine/core"
// Mantine's base styles, then only the styles of the components the UI uses (the full styles.css
// is about 200 KB). A component used without its file renders unstyled: add its file here (and
// the files of the components it is built from, e.g. Modal needs ModalBase, Overlay and CloseButton).
// The order matters and is the one styles.css uses: a base component's rules (UnstyledButton's reset)
// must come before the components built on it (ActionIcon, Button, Menu items), or they win.
import "@mantine/core/styles/baseline.css"
import "@mantine/core/styles/default-css-variables.css"
import "@mantine/core/styles/global.css"
import "@mantine/core/styles/ScrollArea.css"
import "@mantine/core/styles/UnstyledButton.css"
import "@mantine/core/styles/VisuallyHidden.css"
import "@mantine/core/styles/Paper.css"
import "@mantine/core/styles/Overlay.css"
import "@mantine/core/styles/Popover.css"
import "@mantine/core/styles/Loader.css"
import "@mantine/core/styles/ActionIcon.css"
import "@mantine/core/styles/CloseButton.css"
import "@mantine/core/styles/Group.css"
import "@mantine/core/styles/ModalBase.css"
import "@mantine/core/styles/Input.css"
import "@mantine/core/styles/Alert.css"
import "@mantine/core/styles/Text.css"
import "@mantine/core/styles/Code.css"
import "@mantine/core/styles/Anchor.css"
import "@mantine/core/styles/Combobox.css"
import "@mantine/core/styles/InlineInput.css"
import "@mantine/core/styles/Badge.css"
import "@mantine/core/styles/Button.css"
import "@mantine/core/styles/Container.css"
import "@mantine/core/styles/Image.css"
import "@mantine/core/styles/List.css"
import "@mantine/core/styles/Menu.css"
import "@mantine/core/styles/Center.css"
import "@mantine/core/styles/Modal.css"
import "@mantine/core/styles/NumberInput.css"
import "@mantine/core/styles/PasswordInput.css"
import "@mantine/core/styles/Tooltip.css"
import "@mantine/core/styles/Stack.css"
import "@mantine/core/styles/Switch.css"
import "@mantine/core/styles/Title.css"
import "./options.css"
import App from "./App.tsx"
import {IS_PANEL, IS_POPUP, theme, cssVariablesResolver} from "./theme.ts"
import {loadSettings, settings} from "./lib/settings.ts"
import {applyLanguage, languageOf} from "./lib/language.ts"
import {onStorageChange} from "./hooks/useChromeStorage.ts"
import {loadTab} from "./lib/tab.ts"
import {store} from "./lib/records.ts"
import {sharedFileChanged} from "./lib/vault.ts"

// The same page is the side panel (options.html?panel&tab=<id>), the toolbar popup (options.html?popup)
// and the options page.
if (IS_PANEL) document.body.classList.add("panel")
if (IS_POPUP) document.body.classList.add("popup")

// Another profile's save to the shared file, heard while this page is open (store.js watch).
store.watch?.(sharedFileChanged)

// A new language in Settings, here or in another page: the page draws itself again in it (remounted, so
// every text is read again; a card's pending auto save runs as it unmounts).
function Root() {
    const [language, setLanguage] = useState(() => globalThis.autoFlowI18n.lang)
    useEffect(() => onStorageChange("local", "settings", value => {
        const next = languageOf((value ?? {}) as Partial<Settings>)
        settings.language = next
        if (next !== globalThis.autoFlowI18n.lang) applyLanguage(next).then(() => setLanguage(next))
    }), [])
    return (
        <DirectionProvider key={language} initialDirection={globalThis.autoFlowI18n.dir()} detectDirection={false}>
            <MantineProvider theme={theme} cssVariablesResolver={cssVariablesResolver} forceColorScheme="light">
                <App isPanel={IS_PANEL || IS_POPUP}/>
            </MantineProvider>
        </DirectionProvider>
    )
}

// Settings (and the language they choose) and the tab first: the editors read them synchronously.
Promise.all([loadSettings().then(() => applyLanguage(settings.language = languageOf(settings))), loadTab()]).then(() => createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <Root/>
    </StrictMode>,
))
