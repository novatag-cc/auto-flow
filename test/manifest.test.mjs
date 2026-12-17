// Every file the extension loads by path exists: the ones in manifest.json, the ones injected
// with executeScript({files: [...]}), the auto-run content script the worker registers (AUTORUN_JS)
// and the service worker's importScripts. A moved or renamed
// script otherwise only fails in Chrome. npm run package also checks the zip it just made
// (CHECK_PACKAGE=1; skipped otherwise, since a later build makes an old zip stale). Usage: node --test test/manifest.test.mjs
import {test} from "node:test"
import {execFileSync} from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import assert from "node:assert/strict"

const root = path.join(import.meta.dirname, "..")
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"))
const exists = file => fs.existsSync(path.join(root, file.split("?")[0]))

// The files of the auto-run content script, which the service worker registers per granted site.
function autorunFiles() {
    const worker = fs.readFileSync(path.join(root, "src/service_worker.js"), "utf8")
    return [...worker.match(/const AUTORUN_JS = \[([^\]]*)\]/)[1].matchAll(/"([^"]+)"/g)].map(m => m[1])
}

// The popup's and the side panel's page, set by the service worker.
const POPUP_PAGES = [...new Set(fs.readFileSync(path.join(root, "src/service_worker.js"), "utf8").match(/ui\/options\.html\?\w+/g))]
test("the toolbar icon opens the side panel unless the worker sets the popup", () => {
    assert.equal(manifest.action.default_popup, undefined)
    assert.ok(manifest.permissions.includes("sidePanel"))
    assert.deepEqual(POPUP_PAGES.sort(), ["ui/options.html?panel", "ui/options.html?popup"])
    assert.ok(!manifest.permissions.includes("tabs"))
})

// The paths the extension loads, relative to its root.
function referencedFiles() {
    const files = [
        manifest.options_page,
        ...POPUP_PAGES,
        manifest.background.service_worker,
        ...Object.values(manifest.icons),
        ...autorunFiles(),
    ]
    const sources = fs.readdirSync(path.join(root, "src"), {recursive: true})
        .filter(f => /\.(js|jsx|mjs|ts|tsx)$/.test(f)).map(f => path.join("src", f))
    for (const file of sources) {
        const text = fs.readFileSync(path.join(root, file), "utf8")
        for (const [, list] of text.matchAll(/files:\s*\[([^\]]*)\]/g))
            files.push(...[...list.matchAll(/"([^"]+)"/g)].map(m => m[1]))
        // importScripts paths are relative to the worker's folder.
        for (const [, list] of text.matchAll(/importScripts\(([^)]*)\)/g))
            files.push(...[...list.matchAll(/"([^"]+)"/g)].map(m => path.join(path.dirname(file), m[1])))
    }
    return [...new Set(files)]
}

test("every file the manifest and the scripts load exists", () => {
    const files = referencedFiles()
    assert.ok(files.includes("src/picker.js") && files.includes("src/recorder.js"), "found the executeScript lists")
    assert.ok(files.includes("src/store.js"), "found the importScripts list")
    // ui/ is the build output (npm run build); the package check makes sure it is in the zip.
    assert.deepEqual(files.filter(f => !f.startsWith("ui/") && !exists(f)), [])
})

// Each page script reads globals its helpers set, so every way it gets into a page (the content
// scripts, Play on a tab without them, Target, Record) must load those helpers before it.
const NEEDS = {
    "src/overlay.js": ["src/i18n.js"],                                             // autoFlowI18n
    "src/messages.js": ["src/i18n.js"],                                            // autoFlowI18n.add
    "src/script.js": ["src/records-data.js", "src/messages.js", "src/overlay.js", "src/selector.js"], // defaultSettings, texts, the bar, count
    "src/recorder.js": ["src/store.js", "src/messages.js", "src/overlay.js", "src/selector.js"],      // editSteps, texts, the bar, selectorFor
    "src/picker.js": ["src/store.js", "src/messages.js", "src/overlay.js", "src/selector.js"],        // editSteps, texts, the toast, selectorFor
}
test("the page scripts always come after the helpers they use", () => {
    const lists = [autorunFiles()]
    for (const file of fs.readdirSync(path.join(root, "src"), {recursive: true}).filter(f => /\.(js|jsx|ts|tsx)$/.test(f))) {
        const text = fs.readFileSync(path.join(root, "src", file), "utf8")
        for (const [, list] of text.matchAll(/files:\s*\[([^\]]*)\]/g)) lists.push([...list.matchAll(/"([^"]+)"/g)].map(m => m[1]))
    }
    const using = script => lists.filter(list => list.includes(script))
    assert.equal(using("src/script.js").length, 3, "found the auto-run content script, Play and autoFlowPlay")
    assert.deepEqual(autorunFiles(), ["src/match.js", "src/records-data.js", "src/store.js", "src/i18n.js", "src/messages.js", "src/overlay.js", "src/selector.js", "src/script.js", "src/autorun.js"])
    assert.equal(using("src/recorder.js").length, 2, "found Record, and the worker bringing it back")
    assert.equal(using("src/picker.js").length, 1, "found Target")
    for (const [script, helpers] of Object.entries(NEEDS))
        for (const list of using(script))
            for (const helper of helpers)
                assert.ok(list.includes(helper) && list.indexOf(helper) < list.indexOf(script), `${helper} before ${script}: ${list.join(", ")}`)
})

test("access to every site, required; no static content script", () => {
    assert.ok(manifest.permissions.includes("activeTab"))
    assert.ok(manifest.permissions.includes("debugger"), "Chrome doesn't allow it as an optional one")
    assert.deepEqual(manifest.host_permissions, ["*://*/*"])
    assert.equal(manifest.content_scripts, undefined)
    assert.equal(manifest.optional_host_permissions, undefined)
})

const zip = path.join(root, "auto-flow.zip")
test("the package holds what the extension loads and nothing else", {skip: !process.env.CHECK_PACKAGE && "run by npm run package"}, () => {
    const listed = execFileSync("unzip", ["-Z1", zip], {encoding: "utf8"}).split("\n").filter(f => f && !f.endsWith("/"))
    const missing = referencedFiles().map(f => f.split("?")[0]).filter(f => !listed.includes(f))
    assert.deepEqual(missing, [])
    const built = fs.readdirSync(path.join(root, "ui"), {recursive: true})
        .map(f => path.join("ui", f)).filter(f => fs.statSync(path.join(root, f)).isFile())
    assert.deepEqual(built.filter(f => !listed.includes(f)), [], "the whole built UI")
    const allowed = /^(manifest\.json|ui\/.+|images\/icon-(16|48|128)\.png|src\/[^/]+\.js|_locales\/\w+\/messages\.json)$/
    assert.deepEqual(listed.filter(f => !allowed.test(f)), [], "no sources, tests or docs")
})
