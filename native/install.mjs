// Registers the Auto Flow native messaging host with Chrome and Chromium on Linux, macOS and Windows.
// Usage: node native/install.mjs [--id <extension id>]... [--uninstall] [--dry-run] [user-data-dir...]
// Safe to run again. No dependencies: everything below is Node's standard library.
import {execFileSync} from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {fileURLToPath} from "node:url"

export const HOST_NAME = "com.autoflow.rules"
// The Chrome Web Store build, always allowed (unpacked copies are found on their own, --id adds others).
export const STORE_EXTENSION_ID = "ddhmbolfgfkpebgobjelgkdagnggjmap"
const REG_KEYS = [
    `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${HOST_NAME}`,
    `HKCU\\Software\\Chromium\\NativeMessagingHosts\\${HOST_NAME}`,
]
const ID_PATTERN = /^[a-p]{32}$/

// Paths are built with the target platform's rules, so the tests can plan for any OS from any OS.
const pathFor = platform => platform === "win32" ? path.win32 : path.posix

// The default Chrome and Chromium user-data-dirs. On Windows Chrome finds hosts through the registry,
// so these are only read to discover unpacked extension IDs; elsewhere the manifest goes inside them.
export function userDataDirs({platform, home, env = {}}) {
    const p = pathFor(platform)
    if (platform === "win32") {
        const local = env.LOCALAPPDATA || p.join(home, "AppData", "Local")
        return [p.join(local, "Google", "Chrome", "User Data"), p.join(local, "Chromium", "User Data")]
    }
    if (platform === "darwin") {
        const support = p.join(home, "Library", "Application Support")
        return [p.join(support, "Google", "Chrome"), p.join(support, "Chromium")]
    }
    return [p.join(home, ".config", "google-chrome"), p.join(home, ".config", "chromium")]
}

export function hostManifest(hostPath, ids) {
    return {
        name: HOST_NAME,
        description: "Auto Flow shared rules",
        path: hostPath,
        type: "stdio",
        allowed_origins: ids.map(id => `chrome-extension://${id}/`),
    }
}

// The ID Chrome gives an extension loaded unpacked from `dir`: sha256 of the path, first 32 hex
// digits, each digit 0-f mapped to a-p. Linux and macOS hash the UTF-8 path. On Windows Chrome
// upper-cases the drive letter and hashes the UTF-16LE path; that branch follows Chromium's
// id_util.cc but has not been checked against a real Windows install.
export function extensionIdForPath(dir, platform) {
    let bytes
    if (platform === "win32") {
        const normalized = /^[a-z]:/.test(dir) ? dir[0].toUpperCase() + dir.slice(1) : dir
        bytes = Buffer.from(normalized, "utf16le")
    } else {
        bytes = Buffer.from(dir, "utf8")
    }
    const hex = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 32)
    return [...hex].map(c => String.fromCharCode(97 + parseInt(c, 16))).join("")
}

// IDs of unpacked extensions loaded from this folder in any profile of the given user-data-dirs.
// The folder may have been loaded under another spelling (/mnt/storage vs /mnt/STORAGE), which gives
// a different ID, so this reads what the profiles actually use. Matches a path that ends in
// "auto-flow" (the usual clone) or equals `repoDir` (any other folder name, e.g. a worktree).
export function discoverIds(dirs, repoDir) {
    const repo = repoDir.replace(/[\\/]+$/, "").toLowerCase()
    const ids = []
    for (const dir of dirs) {
        let profiles
        try {
            profiles = fs.readdirSync(dir, {withFileTypes: true}).filter(e => e.isDirectory())
        } catch {
            continue
        }
        for (const profile of profiles) {
            for (const name of ["Preferences", "Secure Preferences"]) {
                let settings
                try {
                    settings = JSON.parse(fs.readFileSync(path.join(dir, profile.name, name), "utf8"))?.extensions?.settings
                } catch {
                    continue
                }
                for (const [id, entry] of Object.entries(settings || {})) {
                    const where = String(entry?.path || "").replace(/[\\/]+$/, "").toLowerCase()
                    if (ID_PATTERN.test(id) && (/[\\/]auto-flow$/.test(where) || where === repo)) ids.push(id)
                }
            }
        }
    }
    return ids
}

// Everything an install writes, as data. `existing(dir)` says whether a user-data-dir exists:
// a manifest is only written into a browser that is there (Linux/macOS).
export function installPlan({platform, home, env, nativeDir, ids, extraDirs = [], nodePath, existing = () => true}) {
    const p = pathFor(platform)
    const files = [{path: p.join(nativeDir, "node-path"), content: nodePath + "\n"}]
    const registry = []
    const skipped = []
    if (platform === "win32") {
        const bat = p.join(nativeDir, "host.bat")
        const manifestPath = p.join(nativeDir, `${HOST_NAME}.json`)
        // @echo off: anything the batch file echoed would land on stdout and break the protocol.
        files.push({path: bat, content: `@echo off\r\n"${nodePath}" "%~dp0host.mjs" %*\r\n`})
        files.push({path: manifestPath, content: JSON.stringify(hostManifest(bat, ids), null, 2) + "\n"})
        for (const key of REG_KEYS) registry.push(["add", key, "/ve", "/t", "REG_SZ", "/d", manifestPath, "/f"])
    } else {
        const manifest = JSON.stringify(hostManifest(p.join(nativeDir, "host.sh"), ids), null, 2) + "\n"
        for (const dir of [...userDataDirs({platform, home, env}), ...extraDirs]) {
            if (existing(dir)) files.push({path: p.join(dir, "NativeMessagingHosts", `${HOST_NAME}.json`), content: manifest})
            else skipped.push(dir)
        }
    }
    return {files, registry, skipped}
}

