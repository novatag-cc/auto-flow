// What the classic scripts publish on globalThis / window and nothing declares where TypeScript
// can see it. The functions of records-data.js and match.js need no entry: they are script-level
// declarations, global to the type checker already.

interface AutoFlowStore {
    get(keys?: string | string[] | null): Promise<Records>
    set(obj: RecordsPatch): Promise<void>
    /** Extension pages only: the records from the store writes go to, for a key decision; throws
     * rather than fall back to this profile's storage while sharing is wanted (store.js readFrom). */
    readForVault?(): Promise<Records>
    /** Extension pages only: the local app's file, before this profile shares. */
    readShared?(): Promise<Records>
    /** Extension pages only: the local app answers. */
    ping?(): Promise<unknown>
    /** Extension pages only: calls onChange when the shared file changes while the page is open
     * (not on this page's own saves). Once per page. */
    watch?(onChange: () => void): void
    /** Content scripts only: one queued edit of a flow's steps in the service worker. */
    editSteps?(target: FlowTarget, edit: StepEdit): Promise<{ count: number }>
}

/** The on-page bar shared by the player and the recorder (overlay.js). */
interface AutoFlowBar {
    bar: HTMLElement
    set(text: string): void
    setTip(text: string): void
    /** locked: the pause button stays as it is (the run is waiting on the user). */
    setPaused(paused: boolean, locked?: boolean): void
    close(): void
    done(text: string): void
}

declare var store: AutoFlowStore
/** i18n.js: the translations' lookup (dictionaries added by messages.js or the pages' lib/i18n.ts). */
declare var autoFlowI18n: {
    add(code: string, dict: Record<string, unknown>): void
    use(code: string | undefined): void
    languages(): { code: string; name: string; dir: "ltr" | "rtl" }[]
    dir(): "ltr" | "rtl"
    t(key: string, params?: Record<string, unknown>): string
    pick(uiLanguage: string | undefined, available: string[]): string
    resolve(stored: unknown, uiLanguage: string | undefined): string
    readonly lang: string
}
declare var autoFlowSelector: { count(selector: string): number; unique(selector: string): boolean; query(selector: string): Element | null; selectorFor(el: Element): string }
/** overlay.js: the on-page toast, bar and step rows shared by the player, the recorder and the picker. */
declare var autoFlowOverlay: {
    COLORS: Record<string, string>
    LIST: { row: number; visible: number; font: string }
    reducedMotion(): boolean
    t(key: string, params?: Record<string, unknown>): string
    clock(ms: number): string
    toast(text: string, ms?: number): HTMLElement
    svgIcon(name: "pause" | "play" | "close"): SVGSVGElement
    iconButton(name: "pause" | "play" | "close", label: string, onClick: () => void): HTMLButtonElement
    textButton(text: string, css: string, onClick: () => void, once?: boolean): HTMLButtonElement
    stepRow(text: string, ms: number, mark?: string): { line: HTMLElement; mark: HTMLElement | null; text: HTMLElement; time: HTMLElement }
    bar(text: string, onStop: () => void, onPause?: () => void): AutoFlowBar
}
declare var autoFlowRun: (steps: RunStep[], options?: { maxAttempts?: number; manual?: boolean; which?: PlayWhich; settings?: Partial<Settings>; onStep?: (ran: number) => void }) => Promise<"done" | "stopped" | "fix" | PlayFailure>
declare var autoFlowStop: (() => void) | undefined

interface Window {
    __autoFlowPlaying?: boolean
    __autoFlowRecording?: boolean
    __autoFlowPicking?: boolean
    __autoFlowPickTarget?: PickTarget
    __autoFlowRecordTarget?: RecordTarget
}

/** The service worker's script loader (WebWorker lib, which can't be mixed with DOM here). */
declare function importScripts(...urls: string[]): void

/** Stylesheets the UI imports for Vite to bundle. */
declare module "*.css"
