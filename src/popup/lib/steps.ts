// A flow card's step rows: a saved step plus what the editor needs on screen. Pure, so the
// tests can run them (test/helpers.test.mjs).
import "../../records-data.js"

/** A step being edited. delay: "" while the field is empty; invalid: a field's error (true: just marked). */
export interface StepRow extends Omit<Step, "delay"> {
    id: number
    delay: number | string
    invalid: { selector?: string | true; value?: string | true }
}
export type StepField = "selector" | "value"

let nextId = 0
export const toRow = (step: Step): StepRow => ({id: ++nextId, ...step, delay: step.delay || "", invalid: {}})

// A row as stored: the value only matters when the step fills.
export function readRow(row: StepRow): Step {
    return {
        action: row.action,
        selector: row.selector,
        value: row.action === "fill" ? row.value : "",
        delay: Math.max(0, parseInt(String(row.delay), 10) || 0),
        ...(row.action === "redirect" && row.target ? {target: row.target} : {}),
    }
}

/** Whether a redirect's address is one it may open, on whatever page that is. */
export const isAddress = (text: string) => globalThis.redirectUrl(text, "https://example.com") !== null

// The fields a step still needs: always a selector (a redirect's is its address), and a value when it fills.
export function missingFields(row: StepRow): StepField[] {
    const fields: StepField[] = []
    if (!row.selector.trim() || row.action === "redirect" && !isAddress(row.selector)) fields.push("selector")
    if (row.action === "fill" && !row.value) fields.push("value")
    return fields
}

// Only complete steps are saved; an unfinished one stays on screen until it is.
export const isComplete = (row: StepRow) => !missingFields(row).length
