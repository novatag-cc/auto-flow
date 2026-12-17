# Chrome Web Store listing: Auto Flow

Material for the Chrome Web Store Developer Dashboard, for version 1.6.1. The privacy policy it links
to is [docs/privacy.md](../privacy.md). The same listing in the other eleven languages of the extension
is in [listing/](listing/), one file per language.

## Before publishing

Each claim below was checked against the code on `main` at 1.6.1, and the ones about site access
and clicks again at 1.7.0. Check again against the build you upload; if any is false there, either fix it or edit the
text that relies on it.

- [x] **Encrypted fill values.** On install the service worker makes an 8-character key for the profile
      with no prompt (`ensureOwnKey` in `src/vault.js`); every fill value is stored encrypted (AES-GCM)
      with a key derived from it, kept only in `chrome.storage.local`.
- [x] **Own passphrase.** Settings → "Set my own passphrase" replaces the generated key with a passphrase
      of at least 8 characters, used as typed (`createPassphraseKey` in `src/vault.js`,
      `PassphraseForm` in `src/popup/pages/SettingsPage.tsx`); Settings shows and copies it with Show and
      Copy, like the generated key.
- [x] **Twelve languages.** `src/i18n/*.json` and `_locales/` cover en, zh-CN, hi, es, fr, ar, pt-BR, ru,
      de, it, ja and ko. On install or update the worker picks the browser's language when it is one of
      them, else English (`setDefaultLanguage` in `src/service_worker.js`); a stored language Auto Flow
      no longer has (bn and ur until 1.6.0) is replaced the same way. Settings → Language changes it for
      the pages and the bar on web pages.
- [x] **Toolbar badge.** The icon shows "!" while flows are locked or the profile needs a key
      (`lockBadge` in `src/vault.js`, `refreshBadge` in `src/service_worker.js`).
- [x] **Live notice between profiles.** With the local app, an open Auto Flow page (side panel, popup,
      records page) keeps a port to it; `fs.watch` in `native/host.mjs` reports another profile's save,
      the page reads the flows again, and the key dialog opens when a new lock appears
      (`watch` in `src/store.js`, `VaultDialog.tsx`). Nothing is pushed to a profile with no Auto Flow
      page open; its badge is read again when tabs or windows change, at most once a minute.
- [x] **Locked count.** All records shows "x of y flows locked" on a page's row (`urlRow.locked`).
- [x] **Auto-run on single-page apps.** `src/autorun.js` runs again on the Navigation API's
      `currententrychange`, so a URL change without a page load also runs that URL's flows.
- [x] **Auto-run is off by default.** A new flow is created with `disabled: true`.
- [x] **Access to all sites, required (since 1.6.5).** `manifest.json` has `host_permissions` `*://*/*` and
      no `content_scripts`; the auto-run script is registered only for the sites with a flow that has
      Auto-run on, with `chrome.scripting.registerContentScripts`.
- [x] **No network calls.** A search of `src/` for `fetch(`, `XMLHttpRequest`, `WebSocket` and
      `sendBeacon` finds nothing; no remote code.
- [x] **Version 1.7.3** in `manifest.json`; `auto-flow.zip` built from it with `npm run package`, whose
      content check passed.
- [ ] **Checked by hand on a real Chrome** (Chrome's permission prompts can't be automated headless): load the zip
      unpacked in a clean profile, then Record, Target, Play, the Auto-run switch from the side panel and
      from the popup, with access to all sites and with it limited to "On click" in the extension's details, the key on a second profile, Set my own passphrase, Language, Export/Import,
      and the update from 1.6.4 (Chrome asks to accept the new access before the extension works again).

Known limits to keep in mind:

- **Element clicks, not coordinates.** Auto Flow clicks and fills elements found by CSS selector
  (`src/selector.js`, `src/script.js`); no coordinate is saved: the real click is
  sent to wherever that element is at that moment. The listing says so, since "auto clicker" often
  means a coordinate clicker.
- **Local app and the store ID.** `native/install.mjs` has `STORE_EXTENSION_ID = ""` (TODO): until it is
  set to the ID the dashboard assigns, store users register the local app with `native/install.sh --id <id>`,
  as the README says. The listing mentions the local app only as optional and points to the README.

