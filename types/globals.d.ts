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
/** The playing step's outline on the page (marker in overlay.js). */
interface AutoFlowMarker {
    show(find: () => Element | null): void
    fade(): void
    clear(): void
    hover(find: (() => Element | null) | null, scroll?: boolean): void
    close(): void
}
interface AutoFlowBar {
    bar: HTMLElement
    mark: AutoFlowMarker
    /** Outlines a step's element while its row is under the mouse; null: no more. */
    hover(find: (() => Element | null) | null): void
    set(text: string): void
    setTip(text: string): void
    /** locked: the pause button stays as it is (the run is waiting on the user). */
    setPaused(paused: boolean, locked?: boolean): void
    /** Lets a step's real click through; own: whether a mouse event is that click's. null: no more. */
    pass(own: ((e: MouseEvent) => boolean) | null): void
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
declare var autoFlowSelector: { count(selector: string): number; unique(selector: string): boolean; query(selector: string): Element | null; selectorFor(el: Element): string; eventTarget(e: Event): Element; controlFor(el: Element, action: string, path?: EventTarget[]): { el: Element; found: boolean }; nameOf(el: Element): string }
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
    stepText(action: string, n: number, selector: string): (string | HTMLElement)[]
    stepRow(text: string | (string | HTMLElement)[], ms: number, mark?: string): { line: HTMLElement; mark: HTMLElement | null; text: HTMLElement; time: HTMLElement }
    outline(): { box: HTMLElement; to(el: Element | null): void }
    nameTag(): { to(el: Element | null, text?: string): void }
    scrollToView(el: Element, popupWidth?: number, popupHeight?: number): void
    pointIn(el: Element): { x: number; y: number } | null
    marker(): AutoFlowMarker
    bar(text: string, onStop: () => void, onPause?: (() => void) | null): AutoFlowBar
}
/** left: it goes on in another document, or tab. */
declare var autoFlowRun: ((steps: RunStep[], options?: RunOptions) => Promise<"done" | "stopped" | "fix" | "left" | PlayFailure>) & { follows?: true }
/** autorun.js: the page's own, for a run that goes on in it. */
declare var autoFlowAttempts: AttemptsTracker | undefined
/** script.js, for autorun.js. own: whether a mouse event is a step's real click; last: such a click is the page's last input. */
declare var autoFlowClick: { own(e: Event): boolean; last: boolean } | undefined
declare var autoFlowStop: (() => void) | undefined

interface Window {
    __autoFlowPlaying?: boolean
    /** Ends the Esc listener of a run whose player waits for the page to load. */
    __autoFlowEsc?: AbortController
    __autoFlowRecording?: boolean
    __autoFlowPicking?: boolean
    __autoFlowPickTarget?: PickTarget
    __autoFlowRecordTarget?: RecordTarget
}

/** The service worker's script loader (WebWorker lib, which can't be mixed with DOM here). */
declare function importScripts(...urls: string[]): void

/** Stylesheets the UI imports for Vite to bundle. */
declare module "*.css"