// Everything an uninstall removes: every manifest an install could write and the registry keys.
// The records file is left alone.
export function uninstallPlan({platform, home, env, nativeDir, extraDirs = []}) {
    const p = pathFor(platform)
    if (platform === "win32") {
        return {files: [p.join(nativeDir, `${HOST_NAME}.json`)], registry: REG_KEYS.map(key => ["delete", key, "/f"])}
    }
    const dirs = [...userDataDirs({platform, home, env}), ...extraDirs]
    return {files: dirs.map(dir => p.join(dir, "NativeMessagingHosts", `${HOST_NAME}.json`)), registry: []}
}

// Where native/host.mjs keeps the shared flows (it uses os.homedir() on every OS).
export const recordsFile = (platform, home) => pathFor(platform).join(home, ".config", "auto-flow", "rules.json")

export function parseArgs(argv) {
    const opts = {ids: [], extraDirs: [], uninstall: false, dryRun: false, help: false}
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]
        if (arg === "--id") {
            const id = argv[++i]
            if (!ID_PATTERN.test(id || "")) throw new Error(`--id needs a 32-letter extension ID (a-p), got: ${id ?? "nothing"}`)
            opts.ids.push(id)
        } else if (arg === "--uninstall") opts.uninstall = true
        else if (arg === "--dry-run") opts.dryRun = true
        else if (arg === "--help" || arg === "-h") opts.help = true
        else if (arg.startsWith("-")) throw new Error(`unknown option: ${arg}`)
        else opts.extraDirs.push(path.resolve(arg))
    }
    return opts
}

function main() {
    const opts = parseArgs(process.argv.slice(2))
    if (opts.help) {
        console.log("Usage: node native/install.mjs [--id <extension id>]... [--uninstall] [--dry-run] [user-data-dir...]")
        return
    }
    const platform = process.platform
    const home = os.homedir()
    const env = process.env
    const nativeDir = import.meta.dirname
    const repoDir = fs.realpathSync(path.dirname(nativeDir))
    const dry = opts.dryRun ? "[dry-run] " : ""
    const reg = args => {
        if (opts.dryRun) return console.log(`${dry}Would run: reg.exe ${args.join(" ")}`)
        try {
            execFileSync("reg.exe", args, {stdio: ["ignore", "ignore", "pipe"]})
        } catch (err) {
            // Deleting a key that is already gone is fine; anything else is a real failure.
            if (args[0] === "delete") return
            throw new Error(`reg.exe ${args.join(" ")} failed: ${err.stderr?.toString().trim() || err.message}`)
        }
    }

    if (opts.uninstall) {
        const plan = uninstallPlan({platform, home, env, nativeDir, extraDirs: opts.extraDirs})
        for (const file of plan.files) {
            const there = fs.existsSync(file)
            if (there && !opts.dryRun) fs.rmSync(file)
            console.log(`${dry}${!there ? "Not there" : opts.dryRun ? "Would remove" : "Removed"}: ${file}`)
        }
        for (const args of plan.registry) {
            reg(args)
            if (!opts.dryRun) console.log(`Removed registry key: ${args[1]}`)
        }
        console.log(`Your flows were left in ${recordsFile(platform, home)}; delete it yourself if you no longer need them.`)
        return
    }

    const ids = [...new Set([
        extensionIdForPath(repoDir, platform),
        ...opts.ids,
        ...(STORE_EXTENSION_ID ? [STORE_EXTENSION_ID] : []),
        ...discoverIds([...userDataDirs({platform, home, env}), ...opts.extraDirs], repoDir),
    ])].sort()
    const plan = installPlan({
        platform, home, env, nativeDir, ids, extraDirs: opts.extraDirs,
        nodePath: process.execPath, existing: dir => fs.existsSync(dir),
    })

    console.log("Extension IDs allowed:")
    for (const id of ids) console.log(`  ${id}`)
    for (const dir of plan.skipped) console.log(`Skipped (no such user-data-dir): ${dir}`)
    for (const file of plan.files) {
        if (!opts.dryRun) {
            fs.mkdirSync(path.dirname(file.path), {recursive: true})
            fs.writeFileSync(file.path, file.content)
        }
        const label = file.path.endsWith(`${HOST_NAME}.json`) ? "Registered" : "Wrote"
        console.log(`${dry}${opts.dryRun ? "Would write" : label}: ${file.path}`)
    }
    for (const args of plan.registry) {
        reg(args)
        if (!opts.dryRun) console.log(`Registered: ${args[1]} -> ${args[6]}`)
    }
    if (!opts.dryRun) console.log("Restart Chrome, then turn on Settings → Share flows between profiles in the extension.")
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        main()
    } catch (err) {
        console.error(`install: ${err.message}`)
        process.exit(1)
    }
}