## Store listing

**Name** (max 75 characters). The dashboard takes the name from the package: the manifest's `name`, which
is `appName` in `_locales/<code>/messages.json`, localized as "Auto Flow – <auto clicker> & <form filler>"
with each language's own search terms. Inside the extension the brand stays "Auto Flow" (the pages and the
toolbar button's tooltip, `actionTitle`, don't read `appName`). English (38 characters):

> Auto Flow – Auto Clicker & Form Filler

**Short description / summary** (max 132 characters). The dashboard takes the summary from the package:
the manifest's `description`, which is `appDescription` in `_locales/<code>/messages.json`. Each language
file in [listing/](listing/) repeats its name and summary. English (125 characters):

> Auto clicker, form filler and macro recorder: record clicks and typing once, replay in one click or on page load. 100% local.

Keyword rules (Google's keyword-spam policy), kept in every language: no search term more than 5 times
in a listing (name, summary and description together), no other product's or brand's name, no keyword
lists.

**Category:** Productivity → Workflow & Planning (alternative: Tools).

**Language:** English is the default (`default_locale`); add a localized description for each of the
other languages from [listing/](listing/).

**Detailed description:**

> Auto Flow is an auto clicker, form filler and macro recorder for Chrome. Turn on recording, click and
> type as you normally would, and Auto Flow saves each step as a flow. Press Play to replay it with one
> click, or turn on Auto-run for a site so the flow runs by itself when the page loads, including page
> changes in single-page apps. Use it to automate repetitive tasks such as filling the same form every
> day, repeating QA test steps, or clicking through a routine screen. It's record-and-replay browser
> automation with no code to write. The values you type are encrypted on your device, and nothing is sent
> anywhere.
>
> Auto Flow clicks the page's elements themselves, not points on the screen: each step finds its element
> by a CSS selector, so a flow keeps working when the window is resized or the page scrolls.
>
> It saves the repetitive steps you do on the pages you visit often and replays them for you:
> dismissing a cookie banner, opening the same menu, filling the same fields with the same values.
>
> FLOWS
> A flow is a list of steps saved for one page. Each step either clicks an element or fills a field
> with a value, and finds its element with a CSS selector. A page can have several flows, run top to
> bottom; drag to reorder them. An address with * covers several pages, e.g. a whole site.
>
> RECORD, TARGET, EDIT
> • Record: do the steps yourself; each click becomes a click step and each edited field a fill step.
> • Target: pick a step's element by clicking it on the page.
> • Edit any step's selector, value and delay by hand. Short messages confirm a save or explain an error.
>
> PLAY OR AUTO-RUN
> • Play runs a flow right away, with an on-page bar showing each step, Pause and Stop. If an element
>   never shows up, the run pauses on that step and offers to open the flow to fix it.
> • Click steps are real mouse clicks, sent through Chrome's debugger on the tab that is playing, so Chrome
>   shows a notice while a flow clicks. Cancel it and the flow goes on with simulated clicks.
> • Auto-run is off by default. Turn it on for a flow and from then on that
>   flow runs by itself when the page loads, and when a single-page app moves
>   to that address without a reload. It runs a limited number of times in a row, so it never loops.
> • "Pause all auto-runs" stops every auto-run at once.
>
> YOUR DATA STAYS WITH YOU
> • Flows are stored in your Chrome profile (and synced by Chrome to your other devices if Chrome sync
>   is on). Nothing is sent to the developer or to anyone else; there are no analytics.
> • Fill values are encrypted with a key Auto Flow makes for you when it is installed, or with a
>   passphrase of your own (at least 8 characters) set in Settings, where you can show and copy it.
>   The key stays in this Chrome profile; another profile or device asks for it once.
> • Flows encrypted with a key this profile doesn't have show a lock, All records says how many of a
>   page's flows are locked, and the toolbar icon shows "!" until you enter the key.
> • Auto Flow has access to all websites, because you can save a flow for any page. It acts only where
>   you play, record or pick an element, and on the pages of flows with Auto-run on. Chrome lets you
>   limit that access in the extension's details.
> • Export saves all your flows to one file encrypted with a passphrase; Import adds flows from such a
>   file without changing the ones you have.
>
> TWELVE LANGUAGES
> English, 简体中文, हिन्दी, Español, Français, العربية, Português (Brasil), Русский, Deutsch, Italiano,
> 日本語 and 한국어.
> Auto Flow starts in your browser's language when it is one of these; change it in Settings → Language.
>
> OPTIONAL LOCAL APP
> A small local app (see the project README) lets the Chrome profiles on one computer share the same
> flows. While Auto Flow is open in another profile, it hears about a change right away and asks for
> the key when the shared flows need one.
>
> Source available (MIT + Commons Clause): https://github.com/novatag-cc/auto-flow

**Single purpose** (Privacy practices → Single purpose description):

> Auto Flow records and replays sequences of clicks and field fills on web pages the user chooses,
> either on demand or automatically when that page loads.

## Permission justifications

One paragraph per permission, as the Privacy practices tab asks for them.

**storage**

> Stores the user's flows (page address, CSS selectors, step delays and the encrypted values to fill)
> in chrome.storage.sync so they follow the user's Chrome profile, and the settings (language, defaults),
> the "Pause all auto-runs" state, the encryption key and small UI state in chrome.storage.local and
> chrome.storage.session. Nothing stored is sent anywhere by the extension.

**scripting**

> Injects the extension's own bundled scripts into the page the user is working on: the player that
> clicks and fills the flow's steps, the recorder that turns the user's clicks and edits into steps,
> and the element picker. It also registers the auto-run content script only for the sites where the
> user has a flow with Auto-run on. No remote code is loaded or executed.

**activeTab**

> Chrome lets the user limit the extension's site access (for example to "On click"). activeTab keeps
> playing, recording and picking an element working in that case: it gives temporary access only to the
> tab where the user clicked the toolbar icon.

**sidePanel**

> Clicking the toolbar icon opens the user's flows for the current tab in Chrome's side panel, so they
> can edit and run them while seeing the page (Settings can switch it to a popup). No site access.

**contextMenus**

> Adds one item, "Manage all records", to the right-click menu of the toolbar icon. It opens the page
> where the user sees and edits all saved flows. No menu items are added to web pages.

**debugger**

> Used only to send a real mouse click for a click step the user saved. Many pages ignore the clicks a script
> makes, and Chrome has no other API to send one. While a flow plays, the extension attaches to that tab
> only, at its first click step, sends Input.dispatchMouseEvent (move, press and release of the left button)
> at the position of the step's element, and detaches when the run ends, the tab closes or goes to another page,
> or no click was needed for 20 seconds. No other debugger command is used and nothing is read from
> the page, the network or other tabs through it. Chrome shows its debugging notice meanwhile; if the user
> cancels it, the run goes on with simulated clicks. Chrome doesn't allow this permission to be optional.

**Host permissions (`*://*/*`)**

> The user can save a flow for any web page, so the sites can't be listed in advance. The access is used
> to run the extension's own bundled scripts on those pages: the player that clicks and fills the steps of
> the user's flows, the recorder and the element picker, each started by the user; and, for flows where
> the user turned Auto-run on (it is off by default), the player when that flow's page loads. It is also
> used to read the current tab's address, to show the flows saved for it. The auto-run script is
> registered only for the sites of those flows, not for every site. Page content is not collected or sent
> anywhere.

**nativeMessaging (optional)**

> Requested only when the user turns on "Share flows between profiles" in Settings. The extension then
> exchanges the user's flows with a small local app the user installed on their own computer, which
> keeps them in one file shared by the Chrome profiles on that computer and tells an open Auto Flow page
> when another profile changed that file. The local app makes no network connections. Turning the
> setting off removes the permission.

**Remote code:** No, I am not using remote code. All JavaScript is packaged in the extension.

## Privacy practices form

### Data usage: what to tick

The form asks which user data the extension *collects*. The Chrome Web Store user data policy treats
data as collected when it is transmitted off the user's device to the developer or a third party.
Auto Flow never transmits anything itself: it has no server and makes no network requests, and the only
data it keeps is what the user typed or picked:

| Data the extension handles | Where it lives | Leaves the device? |
| --- | --- | --- |
| Page addresses of saved flows (origin + path, no query or hash) | `chrome.storage.sync` | Only via Chrome sync to the user's own Google account, if the user has it on |
| CSS selectors, names and delays of steps | `chrome.storage.sync` | Same as above |
| Values for fill steps (encrypted) | `chrome.storage.sync` | Same as above, as ciphertext |
| Key verifiers (salt, rounds, a check value; not the key) | `chrome.storage.sync` | Same as above |
| Encryption key or the user's passphrase, and the key derived from it | `chrome.storage.local` | Never |
| Settings (language, defaults), "Pause all", UI state | `chrome.storage.local` / `.session` | Never |
| Flows when the optional local app is on | a file on the user's computer | Never |

Answers:

- **Categories:** none ticked. No data is collected by the developer: the extension stores what the
  user enters in the user's own browser profile, and Chrome sync is a browser feature under the user's
  control, not a transfer to the developer.
- If a reviewer questions this, the most defensible categories to tick are **Website content**
  (selectors and fill values relate to pages the user visits) and **Web history** (the addresses of
  pages with saved flows), each with the note "stored in the user's browser only, never sent to the
  developer". Do not tick Authentication information: the extension has no sign-in feature and treats
  values as plain user input; the passphrase only encrypts the user's own values and never leaves the
  profile.

### Certifications (tick all three; each is true)

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases.
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://github.com/novatag-cc/auto-flow/blob/main/docs/privacy.md

## Graphics

Screenshots are 1280×800 PNGs, one set per language in `docs/assets/store/<code>/` (the same codes as
`src/i18n`), taken from the packaged 1.6.0 build (de, it, ja and ko from 1.6.1; the UI they show did not change) on a throwaway profile with synthetic data only (demo
shop at `shop.example.com`, other addresses on `example.*` hosts). Upload each language's set to that
language's listing, in this order:

| File | What it shows |
| --- | --- |
| `1-side-panel.png` | The side panel next to the demo page, a flow open with its fill and click steps (panel on the left for ar, as Chrome shows it right to left) |
| `2-player.png` | Play in progress: the on-page bar with the step list, the current step's countdown, Pause and Stop |
| `3-records.png` | All records: every page with flows, one row reading "1 of 2 flows locked" and its locked flow |
| `4-settings.png` | Settings: Language, defaults, window, and the encryption key shown, with Set my own passphrase |
| `5-popup.png` | The popup over the demo page, opened instead of the side panel |

The orange lock in the header and the locked flow come from a value sealed with a made-up second key.
For the shots only, the test copy of the build had `host_permissions` for `http://shop.example.com/*`
added, because headless Chrome can't answer the per-site prompt; the uploaded zip is unchanged.

**Small promo tile (440×280):** `docs/assets/store/promo-440x280.png` (English text: name, tagline
"Your repeated clicks, on replay" and three step chips). **Icon:** `images/icon-128.png`.

## Release checklist

1. [x] Chrome Web Store developer account registered (already done).
2. [ ] Every item in [Before publishing](#before-publishing) is checked.
3. [ ] `docs/privacy.md` is on `main`, and the policy URL opens publicly.
4. [x] `npm test` and `npm run typecheck` pass.
5. [x] `npm run package` writes `auto-flow.zip`; its content check passes.
6. [ ] Upload `auto-flow.zip` as a new item.
7. [ ] Store listing: description in English, then each other language from [listing/](listing/)
       (summary comes from the package), category, screenshots per language, promo tile.
8. [ ] Privacy practices: single purpose, permission justifications, remote code (no), data usage,
       certifications, policy URL, all from this file.
9. [ ] Distribution: visibility **Public**; regions as wanted.
10. [ ] Submitted for review.
11. [ ] After it is published: set `STORE_EXTENSION_ID` in `native/install.mjs` to the item's ID (a code
        change: bump the patch version), and replace "Coming soon" in the README with the store link.
