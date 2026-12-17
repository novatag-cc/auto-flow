<p align="center">
  <img src="docs/assets/banner.svg" width="100%" alt="Auto Flow — Chrome extension">
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT%20%2B%20Commons%20Clause-blue" alt="License: MIT + Commons Clause"></a>
  <img src="https://img.shields.io/badge/Chrome%20extension-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white" alt="Chrome extension, Manifest V3">
  <a href="https://chromewebstore.google.com/detail/ddhmbolfgfkpebgobjelgkdagnggjmap"><img src="https://img.shields.io/badge/Chrome%20Web%20Store-install-4285F4?logo=googlechrome&logoColor=white" alt="Install from the Chrome Web Store"></a>
</p>

A Chrome extension that records and plays back click and fill steps on the pages you visit often:
buttons you always press, banners you always close, fields you always fill, any repetitive sequence
of clicks and typed values.

**[Install Auto Flow from the Chrome Web Store](https://chromewebstore.google.com/detail/ddhmbolfgfkpebgobjelgkdagnggjmap)**, or build it from this repository
([Installation](#installation)).

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/popup.png" width="100%" alt="The popup on a cart page with three flows, one open with its fill and click steps">
      <p align="center"><sub><b>Popup</b>: the flows of the page you're on, with their steps</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/player.png" width="100%" alt="The on-page player bar playing a flow step by step on a demo shop page">
      <p align="center"><sub><b>Player bar</b>: each step with its delay, Pause and Stop</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/recorder.png" width="100%" alt="The recorder bar listing the clicks and fills recorded so far">
      <p align="center"><sub><b>Record</b>: clicks and typed values become steps as you go</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/screenshots/records.png" width="100%" alt="The All records page listing every page that has flows">
      <p align="center"><sub><b>All records</b>: every page with flows, in one list</sub></p>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/assets/screenshots/settings.png" width="70%" alt="The Settings page with the default delay, max attempts, step timeout and profile sharing">
      <p align="center"><sub><b>Settings</b>: defaults for new steps and sharing between Chrome profiles</sub></p>
    </td>
  </tr>
</table>

## Features

- **Flows**: a flow is a list of steps saved for a page. Each step either clicks an element or fills a
  field with a value, and finds its element with a CSS selector. A step waits its delay after the previous
  one (the first counts from page load), then waits for its element and acts. A page can have several
  flows, which run top to bottom (the order can be changed by dragging, or with Alt+Arrow Up/Down on a focused grip).
- **Auto-run vs Play**: a flow with Auto-run on runs by itself when its page loads (or the site moves to it without a reload), unless it
  already reached its "max attempts in a row". An attempt counts only when the flow itself made the page load
  again: a navigation up to 10 seconds after the flow's click or fill, with no click or key of yours in between. So a page that
  keeps reloading doesn't loop, and reloading it yourself (or following a link) starts from 0. Each flow has its
  own limit and count: one that reached it isn't played, the bar on the page names it, and the others still are. Play runs the page's Auto-run flows,
  or a single flow, right away.
- **Site access**: Chrome gives Auto Flow access to every site when it is installed, since a flow can be saved
  for any page. Auto-run is off for a new flow, and its script is registered only for the sites of the flows
  with Auto-run on. You can limit the access in the extension's details in Chrome: Play, Record and Target
  then still work on the open tab when you click the icon (`activeTab`), and turning Auto-run on asks for that
  flow's site. A notice also offers to allow the sites of saved flows without access, which doesn't turn
  Auto-run on.
- **Encrypted fill values**: when Auto Flow is installed it makes an encryption key for that Chrome profile,
  with no prompt: 8 characters (letters and digits, no 0/O/1/I), shown as `XXXX-XXXX` in Settings with Show
  and Copy. Every fill value is stored encrypted (AES-GCM, 256-bit, a random IV per value) with a key derived
  from it (PBKDF2-SHA-256, 600,000 iterations, a synced random salt; the slow derivation stays because 8
  characters are only ~40 bits against offline guessing), and names the key it was sealed with. The key is
  kept only in that profile. A flow encrypted on another profile (Chrome sync, the local app's file) shows
  locked: listed with a lock, it can't run, be edited or auto-run; it can only be deleted (after a warning
  that its values can't be recovered if no profile has its key). Flows on this profile's key and flows that
  only click work as usual. Entering the other profile's key or passphrase ("Enter the encryption key", from
  the header's lock) makes it this profile's key and encrypts every value again with it, so profiles converge
  on one key. That dialog also opens by itself whenever a new lock situation appears (e.g. flows locked by
  another key), even as another profile saves to the shared file while the panel is open; "Not now" keeps it
  closed until the situation changes. While something is locked, the toolbar icon shows a "!" badge. Settings can generate a new key (what this profile can read is encrypted again; other profiles then
  enter the new key) or lock the profile. Keep a copy of the key: it can't be recovered.
- **Record**: replaces a flow's steps with what you do on the page. Each click becomes a click step and
  each edited field a fill step with its final value. Stop with the bar's button or Esc. When the page reloads (a recorded
  click did it, or you) the recording goes on with the steps so far, and Auto-run waits. At another address, in the same tab or in a new one the recorded
  click opened, it goes on in a new flow made for that page, linked from the previous one. If Auto Flow can't act there, it ends
  with the steps kept.
- **Flows on several pages**: a flow can continue in one of another page (a line under it shows which, and a line above a flow shows the ones that lead to it; its trash icon removes the link, and dragging its grip, or Alt+Arrow Up/Down on it, moves the link to another flow of the list). Play goes on after a page
  loads: in the same flow when the page only reloaded, or in the linked one, with the new page's Auto-run flows, in the list's
  order (drag a flow to change it). The linked flow runs even with its Auto-run off. If another address opens, the run pauses
  with the error and nothing is filled. The max attempts in a row also stop flows that lead to each other in circles.
- **Redirect**: a step that opens an address (http, https or a path of the same site), in the same tab (`self`) or in a new one
  (`blank`). The steps after it run on the page it opened; the line under the flow links the flow to go on with there.
- **Target**: the target icon next to a step's selector lets you pick the element by clicking it on the
  page. The outline shows the element it will take, with its name: the button, link or field around the mouse, or
  the one inside its wrapper. A selector must match exactly one element. In the side panel, an empty selector field starts it by
  itself when it gets the focus (Add step's new one included). The
  panel stays usable meanwhile: typing in the field, or using anything else in the panel, ends Target. Esc or Stop
  cancels it and puts the cursor back in the field, to type.
- **On-page player bar**: every run, started with Play or by Auto-run (the bar then says so), shows a bar at the top of the
  page with the step list, Pause/Resume and Stop (Esc also stops, in the page or in the side panel). While it plays, clicks on
  the page are blocked and the side panel is locked. Each step's element is scrolled into view and outlined as it runs. If it
  never shows up, the run pauses on that step with the error and offers "Open flow to fix"; no step is skipped, and the page's
  next flows wait. If a single-page app moves to another URL during an auto-run, that run ends and the new URL's
  flows play, unless the flow playing is for the new URL too (an address with `*`), which goes on.
- **Real clicks**: a click step is a real mouse click on its element, sent through Chrome's debugger (`chrome.debugger`),
  so pages react as they do to yours. Chrome shows a notice in every window of the profile ("Auto Flow started debugging this
  browser") while a run clicks. When the real click can't be done, the step uses a simulated one (`element.click()`) and its
  row says why: you pressed Cancel in that notice (the rest of the run is simulated), Chrome refused it or didn't answer, something
  covers the element, or the tab isn't in view. A click is never sent twice: if Chrome doesn't confirm a press, it isn't repeated.
- **Side panel or popup**: the toolbar icon opens Auto Flow in Chrome's side panel, next to the page it was clicked on;
  "Open Auto Flow in" in Settings switches to a popup. If you limited its site access in Chrome, the panel asks for a new click on the icon on another site.
- **Pause all**: "Pause all auto-runs" in Auto Flow's ⋮ menu or the extension page's top bar stops every flow from running on page load, on every
  site, in this Chrome profile. Play still works. Resume from the same place or the yellow notice.
- **Languages**: English, 简体中文, हिन्दी, Español, Français, العربية, Português (Brasil), Русский, Deutsch,
  Italiano, 日本語 and 한국어 (Arabic right to left). Installing Auto Flow picks the browser's language when it is
  one of these (English otherwise); "Language" in Settings changes it, for the extension's pages and its bar on
  web pages. A language a previous version had and this one doesn't (Bengali and Urdu until 1.6.0) is replaced
  the same way.
- **Settings**: defaults for new steps' delay (100 ms), max attempts in a row per flow (3) and step timeout
  (10 s, after which the run pauses with the error). Each flow can set its own max attempts; one without it uses the limit its site had before 1.6.9, if any.
- **Encrypted Export / Import**: Export saves every flow to one `.json` file encrypted with AES-GCM
  (256-bit) under a key derived from your passphrase (PBKDF2-SHA-256, 600,000 iterations); the values are
  decrypted with this profile's key first, so the file needs only its passphrase. Without the passphrase the
  file can't be opened or recovered. Import only adds: flows in the file that aren't saved yet are added whole
  (their values encrypted with this profile's key), and a flow already saved (same page and flow) is kept
  exactly as it is. Files over 5 MB, or that don't hold Auto Flow records, are refused.

### URL matching

From `src/match.js`:

- A flow belongs to one page: its origin + path, without the query (`?…`) or hash (`#…`). Trailing slashes
  are ignored.
- A flow made from the toolbar icon is saved for the open page and runs only on that exact page, so it can't click
  buttons on unrelated pages of the same site. Editing the address
  at the top (from the toolbar icon, to one that still matches the open page) moves every flow saved under it.
- An address containing `*` is a wildcard. In the path each `*` matches any text, slashes included:
  `https://example.com/app/*` covers every page under `/app/`. In the site it never leaves the host name:
  `https://*.example.com/*` covers every page of `example.com` itself and of its subdomains, and no other
  site. Those flows also show on every page they match.
- Auto-run is registered for a flow's whole site, and the flow runs only on the pages it matches. For a
  wildcard key, `*` as the scheme means http and https, `*.example.com` the domain and its subdomains, `*`
  alone every site. A `*` anywhere else in the host registers the subdomains of the domain after it
  (`https://pr-*.example.com/…` registers `*.example.com`); without a domain there (`https://ex*.com/…`) the
  flow can only run with Play.

### Updating from an older version

Versions 1.5.50 to 1.6.4 asked for access site by site. 1.6.5 needs access to every site, so Chrome turns
Auto Flow off on that update until you accept the new permission. Flows are kept, and those with Auto-run on
then run by themselves on their pages, also on sites that had no access before.

Fill values saved before encryption existed are encrypted the next
time a page opens; records from before per-profile keys (one shared key, values `enc:v1:`) are read as
they are and stored in the new shape on the next save, without decrypting anything.

## Installation

### Chrome Web Store

The usual way: install [Auto Flow from the Chrome Web Store](https://chromewebstore.google.com/detail/ddhmbolfgfkpebgobjelgkdagnggjmap). Chrome keeps it up to date.

### Unpacked (development)

To run your own build or change the code. Requires Node.js and npm.

```sh
npm install
npm run build        # builds the side panel/popup/options UI into ui/
# or: npm run watch  # rebuilds on every change
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select this folder
(the repository root, the one with `manifest.json`).

## Share flows between Chrome profiles (optional local app)

By default, flows live in each profile's `chrome.storage.sync`. The optional local app is a
[native messaging host](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
(`native/host.mjs`) that keeps the flows in one JSON file shared by every Chrome profile on the computer:

- Data file: `~/.config/auto-flow/rules.json` (under your home folder on every OS), written atomically (temp file + rename).
- Fill values are stored encrypted in that file too; the host never sees a key (each profile decrypts
  with its own copy of it). The file keeps a verifier (salt, rounds, a check value) for each key its
  values use, never the key: a write can't swap the verifier of a key in use, and one no value uses is
  dropped. Turning sharing on when the file's values use another key asks for that key first; the
  profile adopts it and its flows join the file encrypted with it, so the file stays on one key.
- The first time a profile reaches the host, it merges its own `chrome.storage.sync` flows into the file
  (add-only, nothing in the file is changed or removed). `chrome.storage.sync` is never cleared and stays
  the fallback: if the host is missing, the extension reads and writes the profile's storage. Once a profile
  has reached the host, a failed read still falls back, but a failed save shows an error instead of going
  to the profile's storage, where the shared file would hide it.
- The host only answers `ping`, `get`, `set` and `merge` over stdin/stdout; it opens no network connection.

### Requirements

- Node.js, on Linux, macOS or Windows (it runs both the installer and the host). No other tools are needed.
- On Windows, [Git for Windows](https://gitforwindows.org) only if you want to run `native/install.sh`
  from Git Bash; `node native\install.mjs` works from PowerShell or cmd without it.
- Google Chrome or Chromium.

### Install

1. Get the code (the host runs from this folder, whether the extension comes from the Web Store or is
   loaded unpacked from here):

   ```sh
   git clone https://github.com/novatag-cc/auto-flow.git
   # or
   gh repo clone novatag-cc/auto-flow
   cd auto-flow
   ```

2. Register the host. Every option works the same on every OS:

   - **Linux / macOS:** `native/install.sh`
   - **Windows, Git Bash:** `./native/install.sh`
   - **Windows, PowerShell or cmd:** `node native\install.mjs`

   The installer allows the Chrome Web Store build (`ddhmbolfgfkpebgobjelgkdagnggjmap`), the extension
   ID derived from this folder's path, the IDs of the unpacked copies it finds in your Chrome profiles,
   and any ID given with `--id` (shown on the extension's card in `chrome://extensions`, with Developer
   mode on), e.g. for a copy loaded from another folder:

   ```sh
   native/install.sh --id <extension id>
   ```

   Where it registers the host:

   | OS | Where |
   | --- | --- |
   | Linux | `~/.config/google-chrome/NativeMessagingHosts/com.autoflow.rules.json` and `~/.config/chromium/…` |
   | macOS | `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.autoflow.rules.json` and `…/Chromium/…` |
   | Windows | `native\com.autoflow.rules.json`, pointed to by `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.autoflow.rules` and `HKCU\Software\Chromium\NativeMessagingHosts\com.autoflow.rules` |

   On Linux and macOS a browser whose folder doesn't exist is skipped. A Chrome started with
   `--user-data-dir` needs that folder passed as an argument, e.g. `native/install.sh ~/chrome-test`
   (on Windows the registry covers every user-data-dir, so extra folders are only searched for IDs).
   It also writes `native/node-path` (and on Windows `native/host.bat`), so Chrome can start the host
   with its bare environment. `--dry-run` prints all of this without writing anything. Safe to run again;
   run it again after moving the folder or updating Node.

3. Restart Chrome.
4. In the extension, open **Settings → Share flows between profiles** and turn on the switch. This asks
   for the optional `nativeMessaging` permission.
5. Click **Test again**: it should read "Local app installed". The About page shows the storage in use.

Turning the switch off removes the permission; that profile goes back to its own storage. The next time
it is turned on, the profile's flows are merged into the file again.

The shared data file is `.config/auto-flow/rules.json` in your home folder on every OS
(`C:\Users\<you>\.config\auto-flow\rules.json` on Windows).

### Uninstall

1. Turn off **Share flows between profiles** in Settings (in every profile that uses it).
2. Remove the host registration (manifests, and on Windows the registry keys), passing the same extra
   user-data-dirs you installed into:

   - **Linux / macOS:** `native/install.sh --uninstall`
   - **Windows, Git Bash:** `./native/install.sh --uninstall`
   - **Windows, PowerShell or cmd:** `node native\install.mjs --uninstall`

3. The shared data file is left in place and the uninstaller prints where it is. Delete it yourself if you
   don't need it (export your flows first if you want to keep them).

### Status

- Tested on Linux; macOS and Windows not yet tested on real machines.
- On Windows the ID derived from the folder's path follows Chromium's rule (UTF-16 path, upper-case drive
  letter) but is untested; if Test again fails there, pass the ID shown in `chrome://extensions` with `--id`.

## Use with AI agents (Claude Code, Codex)

Coding agents like Claude Code and Codex don't type credentials into sign-in forms, and you
shouldn't have to paste them into a chat. With Auto Flow you record the sign-in once yourself, as a
flow. When the agent's task needs a signed-in page, it plays that flow, without ever seeing the
values: they stay encrypted in the extension. Through Chrome's debugging port, the extension only lists the
flows saved for a page, with each step's action, selector and delay but never its value, and starts one by its id.

The same works for any other saved flow, e.g. preparing a screen before a test (closing a banner,
picking a filter, opening a dialog).

### Set up

1. Start a Chrome for the agent with a debugging port. A dedicated profile is recommended, so the
   agent's Chrome is separate from the one you browse with:

   ```sh
   google-chrome --remote-debugging-port=9222 --user-data-dir="$HOME/chrome-agent"
   ```

   The port listens on 127.0.0.1 only. Anything running on your computer can drive that Chrome
   while it is open, so keep it to a profile made for this.
2. In that profile, install Auto Flow and record the flows the agent will use (or bring them in with
   Import, Chrome sync or [the local app](#share-flows-between-chrome-profiles-optional-local-app)).
3. Keep Auto Flow's access to the sites the agent plays flows on. It has access to every site unless you
   limited it in Chrome; a run started by the agent isn't a click on the toolbar icon, so without that
   access it ends with `NO ACCESS`.

### Commands

`agent/autoflow.mjs` needs Node.js 22 or later and nothing else. Copy it anywhere, or run it from this
repository:

```sh
node agent/autoflow.mjs list <tab url> [--port <n>]
node agent/autoflow.mjs play <tab url> <flowId> [--host <exact host>] [--port <n>]
```

- `<tab url>`: the full URL of a tab already open in that Chrome, exactly as the tab shows it. It must
  be open in one tab only.
- `list` prints one line per flow saved for that page, tab-separated: id, name (when it has one), number
  of steps, `locked` or `unlocked`. `NO FLOWS` when there is none.
- `play` runs one flow in that tab and waits for it to end (up to 5 minutes). It prints
  `DONE <ran>/<total>` when every step ran.
- `--host`: `play` runs on `localhost`, `127.0.0.1`, `[::1]`, `*.localhost` and `*.test` without it. On
  any other site, pass the page's exact host (with its port, if the URL has one), e.g.
  `--host app.example.com`; otherwise it prints `HOST NOT ALLOWED` and nothing runs. `list` needs no
  `--host`.
- `--port`: the debugging port, 9222 by default.

It prints one result and exits with 0 on success (`DONE`, or the list), 1 on anything else:

| Output | Meaning |
| --- | --- |
| `FAILED step <n>/<total>: <reason>` | A step's element never showed up |
| `NAVIGATED after <ran>/<total> steps` | The page went elsewhere by itself before a step ran |
| `HOST NOT ALLOWED` | The page's host needs `--host`, or the flow went to another one: nothing ran there |
| `STOPPED`, `TIMEOUT` | Stopped on the page, or still running after 5 minutes |
| `LOCKED` | The flow's values use another profile's encryption key: enter it in Auto Flow |
| `NO ACCESS` | Auto Flow has no access to that site (see Set up, step 3) |
| `FLOW NOT FOUND`, `NO STEPS`, `BUSY`, `TAB MOVED` | Wrong id, empty flow, already recording or playing (an auto-run going on or paused too), or the tab left that URL |
| `NO TAB`, `SEVERAL TABS` | No tab, or more than one, open at that URL |
| `NO DEBUG PORT` | No Chrome is listening on that port |
| `EXTENSION NOT FOUND`, `EXTENSION TOO OLD` | Auto Flow isn't installed and enabled in that tab's profile, or needs an update |
| `usage: …`, `ERROR…` | Wrong arguments, or something else went wrong |

It never prints a step's value, and never prints an error raised inside the extension (it could quote
one).

### Limitations

- It only plays flows you saved. It can't create or edit a flow, and it can't read the values.
- A run goes on when the page loads again, and into the linked flow of the next page. It stays on the local
  hosts, the tab's own host and the one given with `--host`: a link, redirect or new tab to any other host
  ends it before any step runs there.
- The tab must already be open at that exact URL, in one tab. The agent opens or navigates the tab
  itself (e.g. with its own browser tool on the same Chrome), then calls the script.

### Tell your agent

Paste this into your `CLAUDE.md` or `AGENTS.md`, with the path where you keep the script:

```markdown
## Signing in: Auto Flow

Never type credentials into a sign-in form and never ask me for them. When a task needs a signed-in
page in the Chrome on debugging port 9222, use my saved Auto Flow flows:

1. Open the sign-in page in that Chrome (one tab at that URL).
2. `node /path/to/autoflow.mjs list <tab url>` lists the flows saved for it (id, name, steps).
3. `node /path/to/autoflow.mjs play <tab url> <flowId>` plays one; add `--host <host>` when the site is
   not local. Exit code 0 and `DONE` mean every step ran.
4. If the sign-in continues on another page, wait for it, then list and play again at the new URL.

If no flow fits, or the result is not `DONE`, stop and tell me: don't work around it.
```

## Development

### Project structure

```
manifest.json          MV3 manifest (content scripts, service worker, options page)
src/
  match.js             URL → page key and wildcard matching
  records-data.js      Pure record transforms (flows, migration, add-only merge, auto-run sites); shared with the host
  vault.js             Fill value encryption: per-profile keys and their verifiers, per-value AES-GCM, locks, adopting a key, the write guard
  store.js             Storage wrapper: native host when available, chrome.storage.sync otherwise
  i18n.js              Text lookup for every part: plurals, {params}, fallback to English
  i18n/                One dictionary per language (<code>.json); the pages bundle them
  messages.js          Generated from i18n/ (npm run build): the on-page texts for the worker and content scripts
  overlay.js           On-page toast, bar, buttons and step rows shared by the player, recorder and picker
  selector.js          Counts a selector's matches and builds a unique CSS selector for an element,
                       and finds the control meant by the element under the mouse
  script.js            The runner: plays steps (with the step list under the bar)
  autorun.js           Content script (registered per allowed site): asks the worker for the page's decrypted steps and runs them
  recorder.js          Record mode
  picker.js            Target (element picker)
  service_worker.js    Storage for content scripts, auto-run steps and per-site registration, Play state, "Open flow to fix", context menu
  popup/               React + Mantine UI in TSX (side panel, popup and the full records page), built by Vite into ui/
    pages/             Side panel and popup, All records, Settings, Help, About
    components/        Shared UI; flows/ holds the flows screen (UrlFlows, FlowCard, StepRow…)
    hooks/             useFlowEditor (editing and autosave), useDragReorder, storage and records hooks
    lib/               Records, settings, tab actions, storage keys, pure helpers, crypto (export format), vault (key state)
_locales/              Chrome's own strings per language: the description and the toolbar title
scripts/
  gen-i18n.mjs         Writes src/messages.js from src/i18n/
agent/
  autoflow.mjs         Lists and plays saved flows through Chrome's debugging port, for AI agents and scripts
native/
  host.mjs             Native messaging host (shared rules file)
  host.sh              Launcher Chrome runs on Linux/macOS (Windows gets a generated host.bat)
  install.mjs          Registers the host with Chrome/Chromium on Linux, macOS and Windows
  install.sh           Checks for node and runs install.mjs
  test-host.mjs        Host self-test
test/                  Node tests: records/store, storage compatibility, worker routing and registration, manifest paths, export crypto, vault, installer, agent client
images/                Icons
ui/                    Build output (git-ignored)
```

### Scripts

| Command | What it does |
| --- | --- |
| `npm run build` | Generates `src/messages.js` from `src/i18n/`, then builds the side panel/popup/options UI into `ui/` |
| `npm run watch` | Same, rebuilding on change |
| `npm test` | Every test in `test/` plus the native host self-test |
| `npm run package` | Builds and writes `auto-flow.zip` for the Chrome Web Store, then checks its contents (stop `npm run watch` first: Vite allows one build at a time) |

### Tests

```sh
node --test "test/*.test.mjs"   # records, storage compatibility, worker, manifest paths, export encryption, vault
node native/test-host.mjs       # runs the host against a throwaway HOME (never touches ~/.config/auto-flow)
```

### Adding a language

Each language is one file in `src/i18n/`, named with its code (`de.json`, `pt-PT.json`…), plus Chrome's
`_locales` folder for the store listing. Nothing else lists the languages: Settings, the pages and the
on-page bar find the files on their own.

1. Copy `src/i18n/en.json` to `src/i18n/<code>.json` and set its `_meta`: the language's own name and
   its direction, e.g. `"_meta": {"name": "Deutsch", "dir": "ltr"}` (`"rtl"` for right-to-left scripts).
2. Translate every value. Keep `{params}`, tags like `<b>`, `<code>` and `<br/>`, and the ASCII quotes
   around `"{selector}"`. A value that changes with a number is an object with one entry per plural form
   the language uses (`one`, `few`, `many`, `other`…, as `Intl.PluralRules` names them).
3. Copy `_locales/en/` to `_locales/<code with _>/` (`pt_PT`), a code Chrome supports for `_locales`.
   Translate `appName` as "Auto Flow – " plus the language's own words for auto clicker and form filler
   (75 characters at most; it is the store and `chrome://extensions` name, the pages say just "Auto Flow")
   and `appDescription` (132 at most); `actionTitle` stays "Auto Flow".
4. Run `npm run build` (it regenerates `src/messages.js`), then `npm test`: it fails on a missing or
   extra key, different params or markup, a missing plural form, or a missing `_locales` folder.

A language that matches the browser's (by exact code, then its base language) is picked on install.

### Reloading

- UI changes (`src/popup/`): rebuild (or keep `npm run watch` running), then reopen the side panel or popup.
- Content scripts, service worker or `manifest.json`: click the reload icon on the extension's card in
  `chrome://extensions`, then reload the pages you test on.
- Keep the unpacked folder at the same path: the extension ID is derived from it, and the native host's
  manifest allows only the IDs it was installed with.

## Privacy

Everything stays on your computer and in your browser profile. Flows are kept in `chrome.storage.sync`
(or in the local app's file when sharing is on); Pause all, settings, the encryption key and UI state in
`chrome.storage.local` / `chrome.storage.session`. Auto Flow sends nothing to any server of its own.

Note that `chrome.storage.sync` is synced by Chrome itself to your Google account when Chrome sync is on.
Fill values are synced as ciphertext. The encryption key (the 8 characters, so Settings can show them, and
the key derived from them, plus keys this profile held before, to read values still encrypted with them)
stays in this profile's `chrome.storage.local`, never synced, and content
scripts can't read it. Since Chrome can only store it as plain bytes there, anyone who can read this
profile's files can read the values; what the key protects is the synced copy, the local app's file,
export files and your other profiles.

Permissions: `storage`, `scripting`, `contextMenus`, `activeTab` (Play, Record and Target on the tab
you clicked the icon on, when you limited the site access) and access to every site (`*://*/*`), since a flow
can be saved for any page. `debugger` sends the mouse click of a step, and nothing else: the service
worker attaches to the tab that is playing at its first click, sends only mouse events at that element, reads nothing from
the page through it, and detaches when the run ends. Chrome doesn't allow it as an optional permission. `nativeMessaging` is optional, asked by "Share flows between profiles".

A search of `src/` for `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` and `http(s)://` URLs finds
no network calls. (`agent/autoflow.mjs` is not part of the extension: it only talks to Chrome's debugging
port on 127.0.0.1.) The only URLs are the SVG namespace, a placeholder GitHub link on the Settings/About
pages, and an example in the records page's help text.

## License

MIT + Commons Clause — see [LICENSE](LICENSE).

Auto Flow is source available. You're free to use it, copy it, change it and share it, including at work.
What you can't do is sell it: you may not charge for Auto Flow itself, or for a product or service whose
value comes mainly from it (hosting or support included).

Versions up to and including 1.6.3 were released under the plain MIT license, and those releases keep it.
The Commons Clause applies from 1.6.4 onward.
