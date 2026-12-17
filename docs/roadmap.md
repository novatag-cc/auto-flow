# Auto Flow: roadmap

The order the work is done in. Part 1 applies the refactor from
[refactor-plan.md](refactor-plan.md) as amended by [refactor-review-codex.md](refactor-review-codex.md)
and the decisions below. Part 2 adds the features decided after it.
Each step ends with tests green, a version bump in `manifest.json` and a commit.

## Decisions (2026-12-08)

- **Types:** the React UI (`src/popup/`) moves to TypeScript (TSX) as each component is touched.
  The shared classic scripts (`records-data.js`, `match.js`, `store.js`, content scripts, service
  worker) stay JavaScript, type-checked with JSDoc. One set of model types serves both.
- **Content scripts stay raw** (no bundling). Lazy auto-run through the service worker is
  deferred until measured. No records cache in the service worker.
- **Design system:** keep Mantine's default spacing scale and add app tokens next to it. Keep
  `Paper` for the flow cards (`Card` sets `overflow: hidden` and breaks the sticky header).
  Spacing between siblings is always `gap` on the parent. Record uses its own darker red; `danger`
  is only for destructive actions.
- **Renames:** `FlowPanel` becomes `FlowCard` after the split. `service_worker.js` and the
  existing globals keep their names for this release.
- **Tests:** no DOM library. The on-page overlay is checked in real Chrome. Host checks use a
  temp `HOME` with synthetic records.
- **Never** read or write the real data in `~/.config/auto-flow/` during development.

## Part 1: refactor and fixes

**Status: done (2026-12-09).** One commit per step, listed under each one.

1. **Safety net:** `npm test` runs every test; `native/test-host.mjs` spawns `process.execPath`;
   add storage-compatibility, manifest-paths and service-worker routing tests.
   *Done: `5135f70`.*
2. **Package:** `npm run package` builds the Web Store zip; test the unzipped artifact.
   *Done: `fc4297b`.*
3. **Dead code:** delete `styles/bootstrap.min.css`, unused classes and service-worker log noise;
   fix stale comments. *Done: `9f980f6`.*
4. **Correctness fixes found in review:**
   - Import merges by whole flow (an existing flow is kept untouched), validates the decrypted
     shape, bounds the file size and KDF iterations, and counts what was actually added.
   - Picker and recorder save through the same serialized write path as the UI.
   - Record clears the existing steps only after the recorder was injected successfully.
   - A failed native-host write no longer falls back to sync silently: the error is reported.
   - The service worker validates the sender and payload of storage messages.

   *Done: `ba0b569`.*
5. **Type infrastructure:** `tsconfig.json`, `types/` (model, messages, globals), `typescript`,
   `@types/chrome`, `@types/node`; `npm run typecheck`. *Done: `d682778`.*
6. **Shared pure helpers** (`lib/steps`, `lib/reorder`, `lib/text`, shared default settings) with tests.
   *Done: `89b13c1`.*
7. **Theme:** `theme.ts` with colors (incl. the Record red), app spacing tokens, default props for
   Button/ActionIcon/Tooltip, icon sizes; replace inline styles; `StatusLine`, `EmptyState`, `Notice`.
   *Done: `a55c13e`.*
8. **UI primitives and hooks:** `useConfirm`, `useRecords`, `useChromeStorage`, `useTimedMessage`,
   `useHostStatus`, `usePlaying`, `lib/tab`; DOM lookups by `data-*` instead of class names.
   *Done: `4e26cf9`.*
9. **Drag and drop:** one `useDragReorder` hook for flows and steps (persistence stays with callers).
   *Done: `daf5dbb`.*
10. **Split the big components** into `pages/` and `components/flows/` in TSX, with `useFlowEditor`
    keeping the autosave semantics (revision, urgent, pending flush). `FlowPanel` → `FlowCard`.
    *Done: `b2527e8`.*
