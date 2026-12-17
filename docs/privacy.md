# Auto Flow privacy policy

Last updated: 2026-12-16

Auto Flow is a Chrome extension that saves click and fill steps for web pages and plays them back.
This policy explains what it stores and where. In short: everything stays in your browser and on
your computer, and nothing is sent to the developer or to anyone else.

## What is stored

Auto Flow stores only what you create in it:

- **Flows**: the address of each page you save a flow for (without the part after `?` or `#`), the
  steps' CSS selectors and delays, and the values for fill steps.
- **Settings and state**: your settings (language, default delay, max attempts, step timeout, whether
  Auto Flow opens in the side panel or a popup), whether auto-runs are paused, and small interface state.
  The language starts as your browser's when Auto Flow has it (English otherwise); it is read from
  Chrome on your device and not sent anywhere.
- **Encryption key**: a random 8-character key Auto Flow makes for each Chrome profile when it is
  installed, or instead a passphrase of your own (at least 8 characters) that you set in Settings, and
  the key derived from it, used to encrypt and decrypt fill values. Settings can show and copy it. A key
  or passphrase entered from another profile replaces it; the previous one is kept, only to read values
  still encrypted with it.

## Where it is stored

- **In this Chrome profile.** Flows are kept in Chrome's extension sync storage; settings and state
  in the profile's local storage. Fill values are encrypted before they are stored. The encryption key
  is made when Auto Flow is installed and kept only in this profile's local storage, never synced. The
  stored flows hold, for each key in use, a verifier (a random salt and a check value) that lets a
  profile tell whether a key typed into it is the right one; it does not reveal the key.
- **In your Google account, if Chrome sync is on.** Chrome itself syncs the extension's sync storage
  to your other devices signed in to the same account. This is handled by Chrome under your sync
  settings; Auto Flow does not run or control it. Synced fill values stay encrypted: on another device
  they stay locked until the key they were encrypted with (shown in Settings) is entered there.
- **In a file on your computer, only if you use the optional local app.** When "Share flows between
  profiles" is on, flows are kept in one file on your computer (`~/.config/auto-flow/rules.json` on
  Linux) so every Chrome profile there can use them. While an Auto Flow page (side panel, popup or
  the records page) is open, the local app tells it when that file changes, so a change made in another
  profile shows right away and the page asks for the key if the shared flows now need one. This happens
  between Chrome and the local app on your computer only; the local app makes no network connections.
- **In export files you create.** Export writes your flows to a file you choose, encrypted with a
  passphrase you set.

## What is not collected

- Auto Flow has no server. It sends nothing to the developer or to any third party.
- There are no analytics, no tracking, no ads, and no remote code.
- Chrome gives Auto Flow access to all websites when it is installed, because you can save a flow for any
  page. It uses that access to run its scripts on the pages where you play or record a flow or pick an
  element, and on the sites of the flows you turned Auto-run on for (off by default), and to read the open
  tab's address to show its flows. It does not act on other sites. You can limit the access in the
  extension's details in Chrome.
- Auto Flow uses Chrome's debugger permission only to send the mouse click of a step you saved, on the tab
  that is playing the flow. It reads nothing through it, and stops debugging the tab when the run ends. Chrome
  shows a notice meanwhile; if you cancel it there, the rest of the run uses simulated clicks.
- The "!" badge on the toolbar icon (shown while some flows are locked or the profile needs a key) is
  worked out in the extension from the stored flows and keys; nothing is sent to find it.
- Your data is not sold, shared or used for anything other than running your flows.

## Deleting your data

- Delete a flow or a page's flows in the extension, or remove the extension from Chrome
  (`chrome://extensions` → Remove), which deletes everything it stored in this profile.
- Data already synced to your Google account is removed when the extension's storage is cleared on a
  synced device, or when you reset Chrome sync.
- If you used the optional local app, delete `~/.config/auto-flow/rules.json` and the host manifest
  as described in the project README.
- Export files are ordinary files you can delete.

## Changes

Changes to this policy are made in this file; its history is public in the repository.

## Contact

Questions or requests: open an issue at https://github.com/novatag-cc/auto-flow/issues
