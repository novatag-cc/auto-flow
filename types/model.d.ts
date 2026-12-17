// The records and settings model, shared by the TS/TSX UI and the JSDoc-checked classic scripts.
// Global declarations (no import/export), so a "// @ts-check" script can name them in JSDoc.
// What is stored is read permissively (Stored*: every shape ever written, see records-data.js);
// what the code works with after normalize/migrate/listFlows is the strict shape (Step, Flow).

/** Origin + path, no query or hash, no trailing slash; may contain "*" as a wildcard (match.js). */
type PageKey = string
/** "0" for a flow migrated from pre-1.3 records, else crypto.randomUUID(). */
type FlowId = string

type StepAction = "click" | "fill" | "redirect"
/** A step as the code uses it (normalize()). delay: ms after the previous step (the first: after page load). */
// A redirect's selector is the address it opens (redirectUrl); target: in a new tab, not the same one.
interface Step { action: StepAction; selector: string; value: string; delay: number; target?: "blank" }
/** A step as it may be stored: a bare selector (oldest records), or an object missing the later fields. */
type StoredStep = string | { selector: string; action?: StepAction; value?: string; delay?: number; target?: "blank" }

/** A saved flow: its page and its id there. */
interface FlowRef { url: PageKey; id: FlowId }
/** next: the flow of another page it continues in, which may be gone (linkedFlow in records-data.js). */
interface StoredFlow { name?: string; steps?: StoredStep[]; created?: number; disabled?: boolean; next?: FlowRef }
type StoredPage = Record<FlowId, StoredFlow>

/** The stored records (store.get()). Every key may be missing; autos and disabled are pre-1.3. */
interface Records {
    flows?: Record<PageKey, StoredPage>
    /** By attemptsKey (a flow's own), or by site origin (saved before 1.6.9; see flowAttempts). */
    maxAttempts?: Record<string, number>
    autos?: Record<PageKey, StoredStep[]>
    disabled?: Record<PageKey, boolean>
    /** A verifier for each key a fill value is sealed with ("enc:v2:<keyId>:…", vault.js), by key id. */
    keys?: Record<string, Verifier>
    /** Before 1.5.62: the one key of the records (values "enc:v1:…"); read as keys (upgradeKeys), null once moved. */
    vault?: Vault | null
}
/** The synced half of a key (vault.js): enough to check a key, not to decrypt. */
interface Verifier { salt: string; iterations: number; check: string }
/** The pre-1.5.62 single key's verifier. */
interface Vault extends Verifier { v: 1 }
/** chrome.storage.local "vaultKey": this profile's key: its id and verifier, the raw key (base64) and
 * code, the 8-character key itself or, with kind "passphrase", the user's own passphrase (shown in
 * Settings). Never synced. id, iterations and check are missing in an entry from before 1.5.62 (the
 * service worker adds them). */
/** What is locked in a profile (lockState in vault.js): the flows sealed with keys it doesn't hold,
 * whether it needs a key of its own, and the ids of the keys it misses, sorted. */
interface LockState { lockedFlows: number; needsKey: boolean; missing: string[] }
interface VaultKeyEntry { id?: string; salt: string; iterations?: number; check?: string; key: string; code: string; kind?: "passphrase" }
/** Records after migrate(): flows always there, the pre-1.3 keys emptied. */
interface MigratedRecords extends Records { flows: Record<PageKey, StoredPage>; autos: {}; disabled: {} }
/** What a transform returns for store.set: whole top-level keys. */
type RecordsPatch = Partial<Records>

/** One flow as listFlows() gives it: steps normalized, next only while that flow is there. */
interface Flow { url: PageKey; id: FlowId; name: string; steps: Step[]; disabled: boolean; created: number; next?: FlowRef }
/** Where a run's step is saved, so a failed step can bring the side panel to it. */
interface StepSource { url: PageKey; id: FlowId; index: number }
/** A step handed to the runner (autorunSteps(), a card's Play). */
interface RunStep extends Step { source?: StepSource }

/** The flow the picker and the recorder write to, enough to recreate it if it was deleted meanwhile. */
interface FlowTarget { url: PageKey; id: FlowId; name: string; created: number; disabled: boolean }
/** One change to a flow's steps (editSteps in records-data.js). */
interface StepEdit { clear?: boolean; step?: Step; mergeFill?: boolean; at?: number; was?: string }
/** window.__autoFlowPickTarget: the row being picked; index -1 for a new or unfinished row. */
interface PickTarget extends Step { flow: FlowTarget; index: number; language?: string }
/** window.__autoFlowRecordTarget. firstDelay: the first recorded step's delay; clear: start the flow over. steps: only from
 * the worker, after a reload: the ones recorded so far, without values. */
interface RecordTarget { flow: FlowTarget; firstDelay?: number; clear?: boolean; language?: string; steps?: Pick<Step, "action" | "selector" | "delay">[] }
/** What brings a recording back after a load. from: the flow it came from, when it made this one on the way. */
interface Recording { flow: FlowTarget; language?: string; from?: FlowTarget }
/** What makes a run go on after a load, never a step's value. flows: the ones on this page, in order. last: the last
 * step that acted. page: where the flow goes on when that isn't its own address: after a redirect, null until it is there.
 * counts: how many times each flow started, by attemptsKey. linked: it went through a link. id and hosts: started
 * through the debug port, and where that one may play. */