11. **Shared on-page overlay:** `src/overlay.js` for the toast, icon buttons, clock and step rows used
    by the player, recorder and picker. *Done: `2c2d886` (1.5.40). `count()` moved into `selector.js`;
    Record no longer injects `script.js`; an old `script.js` left in a tab keeps its own bar.*
12. **Accessibility:** expand button with `aria-expanded`, keyboard reorder, visible focus in the
    overlay, live feedback, `prefers-reduced-motion`. *Done: `33ac41d` (1.5.41). Keyboard reorder is
    Alt+ArrowUp / Alt+ArrowDown on a focused grip, announced in a live region.*
13. **Performance (measured):** per-component Mantine CSS, parallel popup start-up reads, memoized
    cards, one records read per URL modal. *Done: `2db35b2` (1.5.45). CSS 201 KB → 105 KB
    (gzip 29.8 → 14.0 KB); JS unchanged (~415 KB). Lazy auto-run and a worker cache stay deferred.*
14. **Naming and comments:** glossary renames in code ("rule" → "step"), JSDoc props, file headers.
    *Done: `66258d5` (1.5.46). Visible: "Add auto flow" → "Add flow", "Remove rule" → "Remove step".*

**Commit:** the milestone is "refactor: complete Part 1 of the roadmap" (plus one commit per step).

## Part 2: features

**Status: done (2026-12-09).** Wording `ce32529` (1.5.48), encryption `f63873e` (1.5.49), per-site
auto-run `5f3c3be` (1.5.50), docs in the commit after.

