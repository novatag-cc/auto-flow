// Whether the user asked the system for less motion: the UI then skips its slides and fades.
// Runs in the extension pages.
export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches
