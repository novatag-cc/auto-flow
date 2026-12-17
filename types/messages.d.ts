// The messages between the extension's parts. Global declarations, like model.d.ts.

/** A content script's storage request (store.js), answered with StoreReply. */
type StoreRequest =
    | { op: "get"; keys?: string | string[] | null }        // data: Records
    | { op: "set"; obj: RecordsPatch }                      // data: undefined
    | { op: "edit-steps"; target: FlowTarget; edit: StepEdit } // data: {count}, the flow's steps after it

/** Content script -> service worker (chrome.runtime.sendMessage). */
type ToWorker =
    | ({ type: "store" } & StoreRequest)
    | { type: "play-started"; which: PlayWhich; recording?: Recording; flows?: FlowRef[]; url?: string } // script.js (flows: an auto-run's), recorder.js, picker.js
    | { type: "play-step"; source: StepSource }                            // script.js, right before the step acts
    | { type: "play-redirect"; source: StepSource; url: string }           // script.js; answers {ok}, {moved} or null
    | { type: "play-failed" } | { type: "play-arrived" }                   // script.js
    | { type: "tab-loading" }                                              // script.js; answers whether a page is on its way
    | { type: "play-ended"; which?: "pick" }                                               // the same
    | { type: "fix-step"; fix: Omit<FixRequest, "at" | "tabId"> }                    // answers {opened: boolean}
    | { type: "autorun" }                                                  // autorun.js; answers AutorunReply
    | { type: "autorun-changed" }                                          // extension pages, after a write
    | { type: "lock-state"; lock: LockState }                              // extension pages, after reading the keys state

/** A run's port to the service worker ("real-click"), script.js: attach before each click, then move and press
 * at a point of the viewport in the page's CSS pixels (the worker applies the page zoom). */
type ClickRequest = { id: number; op: "attach" } | { id: number; op: "move" | "press"; x: number; y: number }
/** fresh: this attach showed Chrome's notice. unsent: the press certainly didn't reach the page.
 * canceled: the user ended the debugging in Chrome's notice; the port closes after it. */
type ClickReply = { id: number; ok: true; fresh?: boolean } | { id: number; error: "refused"; unsent?: boolean } | { canceled: true }

/** Service worker -> the open side panels. records-changed: read the records again. panel-refresh:
 * look at the tab again (its icon was clicked, or a step waits to be fixed); the tab's panel answers true. notice: why its
 * recording or run ended, when the page can't show it. */
type ToPanel = { type: "records-changed" } | { type: "panel-refresh"; tabId: number } | { type: "notice"; tabId: number; text: string }

/** What a run knows of its flows, by attemptsKey: name, for the notice at the limit; maxAttempts missing: the Settings
 * default; next: the page of the flow it continues in. */
type RunFlows = Record<string, { name: string; maxAttempts?: number; next?: PageKey }>

/** The page's auto-run: decrypted steps of its enabled, unlocked flows (empty while paused). held: a recording or a
 * run goes on in the tab, so nothing starts; the steps only have their source. arriving: that run waits for this page. */
type AutorunReply = { steps: RunStep[]; flows?: RunFlows; settings?: Partial<Settings>; counts?: Record<string, number> }
    | { steps: Pick<RunStep, "source">[]; held: true; arriving?: boolean }

type StoreReply<T> = { data: T } | { error: string }

/** Extension -> native host (com.autoflow.rules), see native/host.mjs. */
type HostRequest = { op: "ping" } | { op: "watch" } | { op: "get" } | { op: "set"; data: RecordsPatch } | { op: "merge"; data: Records }
type HostReply = { ok: true; data: Records | { version: 1 } | { watching: true }; exists?: boolean } | { ok: false; error: string }
/** The host -> a watching page's port, after {op: "watch"}: the shared file changed. */
type HostChange = { changed: true }
