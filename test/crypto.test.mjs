// Checks the encrypted export format (src/popup/lib/crypto.ts). Usage: node --test test/crypto.test.mjs
import {test} from "node:test"
import assert from "node:assert/strict"
import {encryptExport, decryptExport, MAX_IMPORT_BYTES} from "../src/popup/lib/crypto.ts"

const data = {flows: {"https://example.com/form": {"0": {name: "Form", created: 1, steps: [
    {action: "fill", selector: "#code", value: "hunter2", delay: 0},
]}}}, maxAttempts: {"https://example.com": 3}}
const FAST = 1000 // the real 600000 would make every case slow

test("round trip, with nothing readable outside the envelope", async () => {
    const file = await encryptExport(data, "correct horse", FAST)
    assert.equal(file.format, "auto-flow-export")
    assert.equal(file.version, 1)
    assert.equal(file.kdf.iterations, FAST)
    assert.ok(!JSON.stringify(file).includes("example.com") && !JSON.stringify(file).includes("hunter2"))
    assert.deepEqual(await decryptExport(JSON.parse(JSON.stringify(file)), "correct horse"), data)
})

test("defaults to 600000 iterations", async () => {
    assert.equal((await encryptExport({}, "p")).kdf.iterations, 600000)
})

test("wrong passphrase throws", async () => {
    const file = await encryptExport(data, "right", FAST)
    await assert.rejects(decryptExport(file, "wrong"), {message: "Wrong passphrase or damaged file"})
})

test("tampered ciphertext throws", async () => {
    const file = await encryptExport(data, "pw", FAST)
    const bytes = Buffer.from(file.data, "base64")
    bytes[0] ^= 1
    await assert.rejects(decryptExport({...file, data: bytes.toString("base64")}, "pw"), {message: "Wrong passphrase or damaged file"})
})

test("wrong format throws", async () => {
    const file = await encryptExport(data, "pw", FAST)
    await assert.rejects(decryptExport({...file, format: "other"}, "pw"), {message: "Not an Auto Flow export"})
    await assert.rejects(decryptExport({...file, version: 2}, "pw"), {message: "Not an Auto Flow export"})
    await assert.rejects(decryptExport(data, "pw"), {message: "Not an Auto Flow export"})
})

test("refuses files that would freeze the page", async () => {
    const file = await encryptExport(data, "pw", FAST)
    for (const iterations of [0, -1, 1.5, "1000", 5000001])
        await assert.rejects(decryptExport({...file, kdf: {...file.kdf, iterations}}, "pw"), {message: "Unsupported export settings"})
    await assert.rejects(decryptExport({...file, data: "A".repeat(MAX_IMPORT_BYTES + 1)}, "pw"), {message: "The file is too large"})
    assert.equal(MAX_IMPORT_BYTES, 5 * 1024 * 1024)
})
