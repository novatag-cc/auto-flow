// The Settings page's values, in chrome.storage.local "settings", over the defaults shared with the
// content scripts (defaultSettings in records-data.js; script.js reads the same key).
// Runs in the extension pages.
import {defaultSettings} from "./records.ts"

export const DEFAULT_SETTINGS: Settings = defaultSettings()
/** Read once before the UI renders (main), so the editors can use it synchronously. */
export const settings: Settings = {...DEFAULT_SETTINGS}
export const loadSettings = () => chrome.storage.local.get("settings")
    .then(r => { Object.assign(settings, r.settings) }, () => {})
export async function saveSettings(values: Partial<Settings>) {
    Object.assign(settings, values)
    await chrome.storage.local.set({settings: {...settings}})
}
