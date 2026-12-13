// The extension page's root: the same page is the side panel and the records page (options page).
import PopupPage from "./pages/PopupPage.tsx"
import RecordsPage from "./pages/RecordsPage.tsx"
import VaultDialog from "./components/VaultDialog.tsx"

export default function App({isPanel}: {isPanel: boolean}) {
    return <>
        {isPanel ? <PopupPage/> : <RecordsPage/>}
        <VaultDialog/>
    </>
}