1. **Encrypted fill values with per-profile unlock.**
   - Every fill value is encrypted (AES-GCM) before it is stored. The key is derived from an
     unlock phrase and kept only in `chrome.storage.local` (never synced). A small encrypted
     check value is synced so a phrase can be verified.
   - First use: the user sets the phrase. On another synced profile or computer the flows arrive
     locked until the phrase is entered once there.
   - While locked: a bar with a lock icon, the phrase field and Unlock in the popup and the records
     page; flows with fill steps show a lock and their fields and Play are disabled; auto-run skips
     them entirely (flows with only clicks run normally).
   - No wording about passwords or logins anywhere: values are just values.
   - Existing plain values are migrated on the first unlock. Export/Import v1 files still import.

   *Done: `f63873e` (1.5.49).* `src/vault.js` (shared by the worker and the pages): values stored as
   `enc:v1:<iv>:<data>`, the synced `vault` = {v, salt, iterations (600000), check}, the raw key in
   `chrome.storage.local` "vaultKey" tagged with the vault's salt. Every write from a page or the worker
   goes through `sealForWrite` in `store.js`: plain values are encrypted once a vault exists, refused
   while locked. `chrome.storage.local` is restricted to trusted contexts, so content scripts get
   decrypted steps from the worker (`autorun` message, the sender's own URL) or from the popup's Play.
   The phrase is asked the first time a fill value is saved (or from the reminder bar, Settings, an
   import); a recorder run without a phrase still saves plain values, and the bar then offers to encrypt
   them. Limits: the key sits as raw bytes in the profile (chrome.storage can't hold a CryptoKey);
   ciphertext is ~45 characters longer per value, which counts against chrome.storage.sync's 8 KB per item
   (all flows are one item); two profiles setting a first phrase at the same moment would leave one of
   them locked out of the other's values.

   *Replaced (1.5.56): generated key instead of a phrase.* No phrase anymore: the first write with a fill
   value (from a page or the worker's recorder) generates an 8-character key (32-symbol alphabet, no
   0/O/1/I, `XXXX-XXXX`) under a Web Lock, after reading the records again so a vault that just synced in
   is used. PBKDF2 (600000 rounds) stays: 40 bits need the slow derivation against offline guesses on the
   synced check. The 8 characters sit next to the derived key in `chrome.storage.local` "vaultKey" (never
   synced) so Settings can show and copy them; Settings can also generate a new key. A profile without
   the key gets "Enter the encryption key" once (Not now remembered) and a permanent lock icon in the
   header instead of the bar. While locked, the write guard also refuses any write that changes or
   removes a flow with a fill step (delete, Clear all, reorder, edits, an import over it) or replaces the
   vault, and the page's runner drops any flow whose value is still encrypted. Remaining limit: two
   profiles that both save their first value before either sees the other's vault (Chrome sync or the
   local app's file, no lock across profiles) end with the last vault written; the other's values can't
   be decrypted anymore.

   *Replaced (1.5.62): one key per profile, locks per flow.* The service worker makes the key on install
   (and on an update, unless the records already use a key the profile doesn't hold). Values are
   `enc:v2:<keyId>:<iv>:<data>` (keyId: the salt's first 8 base64url characters) and the records hold
   `keys` = {keyId: verifier} for the keys in use instead of one `vault`; a legacy vault and its `enc:v1:`
   values are relabeled on read (no decryption) and stored that way on the next save. A flow sealed with a
   key the profile doesn't hold is locked (no run, edit or auto-run; delete only, with a lost-key warning).
   Entering another profile's key adopts it: every value the profile can open is sealed again with it and
   unused verifiers are dropped (the previous key stays in `oldKeys`, decrypt-only). Turning sharing on
   while the local app's file uses another key asks for it first. The local app refuses a write that
   would swap a key's verifier, never drops one still used, and refuses writes from older versions (a
   `vault` in the data). This also removes the remaining limit above.

2. **Auto-run off by default; per-site permission when turned on.**
   - Remove `*://*/*` from `host_permissions` and `content_scripts`; declare optional host
     permissions. Turning on a flow's auto-run (a click) calls `chrome.permissions.request` for
     that site; denied → the switch goes back off. Auto-run scripts are registered per granted
     site with `chrome.scripting.registerContentScripts`.
   - Play, Record, Target and editing work without it (clicking the icon grants `activeTab`).
   - Import asks once for the sites of imported flows with auto-run on. Deleting a URL releases
     its permission when no other flow needs it. Existing users keep working (migration).

   *Done: `5f3c3be` (1.5.50).* One dynamic content script "autorun" (same files and order as the old
   static one) whose matches are the sites with an enabled flow and a granted permission
   (`autorunSites` in records-data.js, `autorunPlan` in the worker); re-synced on install/update,
   startup, permission changes, sync storage changes and every write from the pages. A site wanted at the
   last sync and not anymore gets `chrome.permissions.remove`. The update from 1.5.49 gives back
   `*://*/*` once (unless a `*` flow needs it); a notice in the popup and the records page lists the sites
   with Auto-run on but no access, with one button for all (and Not now). If the popup closes while
   Chrome asks, the worker turns the flow on once the grant arrives. Wildcard keys map to match patterns
   where Chrome has one (`*` scheme, `*.domain`, `*` host); other `*` hosts can't get auto-run.

   *Reversed (1.6.5): access to every site is required again* (`host_permissions` `*://*/*`), so nobody has to
   allow each site. Auto-run stays off by default and its script is still registered only for the sites of
   flows with Auto-run on. Nothing is given back anymore: not on the update from 1.5.49, nor when a site's
   last flow is deleted. The switch's request and the notice stay for who limits the access in Chrome.
   Cost: Chrome turns the extension off on the update until the user accepts, and the install warns about
   all websites.

3. **Record button in a darker red** (theme color, distinct from `danger`). *Done in Part 1 (step 7):
   the `record` color in `theme.ts`, used by the Record button.*

## Ideas (not scheduled)

- **Flows across several pages and sites:** one flow whose steps continue after a navigation,
  with the service worker keeping the run state and a single toast that carries over from page
  to page. Today each page runs its own flows, and chaining works through auto-run on each site.
