# Auto Flow: refactoring plan

> **Updates after this plan was written (2026-12-08):**
> - Already done: `native/host.sh` no longer hardcodes the node path (install.sh saves it to `native/node-path`); `native/install.sh` only registers the default Chrome/Chromium dirs plus arguments; `HOST_REPO_URL` points to https://github.com/novatag-cc/auto-flow. The repo is public on GitHub.
> - Added to scope: **Import merges by whole flow.** Today `mergeRecords` (`src/records-data.js`) unions step arrays, so importing a flow that exists locally with an edited step appends that step as an extra one. Import must keep an existing flow (same url + id) untouched and only add missing URLs/flows; the step-level union stays only for the one-time profile merge in the native host.
> - Pending decision: license (MIT proposed) and the origin of the VRBO paragraph.


All line numbers refer to the working tree as of 2026-12-08. The branch has no commits yet, so everything is untracked.

## 0. Rules every phase must keep

1. **Stored data format does not change.**
   - Records keys stay the same: `flows`, `maxAttempts`, and the legacy `autos` / `disabled` (`src/records-data.js:4-11`).
   - `chrome.storage.local` keys stay the same: `autoSave`, `pausedAll`, `settings`, `migratedToShared`, `fixStep`.
   - `chrome.storage.session` keys stay the same: `openFlow`, `recordsAction`, `playing:<tabId>`.
   - The export envelope stays at version 1 (`src/popup/crypto.js:4-5`).
   - `migrate()` keeps running on every write.
2. **The native host protocol does not change.** It keeps `ping`, `get`, `set` and `merge`, the `{ok, data|error}` reply shape, and length-prefixed framing (`native/host.mjs:32-40`). `ping` keeps returning `{version: 1}`.
3. **The `globalThis` contract stays.** `records-data.js`, `match.js` and `store.js` are classic scripts that publish functions on `globalThis`. They are loaded three ways: raw as content scripts, through `import` from the UI (`src/popup/lib.js:4-8`), and through `import` from the host (`native/host.mjs:7`).
   - Their reinjection guards must survive: `if (!globalThis.autoFlowRun)` (`src/script.js:6`), `globalThis.store = globalThis.store || …` (`src/store.js:11`), and the "function declarations only" rule (`src/records-data.js:12-13`).
4. **No `innerHTML` in anything injected into pages.** Pages that enforce Trusted Types reject it (`src/script.js:106`).
5. **Every phase must pass** `node --test "test/*.test.mjs"`, `node native/test-host.mjs` and `npx vite build`, plus the manual Chrome checklist in §8.3.

---

## 1. Split the components and set up folders

### Current state

| File | Lines | What it holds |
|---|---|---|
| `src/popup/FlowPanel.jsx` | 675 | Row helpers (12-33), `fitMiddle` and `SiteTitle` (36-71), `ConfirmDialog` (76-90), then one 570-line `FlowPanel`. That component holds the editor state machine (autosave, revision, flush), selector validation, pick, record, play, step drag and FLIP, the header, the step rows and the footer. |
| `src/popup/UrlFlows.jsx` | 319 | `useScrollbarPadding` (14-34), records loading, drafts, flow drag and FLIP, Clear all, Play all, the playing notice, the URL bar, the card list and the Save all footer. |
| `src/popup/App.jsx` | 367 | `AppHeader`, `PausedNotice`, `Popup`, `RecordsPage` (the URL list plus three modals), `ExportForm`, `ImportForm`. |
| `src/popup/Pages.jsx` | 205 | `PageTitle`, `Section`, `useHostStatus`, `SettingsPage`, `HostStatusLine`, `HelpPage`, `AboutPage`. |
| `src/popup/lib.js` | 148 | Globals re-export, storage keys, tab and scripting helpers, `updateRecords` queue, `useLocal`, settings, host status. |

### Proposed layout

The Vite root stays `src/popup`, so `vite.config.js` doesn't change.

```
src/popup/
  main.jsx                 MantineProvider + loadSettings (theme moves out)
  theme.js                 the only theme: colors, spacing, defaultProps, ICON sizes
  options.html, options.css  (only global layout: body.popup, scrollbars, .app)
  App.jsx                  isPopup ? <PopupPage/> : <RecordsPage/>   (~5 lines)
  pages/
    PopupPage.jsx          App.jsx:101-138
    RecordsPage.jsx        App.jsx:143-276 (URL list only)
    SettingsPage.jsx       Pages.jsx:39-127
    HelpPage.jsx           Pages.jsx:129-184
    AboutPage.jsx          Pages.jsx:186-205
  components/
    AppHeader.jsx          App.jsx:24-81
    Notice.jsx             one component for PausedNotice (App.jsx:84-98) and the playing notice (UrlFlows.jsx:206-214)
    ConfirmDialog.jsx      FlowPanel.jsx:76-90 + useConfirm()
    SiteTitle.jsx          FlowPanel.jsx:36-71
    StatusLine.jsx         icon + text line (see §2, D7)
    EmptyState.jsx         the `.empty` block (see §2, D8)
    PageLayout.jsx         PageTitle + Section (Pages.jsx:8-26)
    ExportDialog.jsx       App.jsx:279-325
    ImportDialog.jsx       App.jsx:329-363
    flows/
      UrlFlows.jsx         list + bar + footer composition only
      UrlBar.jsx           UrlFlows.jsx:217-249
      FlowCard.jsx         was FlowPanel: composition only (~120 lines)
      FlowHeader.jsx       FlowPanel.jsx:440-525
      StepRow.jsx          FlowPanel.jsx:536-634
      FlowFooter.jsx       FlowPanel.jsx:638-670
  hooks/
    useFlowEditor.js       FlowPanel's state machine: rows/name/enabled/attempts, dirty, revision,
                           urgent, pending, save, autosave effect, flush on pagehide/unmount,
                           checkRequired, checkUnique (FlowPanel.jsx:112-273)
    useDragReorder.js      shared drag + FLIP + placeholder (see §2, D1)
    useRecords.js          {data, error, load} (App.jsx:151-159, UrlFlows.jsx:74-85)
    useChromeStorage.js    useLocal/useAutoSave/usePausedAll (lib.js:101-120), one read shared by all users
    usePlaying.js          lib.js:41-81
    useHostStatus.js       Pages.jsx:29-37
    useTimedMessage.js     auto-dismissing message (FlowPanel.jsx:150-154, UrlFlows.jsx:87-91)
    useScrollbarPadding.js UrlFlows.jsx:14-34
  lib/
    records.js             globals re-export + updateRecords queue (lib.js:4-8, 88-97)
    tab.js                 activeTab(), injectOnTab(), playOnTab, stopPlaying, isPlaying
    settings.js            DEFAULT_SETTINGS/settings/load/save (lib.js:124-132)
    keys.js                OPEN_FLOW_KEY, FIX_STEP_KEY, RECORDS_ACTION_KEY, playingKey
    steps.js               toRow, readRow, missingFields, isComplete (FlowPanel.jsx:12-31), pure
    reorder.js             dropIndex(), moveItem(), pure (see §2, D1)
    text.js                plural(n, "flow"), used 13 times (see §2, D10)
    crypto.js              moved from popup/
```

