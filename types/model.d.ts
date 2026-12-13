// The records and settings model, shared by the TS/TSX UI and the JSDoc-checked classic scripts.
// Global declarations (no import/export), so a "// @ts-check" script can name them in JSDoc.
// What is stored is read permissively (Stored*: every shape ever written, see records-data.js);
// what the code works with after normalize/migrate/listFlows is the strict shape (Step, Flow).

/** Origin + path, no query or hash, no trailing slash; may contain "*" as a wildcard (match.js). */
type PageKey = string
/** "0" for a flow migrated from pre-1.3 records, else crypto.randomUUID(). */
type FlowId = string
/** A site's origin, the key of maxAttempts. */
type Origin = string

type StepAction = "click" | "fill"
/** A step as the code uses it (normalize()). delay: ms after the previous step (the first: after page load). */
interface Step { action: StepAction; selector: string; value: string; delay: number }
/** A step as it may be stored: a bare selector (oldest records), or an object missing the later fields. */
type StoredStep = string | { selector: string; action?: StepAction; value?: string; delay?: number }

interface StoredFlow { name?: string; steps?: StoredStep[]; created?: number; disabled?: boolean }
type StoredPage = Record<FlowId, StoredFlow>

/** The stored records (store.get()). Every key may be missing; autos and disabled are pre-1.3. */
interface Records {
    flows?: Record<PageKey, StoredPage>
    maxAttempts?: Record<Origin, number>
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

/** One flow as listFlows() gives it: steps normalized. */
interface Flow { url: PageKey; id: FlowId; name: string; steps: Step[]; disabled: boolean; created: number }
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
/** window.__autoFlowRecordTarget. firstDelay: the first recorded step's delay; clear: start the flow over. */
interface RecordTarget { flow: FlowTarget; firstDelay: number; clear?: boolean; language?: string }
/** What an editor's Save writes (applyEditor in records-data.js). */
interface EditorValues {
    name: string; steps: Step[]; enabled: boolean; created: number
    origin?: Origin | null; maxAttempts?: number | null
}

/** The Settings page's defaults (chrome.storage.local "settings"). */
interface Settings {
    defaultDelay: number // ms, a new step's delay
    maxAttempts: number  // runs in a row in one tab, unless the site sets its own
    stepTimeout: number  // seconds a step waits for its element
    language?: string    // the UI's language, a src/i18n/<code>.json; set by the worker on install or update
}

/** The Play that started a manual run: "all", or "<url>\n<flowId>" for one flow; or the tool at work there, "record" or "pick". */
type PlayWhich = string
/** A failed step of a run started with onStep (script.js). */
interface PlayFailure { end: "failed"; step: number; reason: string }
/** How a run started by autoFlowPlay (service_worker.js) ended; ran of total steps. */
interface PlayResult { end: string; ran?: number; total?: number; step?: number; reason?: string }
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
    /** The sites with saved flows at the service worker's last sync (before 1.5.68: only with Auto-run on),
     * whose access is given back once no flow is left there. */
    autorunSites?: string[]
    /** Sites the "Allow access to these sites" notice was closed for (Not now). */
    autorunDismissed?: string[]
    /** The update that took away the access to every site (up to 1.5.49) has run. */
    releasedAllSites?: boolean
}
/** chrome.storage.session. */
interface SessionStorage {
    recordsAction?: RecordsAction
    /** A flow's Auto-run switch waiting on Chrome's site access prompt (see the worker). */
    pendingAutorun?: { url: PageKey; id: FlowId; pattern: string; at: number }
    /** When the service worker last read the lock state for the toolbar icon's badge (ms). */
    badgeReadAt?: number
    [playing: `playing:${number}`]: { which: PlayWhich }
}
