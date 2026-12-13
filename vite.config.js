import {defineConfig} from "vite"
import react from "@vitejs/plugin-react"
import path from "node:path"

// The popup/options UI is built into ui/ inside the extension folder, which must
// stay the unpacked root (its path fixes the extension ID). manifest.json points at ui/options.html.
export default defineConfig({
    root: "src/popup",
    base: "./", // extension pages load assets relative to the page
    plugins: [react()],
    build: {
        outDir: "../../ui",
        emptyOutDir: true,
        // One bundle read from the extension's folder, never downloaded: its size costs nothing at load.
        chunkSizeWarningLimit: 1024,
        modulePreload: {polyfill: false}, // would be an inline script, which the extension CSP blocks
        rollupOptions: {input: path.resolve(import.meta.dirname, "src/popup/options.html")},
    },
})