interface Run {
    by: "play" | "auto" | "agent"
    flows: FlowRef[]
    last?: StepSource
    page?: PageKey | null
    counts: Record<string, number>
    linked?: boolean
    id?: string
    hosts?: string[]
}
/** What is at work in a tab (session storage, kept by the service worker). recording and run: what a load doesn't end. */
interface PlayingEntry { which: PlayWhich; recording?: Recording; run?: Run }
/** What an editor's Save writes (applyEditor in records-data.js). */
interface EditorValues {
    name: string; steps: Step[]; enabled: boolean; created: number
    maxAttempts?: number | null
}

/** The Settings page's defaults (chrome.storage.local "settings"). */
interface Settings {
    defaultDelay: number // ms, a new step's delay
    maxAttempts: number  // attempts in a row (attemptsTracker), unless the flow sets its own
    stepTimeout: number  // seconds a step waits for its element
    language?: string    // the UI's language, a src/i18n/<code>.json; set by the worker on install or update
}

/** The Play that started a manual run: "all", or "<url>\n<flowId>" for one flow; or the tool at work there, "record" or "pick". */
type PlayWhich = string
/** autoFlowRun's options (script.js). flows: what it needs to know of the steps' flows. done: how many steps ran before the
 * load it goes on after. counts: Run.counts. next: with no steps, the page it waits for. */
interface RunOptions {
    which?: PlayWhich; manual?: boolean; settings?: Partial<Settings>; flows?: RunFlows; done?: number; counts?: Record<string, number>; next?: PageKey
    attempts?: AttemptsTracker; onStep?: (ran: number) => void; applies?: (step: RunStep) => boolean
}
/** A failed step of a run started with onStep (script.js). */
interface PlayFailure { end: "failed"; step: number; reason: string }
/** How a run started by autoFlowPlay (service_worker.js) ended; ran of total steps. */
interface PlayResult { end: string; ran?: number; total?: number; step?: number; reason?: string }
/** A step as autoFlowList (service_worker.js) tells it: never its value. hasValue: fills only. matches (-1: not a valid
 * selector) and tag (of the one match): only when the page could be asked. */
interface StepInfo { action: StepAction; selector: string; delay: number; target?: "blank"; hasValue?: boolean; matches?: number; tag?: string | null }
/** A flow as autoFlowList tells it. steps: how many. */
interface FlowInfo {
    id: FlowId; name: string; steps: number; locked: boolean
    url: PageKey; autorun: boolean; maxAttempts: number; details: StepInfo[]
}
/** A failed step's "Open flow to fix" (chrome.storage.local "fixStep"). */
interface FixRequest extends StepSource { field: "selector" | "value"; message: string; at: number; /** The tab it was played in. */ tabId: number }
/** {site}: All records showing only that origin's URLs (the side panel's "See all on this site"). */
type RecordsAction = "export" | "import" | "records" | "settings" | "help" | "about" | { site: string }
type HostStatus = "ok" | "missing" | "denied"

/** chrome.storage.local, per profile. */
interface LocalStorage {
    /** What the toolbar icon opens ("panel" unless set). */
    openIn?: "panel" | "popup"
    autoSave?: boolean; pausedAll?: boolean; settings?: Partial<Settings>
    migratedToShared?: boolean; fixStep?: FixRequest; vaultKey?: VaultKeyEntry
    /** Keys this profile held before its current one (raw, base64, by key id), only to open values still sealed with them. */
    oldKeys?: Record<string, string>
    /** Why this profile's first merge into the shared file was refused (store.js readFrom); shown in Settings. */
    sharingError?: string
    /** That refusal is the shared file using another key: Settings asks for it. */
    sharingNeedsKey?: boolean
    /** The lock situation (lockSignature in vault.js) the "Enter the encryption key" dialog was last
     * closed on: it opens on its own again only for another one. true before 1.5.95 (it had opened once). */
    keyPromptDismissed?: string | boolean
    /** The sites with saved flows at the service worker's last sync; its change tells SiteAccessNotice to look again. */
    autorunSites?: string[]
    /** Sites the "Allow access to these sites" notice was closed for (Not now). */
    autorunDismissed?: string[]
}
/** chrome.storage.session. */
interface SessionStorage {
    recordsAction?: RecordsAction
    /** A flow's Auto-run switch waiting on Chrome's site access prompt (see the worker). */
    pendingAutorun?: { url: PageKey; id: FlowId; pattern: string; at: number }
    /** When the service worker last read the lock state for the toolbar icon's badge (ms). */
    badgeReadAt?: number
    [playing: `playing:${number}`]: PlayingEntry
    /** Flow starts of the tab's last run that went elsewhere, for the loop limit (seriesIn in the worker). */
    [series: `series:${number}`]: AttemptsMark
}

/** Auto-run's attempts in a row, left by a document whose flow made it navigate; at: when (ms). counts: by attemptsKey. */
interface AttemptsMark { at: number; counts: Record<string, number> }
/** records-data.js: attemptsTracker. */
interface AttemptsTracker {
    count(key: string): number
    acted(key: string, first: boolean, at: number): void
    reset(key: string): void
    navigated(byUser: boolean, at: number): AttemptsMark | null
}
