// The messages between the extension's parts. Global declarations, like model.d.ts.

/** A content script's storage request (store.js), answered with StoreReply. */
type StoreRequest =
    | { op: "get"; keys?: string | string[] | null }        // data: Records
    | { op: "set"; obj: RecordsPatch }                      // data: undefined
    | { op: "edit-steps"; target: FlowTarget; edit: StepEdit } // data: {count}, the flow's steps after it

/** Content script -> service worker (chrome.runtime.sendMessage). */
type ToWorker =
    | ({ type: "store" } & StoreRequest)
    | { type: "play-started"; which: PlayWhich }                           // script.js, recorder.js, picker.js
    | { type: "play-ended"; which?: "pick" }                                               // the same
    | { type: "fix-step"; fix: Omit<FixRequest, "at" | "tabId"> }                    // answers {opened: boolean}
    | { type: "autorun" }                                                  // autorun.js; answers AutorunReply
    | { type: "autorun-changed" }                                          // extension pages, after a write
    | { type: "lock-state"; lock: LockState }                              // extension pages, after reading the keys state

/** Service worker -> the open side panels. records-changed: read the records again. panel-refresh:
 * look at the tab again (its icon was clicked, or a step waits to be fixed); the tab's panel answers true. */
type ToPanel = { type: "records-changed" } | { type: "panel-refresh"; tabId: number }

/** The page's auto-run: decrypted steps of its enabled, unlocked flows (empty while paused). */
type AutorunReply = { steps: RunStep[]; maxAttempts?: number; settings?: Partial<Settings> }

type StoreReply<T> = { data: T } | { error: string }

/** Extension -> native host (com.autoflow.rules), see native/host.mjs. */
type HostRequest = { op: "ping" } | { op: "watch" } | { op: "get" } | { op: "set"; data: RecordsPatch } | { op: "merge"; data: Records }
type HostReply = { ok: true; data: Records | { version: 1 } | { watching: true }; exists?: boolean } | { ok: false; error: string }
/** The host -> a watching page's port, after {op: "watch"}: the shared file changed. */
type HostChange = { changed: true }