Notes:
- `useFlowEditor` is the only extraction with real risk; see Phase 8. It must keep these exact semantics:
  - `revision` guards stale saves (122, 183).
  - `urgent` makes the next autosave immediate (124, 160, 192, 201).
  - `pending` is flushed on blur, Play, `pagehide` and unmount (126, 206-215).
  - `save(done, currentRows)` takes the explicit-rows override used by record and clear (170, 312, 361).
- `Pages.jsx` becomes three page files plus `PageLayout`. HelpPage is static copy and only moves.
- RecordsPage's title (`App.jsx:213`, `Text fw=700 size=lg`) switches to the same `PageTitle` that Settings, Help and About use (`Pages.jsx:14`, `Title order=2 size=h3`), without the back button.

---

## 2. Duplicated code

| # | Duplicate | Where | What replaces it |
|---|---|---|---|
| D1 | **Drag and drop with FLIP**, flows vs. steps. Same `dragFrom`/`dropAt` rule, same `onDragOver` half-height math, same splice move, same "measure tops, then `animate` translateY + fade arrows" layout effect, same placeholder `div.flow-drop`, same grip `mousedown`/`mouseup` toggling `draggable` | Flows: `UrlFlows.jsx:114-125, 139-141, 160-178, 290-292`. Steps: `FlowPanel.jsx:379-390, 401-403, 410-426, 577-579` | `lib/reorder.js` holds the pure `dropIndex(drag, from)` and `moveItem(list, from, at)`, which get tests. `hooks/useDragReorder({items, keyOf, itemSelector, arrowSelector, onMove})` returns `{drag, dropAt, itemProps(i, key), gripProps, placeholder}`. The step ghost image (`FlowPanel.jsx:551-562`) stays a step-only option. `stopPropagation` (548) stays so nested drags don't bubble. JS hooks move from class names to `data-drag-item` / `data-drag-arrow` so CSS modules can hash class names safely (§4). |
| D2 | **Confirm state plus dialog element**, one per component | `App.jsx:147+255`, `FlowPanel.jsx:131+673`, `UrlFlows.jsx:56+316`. Callers: `App.jsx:184`, `FlowPanel.jsx:304, 364, 623, 652`, `UrlFlows.jsx:229` | `useConfirm()` returns `[ask, dialog]`. Keep the current `{title, text, label, Icon, run}` shape. No new dependency (`@mantine/modals` could do it, but the 15-line component already exists). |
| D3 | **Delete then reload with "Couldn't delete, nothing was changed"** | `App.jsx:188-196`, `UrlFlows.jsx:180-187`, `FlowPanel.jsx:369-377` | `useRecords().mutate(change, {errorPrefix})` wraps `updateRecords`, reports the error, then reloads. |
| D4 | **Records load as `{data} \| {error}`** | `App.jsx:151-159`, `UrlFlows.jsx:74-85` | `hooks/useRecords.js`. |
| D5 | **Active-tab lookup and scripting injection** | `chrome.tabs.query({active, currentWindow})` in `App.jsx:108`, `lib.js:24`, `FlowPanel.jsx:250, 286, 315`. Pick and record are near copies: set session `OPEN_FLOW_KEY`, set a window global, inject a file list, call `window.close()`, clear the key on error (`FlowPanel.jsx:279-298` vs `310-327`) | `lib/tab.js` holds `activeTab()`, `injectOnTab(tabId, globalName, payload, files)` and `startOnPage(kind, target, files)`. |
| D6 | **"Is the page playing?" check and `playing:<tabId>` key** | `lib.js:41-43` vs `src/service_worker.js:37, 51-52` | One `playingKey` and one `isPlaying(tabId)` definition. The SW can't import ESM; see Phase 11 for the shared raw file. |
| D7 | **Icon + coloured text line**, built with ad-hoc `style={{display:"flex",alignItems:"center",gap:N}}` | `App.jsx:216-219`, `UrlFlows.jsx:253-256`, `FlowPanel.jsx:643-648`, `Pages.jsx:123-125` (gap 6 there, 8 elsewhere). Colours differ: `red` (App) vs `red.7` (`FlowPanel.jsx:73`), `green` (`Pages.jsx:91`) vs `green.8` | `<StatusLine kind="error\|warn\|success\|saved">` built on `Group gap="xs"`, with one kind-to-icon/colour map (today's `FEEDBACK_ICONS/COLORS`, `FlowPanel.jsx:72-73`). |
| D8 | **Empty state** `.empty` + bold title + dimmed text | `App.jsx:131-134, 221-224`, `UrlFlows.jsx:258-261`, `FlowPanel.jsx:532-535` | `<EmptyState title>{children}</EmptyState>`. |
| D9 | **Header notice bar** (Alert + Group + small button) | `App.jsx:88-96` vs `UrlFlows.jsx:207-214` | `<Notice color action>`. The CSS for both is already shared (`options.css:86-88`). |
| D10 | **Plurals** like `n === 1 ? "flow" : "flows"` | UI: `App.jsx:186, 233, 344`, `UrlFlows.jsx:220, 231, 308`, `FlowPanel.jsx:306, 366, 437, 654`. Pages: `script.js:553`, `recorder.js:28, 129` | `lib/text.js` `plural(n, word)` for the UI. The content scripts get it from D12. |
| D11 | **Timed messages** (setTimeout plus a clear-on-change effect) | `FlowPanel.jsx:150-154`, `UrlFlows.jsx:87-91` | `useTimedMessage(ms)`. |
| D12 | **On-page overlay code** shared by the player, recorder and picker. **(a) Toast:** the same dark-pill CSS appears in `script.js:79-87` (`notice`), `picker.js:11-14` and the bar (`script.js:96-98`). **(b) SVG icon builder:** `script.js:117-124` and `204-210`. **(c) Icon-button CSS:** `script.js:137-138` and `202-203`. **(d) `clock()`:** `recorder.js:38-41` and `script.js:229-233`. **(e) Step-row markup:** `recorder.js:46-54` and `script.js:247-257`, with the same row height (22) and `VISIBLE = 4`. **(f) Palette:** hex values repeated across files. `picker.js:10` uses Bootstrap blue `#0d6efd` while everything else uses Mantine's palette | New raw script `src/overlay.js` publishing `globalThis.autoFlowOverlay = {toast, iconButton, svgIcon, clock, stepRow, plural, COLORS}`, guarded like `store.js`. `autoFlowBar` moves there from `script.js:94-221`. It must be injected before `script.js`, `recorder.js` and `picker.js`; see Phase 10 for the injection lists. |
| D13 | **Selector match counting** | `script.js:22-24` `count()`, `selector.js:4-6` `unique()`, `FlowPanel.jsx:255` (inline in `checkUnique`) | Put `count()` in `selector.js` and inject `selector.js` with `script.js`. The `executeScript` `func` in FlowPanel must stay self-contained (it is serialized), so keep that copy with a comment pointing at `selector.js`. |
| D14 | **Settings defaults** | `lib.js:124` `DEFAULT_SETTINGS {100, 3, 10}` vs `script.js:9` `STEP_TIMEOUT = 10` and `script.js:77` `DEFAULT_MAX_ATTEMPTS = 3`. The settings read appears in `script.js:439` and `lib.js:127` | Move `DEFAULT_SETTINGS` into `records-data.js`, which is already shared by every runtime, and read it in both places. |
| D15 | **Storage-change listeners** | `lib.js:105-108` (useLocal), `lib.js:54-57` (usePlaying), `App.jsx:175-177` | `useChromeStorage(area, key, read)`, which also fixes the duplicate reads in §5.2. |
| D16 | **Ghost-image sizes** set both in JS and in CSS | `FlowPanel.jsx:105` `GHOST {24, 15, 10}` vs `options.css:91-92` | Set the frame padding from `GHOST` in JS and drop the CSS numbers. |
| D17 | **Scroll padding** in two places | `useScrollbarPadding(flowsBox, 20)` (`UrlFlows.jsx:68`) vs `.flows { padding: 20px }` (`options.css:23`) | One `--af-page-px` CSS variable (§4). |

---

## 3. Types: JSDoc + `// @ts-check` (recommended), not a TypeScript migration

### Recommendation

Use JSDoc + `checkJs` across the whole repo, keep the content scripts raw, and add one types folder.

Why not migrate to TypeScript or bundle the content scripts:
- `records-data.js` and `match.js` are loaded raw by content scripts, imported by the UI, imported by `native/host.mjs:7`, and executed through `vm.runInContext` in `test/records.test.mjs:11-13`. Converting them to `.ts` means a build step for the host and for the tests.
- Bundling content scripts with Vite would mean one IIFE build per entry (MV3 content scripts can't be ES modules, and Rollup can't emit several IIFE entries in one build), plus a host build. That is more machinery than ~900 lines of content scripts justify.
- Bundling would also break the reinjection guards that rely on raw, re-runnable files (`script.js:6`, `store.js:11`).
- Converting only the bundled UI to TSX is possible, but it splits the project into two type systems. The shared model would still need `.d.ts` files for the raw scripts, so the types end up in `.d.ts` files either way. With `checkJs`, the same `.d.ts` files cover everything with no build change.
- Revisit bundling only if Phase 11 (lazy autorun) shows the content-script layer growing a lot.

### Setup

- devDependencies: `typescript` and `@types/chrome`. Both are needed: there is no other way to type-check `chrome.*`.
- `tsconfig.json`: `{allowJs, checkJs, noEmit, jsx: "react-jsx", target/lib: ES2022 + DOM, module: ESNext, moduleResolution: Bundler, types: ["chrome"], strict: false}` at first, then `strictNullChecks` once it is clean.
  - Include `src/**`, `native/*.mjs`, `test/*.mjs`, `types/**`.
- Script: `"typecheck": "tsc -p ."`.
- Add `// @ts-check` file by file, starting with the shared core: `records-data.js`, `match.js`, `store.js`, `lib/*`.

### `types/model.d.ts` (exact shapes taken from the code)

```ts
type PageKey = string            // origin + path, no query/hash, may contain "*" (match.js:6-9)
type FlowId = string             // "0" for migrated pre-1.3 flows, else crypto.randomUUID()
type Origin = string

interface Step { action: "click" | "fill"; selector: string; value: string; delay: number }
type LegacyStep = string | { selector: string; delay?: number; action?: Step["action"]; value?: string }

interface StoredFlow { name?: string; steps: (Step | LegacyStep)[]; created: number; disabled?: true }

interface Records {                                   // what store.get() returns
  flows?: Record<PageKey, Record<FlowId, StoredFlow>>
  maxAttempts?: Record<Origin, number>
  autos?: Record<PageKey, (Step | LegacyStep)[]>      // pre-1.3, written back as {}
  disabled?: Record<PageKey, boolean>                 // pre-1.3, written back as {}
}
type RecordsPatch = Partial<Records>                  // every transform returns whole top-level keys

interface Flow { url: PageKey; id: FlowId; name: string; steps: Step[]; disabled: boolean; created: number } // listFlows()
interface StepSource { url: PageKey; id: FlowId; index: number }
interface RunStep extends Step { source?: StepSource }                   // autorunSteps(), FlowPanel play()
interface FlowTarget { url: PageKey; id: FlowId; name: string; created: number; disabled: boolean } // FlowPanel.jsx:275
interface PickTarget extends Step { flow: FlowTarget; index: number }    // window.__autoFlowPickTarget
interface RecordTarget { flow: FlowTarget; firstDelay: number }           // window.__autoFlowRecordTarget

interface Settings { defaultDelay: number; maxAttempts: number; stepTimeout: number } // ms, runs, s
type PlayWhich = "all" | `${PageKey}\n${FlowId}`
interface FixRequest extends StepSource { field: "selector"; message: string; at: number }
type RecordsAction = "export" | "import" | "records" | "settings" | "help" | "about"
type HostStatus = "ok" | "missing" | "denied"

interface LocalStorage { autoSave?: boolean; pausedAll?: boolean; settings?: Partial<Settings>; migratedToShared?: boolean; fixStep?: FixRequest }
interface SessionStorage { openFlow?: { url: PageKey; id: FlowId; at: number }; recordsAction?: RecordsAction; [k: `playing:${number}`]: { which: PlayWhich } }

// Editor-only row (FlowPanel.jsx:13)
interface StepRow extends Omit<Step, "delay"> { id: number; delay: number | ""; invalid: { selector?: string | true; value?: string | true } }
```

### `types/messages.d.ts`

```ts
// content script -> service worker (chrome.runtime.sendMessage)
type ToWorker =
  | { type: "store"; op: "get"; keys?: string | string[] | null }   // reply {data} | {error}
  | { type: "store"; op: "set"; obj: RecordsPatch }                 // reply {data} | {error}
  | { type: "reopen-popup" }                                        // picker.js:80
  | { type: "play-started"; which: PlayWhich }                      // script.js:478
  | { type: "play-ended" }                                          // script.js:549
  | { type: "fix-step"; fix: Omit<FixRequest, "at"> }               // reply {opened: boolean}
// (Phase 11 adds) | { type: "autorun"; url: string }

// extension <-> native host (com.autoflow.rules)
type HostRequest = { op: "ping" } | { op: "get" } | { op: "set"; data: RecordsPatch } | { op: "merge"; data: Records }
type HostReply = { ok: true; data: Records | { version: 1 }; exists?: boolean } | { ok: false; error: string }
```

### `types/globals.d.ts`

This file declares everything published on `globalThis`, so `@ts-check` files can use the globals:
- Functions from `records-data.js:163-165` and `match.js:20`.
- `store` (`store.js`).
- `autoFlowSelector`, `autoFlowBar`, `autoFlowRun`, `autoFlowStop`.
- The window flags `__autoFlowPlaying`, `__autoFlowRecording`, `__autoFlowPicking`, `__autoFlowPickTarget` and `__autoFlowRecordTarget`.

A typed `sendToWorker(msg: ToWorker)` makes message-type typos a type error. That replaces a runtime constants file shared by content scripts, which can't import one anyway.

Component props get a `@typedef` with `@param` docs. This replaces prose blocks such as the 14 lines of prop description at `FlowPanel.jsx:91-104` and `UrlFlows.jsx:36-46`.

---

## 4. Design system: Mantine theme, spacing and buttons

### One theme file: `src/popup/theme.js`

The theme is currently inline in `main.jsx:13-19`. Move it to `theme.js` and add:
- **Colors:** keep `danger` (= red). Decide on Record and Stop (open question 5): today they use `color="red"` (`FlowPanel.jsx:520`, `UrlFlows.jsx:210`) while destructive actions use `danger`. Either add a `record` alias or keep `red` for media-style actions and document why.
- **Spacing tokens.** Values in use today are 2, 6, 8, 12, 15, 16, 20, 24 and 40. Proposed scale: `xxs 4, xs 8, sm 12, md 16, lg 20, xl 24`, with 2→4, 6→8 and 15→16 (from 15, `gap` and `p` at `FlowPanel.jsx:529-544`, `UrlFlows.jsx:281`, `App.jsx:226`; the matching `.flow-header` 15px bleed values in `options.css` follow).
  - Risk: overriding Mantine's `xs` (10) and `xl` (32) changes some internal component paddings slightly. Compare screenshots before and after. If that's not acceptable, add only new keys and leave the defaults alone.
- **Layout CSS variables** in `options.css`: `--af-page-px: 20px`, `--af-card-p: 16px`, `--af-page-bg` (`#f3f4f6` appears twice, at `options.css:8` and `:24`). `useScrollbarPadding` reads `--af-page-px` instead of the literal 20 (D17).
- **`defaultProps`:**
  - `ActionIcon: {size: 32, variant: "subtle"}`. Card-action icons use `variant="outline" size={36}` 6 times, so give them a named variant or a `size="lg"` mapped to 36.
  - `Button: {size: "sm"}`.
  - `Tooltip: {multiline: true, w: 260}` (the multiline tooltips at `App.jsx:45` and `FlowPanel.jsx:447`).
  - `Card: {withBorder: true, radius: "md", padding: "md"}`.
  - Use **Card**, not Paper: Mantine's Modal content renders a Paper, so Paper `defaultProps` would put borders on modals.
- **`ICON` sizes** constant `{sm: 14, md: 16, lg: 18}`. Today icons come in 14, 16, 18, 20 and 22. The 22 at `Pages.jsx:12` is the odd one out.

### Inconsistencies to fix

| Kind | Where |
|---|---|
| ActionIcon size | `32`: `App.jsx:55, 235, 270`. `36`: `FlowPanel.jsx:483, 489, 514, 520, 613`, `Pages.jsx:11`. `"sm"`: `FlowPanel.jsx:65`. Default: `FlowPanel.jsx:596`. |
| ActionIcon variant | `subtle` in headers and rows, `outline` in cards. This is intended, so encode it once. |
| Button size | Default size vs `xs` at `App.jsx:91`, `UrlFlows.jsx:210`, `Pages.jsx:103`. |
| Play button width jump | The loader is 14 while the icon is 16 in the same leftSection (`FlowPanel.jsx:667`, `UrlFlows.jsx:238`). |
| Card padding | `p={15}` at `App.jsx:226` and `UrlFlows.jsx:281`; `p={20}` at `Pages.jsx:20`; `p="md"` with no radius at `App.jsx:244`. |
| Header and bar vertical padding | `10px` (`.app-header`, `options.css:11`) vs `12px` (`.url-bar` and `.url-footer`, `options.css:16, 19`). Notices use `p="xs" px={20}` (`App.jsx:88`, `UrlFlows.jsx:207`). The page uses `py={24}` (`App.jsx:207`). |
| Inline `flex: 1, minWidth: 0` | `App.jsx:230`, `FlowPanel.jsx:443, 459, 586, 602, 641`, `UrlFlows.jsx:218, 281`. Replace with the Mantine style props `flex={1} miw={0}`. |
| Inline `display: flex` wrapper for tooltips | `App.jsx:48`, `FlowPanel.jsx:450`. Replace with `<Box display="flex">`. |
| Inline `whiteSpace: nowrap` | `App.jsx:232`, `FlowPanel.jsx:437, 498`, `UrlFlows.jsx:240, 244`. The two at `UrlFlows.jsx` are on Buttons, whose label should already be nowrap in Mantine v7 (check the build). The others go into a CSS-module class. |
| Gaps between groups of controls | 8, 12, 16 and 40 (`FlowPanel.jsx:440` uses `gap={40}`). |
| Dead classes | `className="playing"` (`FlowPanel.jsx:666`, `UrlFlows.jsx:237`) has no CSS rule. `flow-collapse`, `flow-body`, `steps`, `step`, `action` and `delay` have no rules either. `.selector` and `.value` are used only as JS hooks (`FlowPanel.jsx:335, 341`). |
| Content-script colours | Hardcoded hex values across `script.js` and `recorder.js`. `picker.js:10` uses Bootstrap blue. Replace with `autoFlowOverlay.COLORS` (D12). |

### Spacing via `gap` only

Your rule is that space between siblings comes from `gap` on the parent. Current exceptions:
- `pt={15}` under the `Collapse` (`FlowPanel.jsx:529`). This is a justified exception: a gap stays visible while the Collapse is closed, and the code comment at 526-527 says so. Keep it and use the token.
- `margin: 0 0 4px 16px` on the step detail line (`script.js:260`). Change it to a column with `gap: 4px`; the 16px indent becomes `padding-left`.
- `margin-left: auto` on the bar's Stop and Close buttons (`script.js:104, 203`). Change it to `justify-content: space-between` on the top row.
- Negative margins in the sticky card header and footer (`options.css:51-61`) and on `.flow-grip` (`options.css:68`). These are edge bleeds, not sibling spacing, so they stay, but they read `var(--af-card-p)`.

### CSS: global file vs CSS modules

- Keep `options.css` for global things only: `body.popup` sizing, scrollbars, `.app` column, `@keyframes`.
- Move component rules (`.flow*`, `.option`, `.drag`, `.step-*`, `.empty`, `.url-row`, `.saved-status`, `.lock`) into co-located `*.module.css` files. Vite handles them with no config.
- **Prerequisite:** the JS currently finds elements by class name: `.option` (`FlowPanel.jsx:145, 343, 396, 414, 578`), `.flow-row` (`UrlFlows.jsx:134, 164, 291`), `.flow-drop`, `.step-arrow`, `.flow-arrow`, `.selector input`, and `.flow-grip` plus `.mantine-NumberInput-root` in `FlowPanel.jsx:430`. Switch those lookups to `data-*` attributes **before** moving to modules, because hashed class names would silently break them.

---

## 5. Optimization

### 5.1 Content scripts on every page (the biggest cost)

`manifest.json:34-37` injects `match.js`, `records-data.js`, `store.js`, `script.js` and `autorun.js` (about 830 lines) into every top frame. Then `autorun.js:4` does:
1. `chrome.storage.local.get("pausedAll")`, then
2. `store.get()`, which messages the SW and wakes it (`store.js:66-75`), then
3. the SW's `readAll()` (`store.js:38-49`): another `storage.local.get` plus `sendNativeMessage`. **With sharing on, that starts a new Node host process and parses `rules.json` on every page navigation.**

Proposal (Phase 11):
- `content_scripts` keeps only a slim `autorun.js` (~6 lines). If `pausedAll` is off, it sends `{type: "autorun", url: location.href}` and nothing else.
- The SW runs `importScripts("match.js", "records-data.js", "store.js")`, computes `autorunSteps` and the origin's `maxAttempts`, and **only when steps exist** does `executeScript({files: ["src/overlay.js", "src/selector.js", "src/script.js"]})`, then calls `autoFlowRun` through `func` with the steps.
  - `script.js` already supports reinjection (`script.js:4-6`), and `playOnTab` already works this way (`lib.js:22-36`).
- Optional SW cache of records, invalidated by this profile's `store.set` and by `chrome.storage.onChanged` on `sync`. Other profiles write to the shared file, so the cache needs a TTL. That is a staleness trade-off: open question 2.
- **Behaviour risk:** the first step's delay is measured from load. The SW round trip (including waking the SW) adds some delay before the run starts. Measure it on a few sites before switching.
- `sessionStorage` run counting (`script.js:524-531`) stays in the page and is unaffected.

### 5.2 Storage reads in the UI

- `useAutoSave` runs in both `AppHeader` (`App.jsx:36`) and `UrlFlows` (`UrlFlows.jsx:69`). `usePausedAll` runs in both `AppHeader` (`App.jsx:37`) and `PausedNotice` (`App.jsx:85`). That's two reads and two listeners per key.
  - Fix: one store per key with `useSyncExternalStore` in `useChromeStorage` (D15).
- On the records page, opening a URL does a `store.get` in `UrlFlows` (`UrlFlows.jsx:74-85`) even though `RecordsPage` already holds the data (`App.jsx:151-159`). Closing it does another (`App.jsx:200`). Each `store.get` is also a host process when sharing is on.
  - Fix: pass `initialData` into `UrlFlows`, and reload on close only if the modal reported a write.
  - Keep the fresh read inside `updateRecords` (`lib.js:88-97`). It is what makes concurrent saves safe.
- Popup start runs three awaits in sequence (`App.jsx:108-115`), and `main.jsx:22` awaits settings before rendering.
  - Fix: `Promise.all` the tab query and the two storage reads. Settings could load in parallel with the first render, but the editors read them synchronously (`main.jsx:21`), so keep that one sequential.

### 5.3 Re-renders (low priority; measure with React Profiler first)

- `FlowPanel` gets new inline callbacks on every `UrlFlows` render (`UrlFlows.jsx:282-298`) and gets `data` (the whole records object), which changes after every save (`onSaved`, line 286). `data` is only used for the initial attempts (`FlowPanel.jsx:118`).
  - Fix: pass `initialAttempts`, make the callbacks stable and keyed (`onSaved(key, written)`), and wrap `FlowCard` in `React.memo`.
- `listFlows(data)` runs `migrate` plus sorts on every render (`UrlFlows.jsx:94`, `App.jsx:181`). Wrap it in `useMemo` on `data`.
- Drag-over only sets state when the slot changes (`UrlFlows.jsx:124`, `FlowPanel.jsx:389`), which is fine. After memoization, a drag no longer re-renders every card.

### 5.4 Bundle size (current build: JS 404 KB / 127 KB gzip, CSS 196 KB / 30 KB gzip)

- **Tabler icons** are already tree-shaken. Named imports plus `"sideEffects": false`, and the built bundle doesn't contain unused icon names. Nothing to do.
- **Mantine CSS:** `main.jsx:4` imports all of `@mantine/core/styles.css`. Replace it with `styles/baseline.css`, `default-css-variables.css`, `global.css` and the roughly 22 per-component files actually used (Button, ActionIcon, Modal, Menu, Popover, Tooltip, Switch, Input, NumberInput, NativeSelect, PasswordInput, FileInput, Alert, Card, Paper, Collapse, Loader, Text, Title, Group, Stack, Container, List, Anchor, Image, CloseButton, ScrollArea if used). Expect a large CSS cut. Check every component visually, because a missing import shows up as unstyled.
- **Delete `styles/bootstrap.min.css`** (156 KB). Nothing references it; grep over `src`, `manifest.json`, `vite.config.js`, `native` and `test` found nothing.
- **Remove SW log noise:** `service_worker.js:12, 15, 25-27, 71-74`, including `onConnect` and `onConnectExternal` listeners that only log.

---

## 6. Comments, docs and naming

### Comments

The current style is good: a "why" comment above each block, in plain language. Keep it, with these changes:
- Prop documentation moves into JSDoc `@typedef` blocks (§3) instead of long prose above components (`FlowPanel.jsx:91-104`, `UrlFlows.jsx:36-46`, `App.jsx:31-34`).
- Each file starts with a 1-3 line header saying where it runs: content script, injected on demand, SW, UI, or host. Most files already have one.
- Fix stale comments:
  - `match.js:1` says "popup (options.js)", but no such file exists.
  - `records-data.js:2-3` lists the content scripts that use it; update after Phase 11.
- Use `TODO:` for open items, as `lib.js:134` already does.

### Glossary

| Term | Meaning | Rename today's code |
|---|---|---|
| Records | The whole stored object | Keep. |
| Flow | An ordered list of steps saved for a page | "Add **auto** flow" (`UrlFlows.jsx:245`) becomes "Add flow". |
| Step | `{action, selector, value, delay}` | `rules`/`rule` (`lib.js:23`, `script.js:437`, `picker.js:60`) becomes `steps`/`step`. aria-label "Remove rule" (`FlowPanel.jsx:613`) becomes "Remove step". CSS class `.option` becomes `step` / `data-step-id`. |
| Page key | A URL key (`pageKey`) | Prop name `url` can stay; document it as a page key. |
| Run / Play / Auto-run | Already used consistently | None. |

Storage keys keep their old names (`autos`, `disabled`). The glossary covers code only.

### Files

- Components: PascalCase `.jsx`. Hooks: `useX.js`. Plain scripts and libs: kebab-case.
- Optionally rename `service_worker.js` to `service-worker.js` (a manifest change, safe) and `FlowPanel` to `FlowCard` (open question 8).

### Stale copy

`App.jsx:244-251` is a leftover paragraph from the original "always click" extension, with the VRBO and `btn#googleSocial` example. Remove or replace it; open question 4.

### Window globals

There are five window flags and four `globalThis` functions. Optionally group them under `globalThis.autoFlow`. That changes the reinjection guards, so do it only together with Phase 10 and test reinjection into a tab opened before the extension reloaded.

---

## 7. Chrome Web Store prep

### Package contents

- **Include:** `manifest.json`; `images/icon-16.png`, `icon-48.png`, `icon-128.png` (`icon-48` is also used at runtime, `App.jsx:41`); `ui/**`; `src/*.js` (the content scripts and SW only).
- **Exclude:** `src/popup/**` (sources; the build output is in `ui/`), `node_modules/`, `native/`, `test/`, `docs/`, `styles/` (delete it), `images/icon.svg`, `package*.json`, `vite.config.js`, `tsconfig.json`, `types/`, `.git*`.

### Build/package script

Add it to `package.json`:

```json
"package": "vite build && rm -f auto-flow.zip && zip -r auto-flow.zip manifest.json ui images/icon-16.png images/icon-48.png images/icon-128.png src -x 'src/popup/*'"
```

- Add `auto-flow.zip` to `.gitignore`.
- A `test/manifest.test.mjs` (§8) makes sure every path the manifest or `executeScript` references is in the zip.

### Permissions review (`manifest.json:21-33`)

| Permission | Needed? | Notes |
|---|---|---|
| `storage` | Yes | |
| `scripting` | Yes | Play, pick, record, validation, SW checks. |
| `contextMenus` | Optional | Only adds "Manage all records" to the action menu (`service_worker.js:14-24`). The popup's ⋮ menu already has it. Shows no install warning; keep or drop. |
| `nativeMessaging` (optional) | Fine as is | It's already optional. |
| `host_permissions: *://*/*` and `content_scripts` on `*://*/*` | Needed today | This is the "read and change all your data on all websites" warning and it means a longer review. The alternative is per-site optional host permissions requested when a flow is saved, plus `chrome.scripting.registerContentScripts` for granted origins. That is a real behaviour change (open question 3). `activeTab` alone isn't enough, because auto-run needs to run without a click. |

### Also needed before publishing

- **Privacy disclosure.** Fill values can be passwords (`isSecret`, `records-data.js:124-126`). They are stored unencrypted in `chrome.storage.sync`, which syncs to the Google account, or in the host file. `Pages.jsx:109` already says this. The store listing must declare "authentication information".
- **`HOST_REPO_URL = "https://github.com"` placeholder** (`lib.js:134-135`).
- **The native side is machine-specific and isn't in the zip:**
  - `native/host.sh:3` hardcodes a personal nvm node path.
  - `native/install.sh:9` hardcodes personal user-data-dirs.
  - `install.sh` only allows unpacked-path IDs; the store build's ID has to be added to `allowed_origins`.
- Store assets: screenshots and the single-purpose description. `manifest.json:5` is already a clear one.

---

## 8. Tests

### 8.1 Keep and fix

- `test/records.test.mjs`: plain asserts plus `vm`. It covers `records-data` transforms and `store.js` fallback rules. It runs fine under `node --test` because a failing assert exits non-zero.
- `test/crypto.test.mjs` (`node:test`). **Not in `npm test` today** (`package.json:8`). Change the script to `"test": "node --test \"test/*.test.mjs\" && node native/test-host.mjs"`.
- `native/test-host.mjs`: uses a temporary `HOME` (line 9-10), so it never touches real data.
  - It spawns `host.sh`, which has the hardcoded node path, so it fails on any other machine.
  - Spawn `process.execPath` with `host.mjs` instead. Keep the temp `HOME`. That keeps it away from real data and makes it portable.

### 8.2 Add before the refactor phases that need them

1. **`test/storage-compat.test.mjs`.** Fixtures for every stored shape ever written: pre-1.3 `autos`/`disabled` with bare-string steps and `{selector, delay}` steps; 1.3+ `flows`; mixed. Run them through `listFlows`, `autorunSteps`, `applyEditor`, `changeSteps`, `reorderFlows`, `deleteUrl` and `mergeRecords`, and assert exact output. This guards backward compatibility. Much of it exists in `records.test.mjs:28-56`; move it into named fixtures.
2. **`test/steps.test.mjs`** after extracting `lib/steps.js`: `readRow` (value cleared for click, delay clamped), `missingFields`, `isComplete`.
3. **`test/reorder.test.mjs`** after extracting `lib/reorder.js`: `dropIndex` (no placeholder next to itself) and `moveItem` (forward and backward). These guard D1.
4. **`test/worker.test.mjs`.** Load `service_worker.js` in `vm` with a stubbed `chrome` (the same technique as the store test at `records.test.mjs:56-72`). Cover routing for `store`, `play-started`/`play-ended` → session key, and `fix-step` → `fixStep` + `{opened}`. After Phase 11, also `autorun` (injects only when steps exist; skips when `pausedAll`).
5. **`test/manifest.test.mjs`.** Every file in `manifest.json` exists. Every `files: [...]` string found in `src/**` exists. `importScripts` targets exist. This catches the file moves in Phases 7-11.
6. `npm run typecheck` as a gate once Phase 3 lands.
7. **On-page overlay (DOM):** no DOM library is installed. Default is the manual checklist below. Adding `happy-dom` is open question 9.

### 8.3 Manual Chrome checklist

Load the folder as an unpacked extension.

- **Popup on a normal page:** add a flow, add steps, Target (pick), Record (the bar, steps listed, Esc), Play (the bar, pause/resume, Stop, Esc), a failing step → "Open flow to fix" reopens the popup with the field marked.
- **Auto save:** on (typing debounce, blur) and off (Save, Save all, unsaved count).
- **Drag:** reorder flows (FLIP slide, arrows fade back in) and steps (ghost image, no flow drag triggered).
- **Collapsed card:** Play and Delete. Max attempts edit.
- **Auto-run on reload:** respects max attempts and resets after a run that did nothing. "Pause all" stops it.
- **Records page:** list, URL modal, delete URL, export then import round trip, Settings save, Help, About.
- **Popup on `chrome://` pages:** shows "Not a web page".
- **Reinjection:** a tab opened before the extension reload can still Play, Pick and Record.
- **Trusted Types:** a page that enforces them shows the bar and toast with no console TT errors.
- **Sharing toggle and host status:** only with your OK, because it touches the real host file. Otherwise leave sharing off.

---

## 9. Phases

Each phase is small, ships on its own, and keeps the stored format.

| # | Phase | Files touched | Risk | How to check |
|---|---|---|---|---|
| 1 | **Safety net:** fix the `test` script, make test-host spawn `process.execPath host.mjs`, add `manifest.test.mjs` and `storage-compat.test.mjs` | `package.json`, `native/test-host.mjs`, `test/*` | None | `npm test`, `node native/test-host.mjs` |
| 2 | **Dead code and noise:** delete `styles/bootstrap.min.css`; remove `className="playing"`; remove SW lifecycle logs; fix stale comments; VRBO paragraph (after open question 4) | `styles/`, `FlowPanel.jsx:666`, `UrlFlows.jsx:237`, `service_worker.js`, `match.js:1`, `App.jsx:244-251` | Low | build, tests, quick manual pass |
| 3 | **Packaging:** `npm run package`, ignore the zip | `package.json`, `.gitignore` | None | `unzip -l auto-flow.zip` matches §7; load the unzipped folder in Chrome |
| 4 | **Type infrastructure:** `tsconfig`, `types/*.d.ts`, devDeps, `@ts-check` on `records-data.js`, `match.js`, `store.js`, `lib.js` | new `tsconfig.json`, `types/`, `package.json`, those 4 files (comments only) | None at runtime | `npm run typecheck`, tests |
| 5 | **Shared pure helpers:** `lib/steps.js`, `lib/text.js`, `DEFAULT_SETTINGS` into `records-data.js` (D14), with tests | `FlowPanel.jsx`, `lib.js`, `script.js`, `records-data.js`, `test/steps.test.mjs` | Low | tests; Settings defaults still apply in a run (step timeout) |
| 6 | **Theme:** `theme.js` (colors, spacing, defaultProps, ICON), CSS variables, inline styles → style props, Paper → Card, D7/D8/D9 components | `main.jsx`, new `theme.js`, `options.css`, all `.jsx`, new `components/StatusLine.jsx`, `EmptyState.jsx`, `Notice.jsx` | Low-Medium (visual) | build; before/after screenshots of popup (open/closed card, empty state, notices) and records page (list, modal, Settings, About, export/import dialogs) |
| 7 | **UI primitives and hooks:** `ConfirmDialog` + `useConfirm` (D2), `SiteTitle`, `PageLayout`, `useRecords` (D3, D4), `useChromeStorage` (D15, §5.2), `useTimedMessage` (D11), `useHostStatus`, `usePlaying`, `lib/tab.js` (D5) | `App.jsx`, `Pages.jsx`, `UrlFlows.jsx`, `FlowPanel.jsx`, `lib.js` → `lib/*`, new `components/`, `hooks/` | Medium | build, tests, full manual checklist (confirm dialogs above the URL modal: `zIndex 300`, `FlowPanel.jsx:78`) |
| 8 | **Drag/FLIP hook:** `data-*` hooks instead of classes, `lib/reorder.js` + tests, `useDragReorder`. Apply to flows first, then steps (D1, D16) | `UrlFlows.jsx`, `FlowPanel.jsx`, `options.css`, new hook and lib, `test/reorder.test.mjs` | Medium (drag details: nested-drag `stopPropagation`, ghost image, placeholder over itself) | tests; manual drag of flows and steps, including dropping on the placeholder, dropping next to itself, Esc mid-drag |
| 9 | **Split FlowPanel, UrlFlows, App** into `pages/` and `components/flows/` (§1), with `useFlowEditor` | the whole `src/popup` tree | **High** (the autosave state machine) | Manual focus: fast typing then closing the popup (pending save runs on `pagehide`); autosave off then Save all; editing during a slow save (stale save must not clear dirty: `revision`); Record and Clear all with `currentRows` override; card open state across reloads (`openCards`, `UrlFlows.jsx:66`) |
| 10 | **Shared on-page overlay:** `src/overlay.js` (D12, D13); `script.js`, `recorder.js` and `picker.js` use it; update injection lists in `lib.js:27`, `FlowPanel.jsx:292, 321` (and manifest until Phase 11) | `src/overlay.js`, `script.js`, `recorder.js`, `picker.js`, `selector.js`, `lib/tab.js`, `manifest.json` | Medium (reinjection guards, Trusted Types, an old `script.js` already in a tab next to a new `recorder.js`) | manual: Play, Record, Pick, a failing step, a Trusted Types page, a tab opened before reload; `manifest.test.mjs` |
| 11 | **Lazy auto-run** (§5.1), optional SW cache after open question 2; `worker.test.mjs` | `manifest.json`, `autorun.js`, `service_worker.js`, `test/worker.test.mjs` | **High** (behaviour: start timing, a page with no flows must do nothing, pause-all) | tests; manual: auto-run on several sites, max attempts, Pause all, a page with no flows (no SW injection; check DevTools), SPA navigation unchanged |
| 12 | **Performance:** Mantine per-component CSS, `Promise.all` at popup start, memoized `FlowCard` + stable callbacks, `useMemo(listFlows)`, pass `initialData` into the URL modal | `main.jsx`, `pages/*`, `components/flows/*` | Low-Medium (a missing CSS import means an unstyled component) | compare build sizes; screenshots against Phase 6; React Profiler on a page with 5+ flows |
| 13 | **Naming and comments:** glossary renames (code only), JSDoc props, optional file renames | various | Low | typecheck, tests, build |
| 14 | **Web Store:** permission decision, privacy text, generalize native install, store ID in `allowed_origins`, `HOST_REPO_URL` | `manifest.json`, `lib.js`, `native/*` | Depends on open question 3 | package, load the zip, test install on a clean profile |

Phases 1-4 can go in any order. Do 6 before 9 so the split moves already-clean JSX. Phase 10 must land before 11.

### Risk summary

- **No phase changes the stored data or export format.** `storage-compat.test.mjs` (Phase 1) enforces this. If a phase ever needs a new key, it has to read old data without it and must never remove an old key on write.
- **Behaviour changes, each needing your OK:**
  - Phase 11: auto-run timing, and a cache if you choose it.
  - Phase 2: copy change (VRBO paragraph).
  - Phase 6: small spacing shifts.
  - Phase 13: renamed labels ("Add auto flow" → "Add flow", "Remove rule" → "Remove step").
  - Phase 14: if permissions get narrower.
- **Reinjection:** Phases 10 and 11 change which files are injected together. Old content scripts in already-open tabs can sit next to newly injected ones, so test a tab opened before the extension reload.

---

## 10. Open questions

1. **Lazy auto-run (Phase 11):** is a small extra delay before a page's first step acceptable, given it removes ~830 lines parsed on every page and the per-page host spawn?
2. **SW records cache:** how stale can auto-run data be when another profile edits flows? The choices are no cache, a few seconds of TTL, or only for the SW's lifetime.
3. **Host permissions for the Web Store:** keep `*://*/*` (simplest, but a longer review and a scary warning), or switch to per-site optional permissions granted when a flow is saved?
4. The VRBO / `btn#googleSocial` paragraph on All records (`App.jsx:244-251`): delete it, or replace it with a short intro?
5. Record and Stop buttons: keep `red` as a media-style colour separate from `danger`, or use `danger` everywhere?
6. Spacing scale: is it OK to override Mantine's `xs`/`xl` (small shifts inside Mantine components), or should new tokens be added only alongside the defaults?
7. Is it OK to add `typescript` and `@types/chrome` as devDependencies?
8. Renames: `FlowPanel` → `FlowCard`, `service_worker.js` → `service-worker.js`, a `globalThis.autoFlow` namespace? Each is optional.
9. On-page overlay tests: add `happy-dom` (one devDependency), or stay with the manual checklist?
10. Will the native host be published (the `HOST_REPO_URL` placeholder) and installed by other people? If yes, `host.sh` and `install.sh` need to drop the machine-specific paths, and the store extension ID has to go into `allowed_origins`.
11. Fill values, including passwords, sit unencrypted in `chrome.storage.sync`. Is disclosing that enough for the store listing? Moving them would be a storage-format change, so this plan doesn't propose it.
12. Should the sharing-toggle and host-status manual checks run against the real host file at all, or be skipped (or done on a throwaway Chrome profile with its own HOME)?

### Critical Files for Implementation
- /mnt/STORAGE/Workspace/auto-flow/src/popup/FlowPanel.jsx
- /mnt/STORAGE/Workspace/auto-flow/src/popup/UrlFlows.jsx
- /mnt/STORAGE/Workspace/auto-flow/src/script.js
- /mnt/STORAGE/Workspace/auto-flow/src/records-data.js
- /mnt/STORAGE/Workspace/auto-flow/manifest.json
