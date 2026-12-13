// The native host installer's pure parts, planned for each OS from any OS: user-data-dirs, the
// host manifest, reg.exe arguments, unpacked extension IDs and the uninstall plan. Nothing here
// touches the real Chrome folders or the registry; discovery reads a temp dir. Usage: node --test test/install.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import assert from "node:assert/strict"
import {
    discoverIds, extensionIdForPath, hostManifest, installPlan, parseArgs, recordsFile, uninstallPlan, userDataDirs,
} from "../native/install.mjs"

const ID = "abcdefghijklmnopabcdefghijklmnop"
const linux = {platform: "linux", home: "/home/me", env: {}, nativeDir: "/home/me/auto-flow/native"}
const mac = {platform: "darwin", home: "/Users/me", env: {}, nativeDir: "/Users/me/auto-flow/native"}
const win = {
    platform: "win32", home: "C:\\Users\\me", env: {LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local"},
    nativeDir: "C:\\Users\\me\\auto-flow\\native",
}

test("user-data-dirs per OS", () => {
    assert.deepEqual(userDataDirs(linux), ["/home/me/.config/google-chrome", "/home/me/.config/chromium"])
    assert.deepEqual(userDataDirs(mac), [
        "/Users/me/Library/Application Support/Google/Chrome", "/Users/me/Library/Application Support/Chromium",
    ])
    assert.deepEqual(userDataDirs(win), [
        "C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\User Data", "C:\\Users\\me\\AppData\\Local\\Chromium\\User Data",
    ])
    // Without LOCALAPPDATA it falls back to the usual place under the profile folder.
    assert.equal(userDataDirs({...win, env: {}})[0], "C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\User Data")
})

test("host manifest", () => {
    assert.deepEqual(hostManifest("/x/host.sh", [ID]), {
        name: "com.autoflow.rules",
        description: "Auto Flow shared rules",
        path: "/x/host.sh",
        type: "stdio",
        allowed_origins: [`chrome-extension://${ID}/`],
    })
})

test("install plan on Linux and macOS writes a manifest into each existing user-data-dir", () => {
    for (const os of [linux, mac]) {
        const [chrome, chromium] = userDataDirs(os)
        const plan = installPlan({...os, ids: [ID], extraDirs: ["/extra"], nodePath: "/usr/bin/node", existing: d => d !== chromium})
        assert.deepEqual(plan.files.map(f => f.path), [
            `${os.nativeDir}/node-path`,
            `${chrome}/NativeMessagingHosts/com.autoflow.rules.json`,
            "/extra/NativeMessagingHosts/com.autoflow.rules.json",
        ])
        assert.equal(plan.files[0].content, "/usr/bin/node\n")
        const manifest = JSON.parse(plan.files[1].content)
        assert.equal(manifest.path, `${os.nativeDir}/host.sh`)
        assert.deepEqual(manifest.allowed_origins, [`chrome-extension://${ID}/`])
        assert.deepEqual(plan.skipped, [chromium])
        assert.deepEqual(plan.registry, [])
    }
})

test("install plan on Windows: host.bat, manifest in native/ and the exact reg.exe arguments", () => {
    const node = "C:\\Program Files\\nodejs\\node.exe"
    const plan = installPlan({...win, ids: [ID], nodePath: node, existing: () => false})
    const bat = "C:\\Users\\me\\auto-flow\\native\\host.bat"
    const manifestPath = "C:\\Users\\me\\auto-flow\\native\\com.autoflow.rules.json"
    assert.deepEqual(plan.files.map(f => f.path), ["C:\\Users\\me\\auto-flow\\native\\node-path", bat, manifestPath])
    assert.equal(plan.files[1].content, `@echo off\r\n"${node}" "%~dp0host.mjs" %*\r\n`)
    assert.equal(JSON.parse(plan.files[2].content).path, bat)
    assert.deepEqual(plan.registry, [
        ["add", "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.autoflow.rules", "/ve", "/t", "REG_SZ", "/d", manifestPath, "/f"],
        ["add", "HKCU\\Software\\Chromium\\NativeMessagingHosts\\com.autoflow.rules", "/ve", "/t", "REG_SZ", "/d", manifestPath, "/f"],
    ])
    assert.deepEqual(plan.skipped, [])
})

test("uninstall plan removes every manifest and registry key, never the records file", () => {
    assert.deepEqual(uninstallPlan({...linux, extraDirs: ["/extra"]}), {
        files: [
            "/home/me/.config/google-chrome/NativeMessagingHosts/com.autoflow.rules.json",
            "/home/me/.config/chromium/NativeMessagingHosts/com.autoflow.rules.json",
            "/extra/NativeMessagingHosts/com.autoflow.rules.json",
        ],
        registry: [],
    })
    assert.deepEqual(uninstallPlan(mac).files, [
        "/Users/me/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.autoflow.rules.json",
        "/Users/me/Library/Application Support/Chromium/NativeMessagingHosts/com.autoflow.rules.json",
    ])
    assert.deepEqual(uninstallPlan(win), {
        files: ["C:\\Users\\me\\auto-flow\\native\\com.autoflow.rules.json"],
        registry: [
            ["delete", "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.autoflow.rules", "/f"],
            ["delete", "HKCU\\Software\\Chromium\\NativeMessagingHosts\\com.autoflow.rules", "/f"],
        ],
    })
    assert.equal(recordsFile("linux", "/home/me"), "/home/me/.config/auto-flow/rules.json")
    assert.equal(recordsFile("win32", "C:\\Users\\me"), "C:\\Users\\me\\.config\\auto-flow\\rules.json")
})

test("extension ID derived from the unpacked folder's path", () => {
    // Same as the old install.sh: printf '%s' /home/user/auto-flow | sha256sum | cut -c1-32 | tr '0-9a-f' 'a-p'
    assert.equal(extensionIdForPath("/home/user/auto-flow", "linux"), "alkahaoemcgkephihbnjcpmgepeceijj")
    assert.equal(extensionIdForPath("/home/user/auto-flow", "darwin"), "alkahaoemcgkephihbnjcpmgepeceijj")
    // Windows hashes the UTF-16LE path with an upper-case drive letter (not checked on a real machine).
    assert.equal(extensionIdForPath("C:\\Users\\me\\auto-flow", "win32"), "odcepnfakldkpdmdklhfmncbaalobgcd")
    assert.equal(extensionIdForPath("c:\\Users\\me\\auto-flow", "win32"), "odcepnfakldkpdmdklhfmncbaalobgcd")
})

test("discovers unpacked IDs from profile preferences", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "auto-flow-install-test-"))
    try {
        const other = "pppppppppppppppppppppppppppppppp"
        const worktree = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
        fs.mkdirSync(path.join(dir, "Default"))
        fs.mkdirSync(path.join(dir, "Profile 1"))
        fs.writeFileSync(path.join(dir, "Default", "Preferences"), JSON.stringify({extensions: {settings: {
            [ID]: {path: "/mnt/storage/Workspace/auto-flow/"},
            [other]: {path: "/home/me/other-extension"},
        }}}))
        fs.writeFileSync(path.join(dir, "Profile 1", "Secure Preferences"), JSON.stringify({extensions: {settings: {
            [worktree]: {path: "/home/me/af-worktree"},
            "not-an-id": {path: "/home/me/auto-flow"},
        }}}))
        fs.writeFileSync(path.join(dir, "Profile 1", "Preferences"), "{broken json")
        assert.deepEqual(discoverIds([dir, path.join(dir, "missing")], "/home/me/af-worktree").sort(), [ID, worktree].sort())
    } finally {
        fs.rmSync(dir, {recursive: true, force: true})
    }
})

test("arguments", () => {
    assert.deepEqual(parseArgs(["--id", ID, "--dry-run", "--uninstall"]),
        {ids: [ID], extraDirs: [], uninstall: true, dryRun: true, help: false})
    assert.deepEqual(parseArgs(["/some/dir"]).extraDirs, ["/some/dir"])
    assert.throws(() => parseArgs(["--id", "nope"]), /32-letter/)
    assert.throws(() => parseArgs(["--id"]), /32-letter/)
    assert.throws(() => parseArgs(["--bogus"]), /unknown option/)
})
