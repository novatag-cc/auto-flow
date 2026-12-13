// Encrypted export files (the records page's Export and Import; runs there and under node): the whole records object is encrypted with AES-GCM under a key
// derived from a passphrase (PBKDF2-SHA-256); only the envelope below is plaintext.
// WebCrypto only, so it runs in the extension and under node (test/crypto.test.mjs).
import {t} from "./i18n.ts"

const FORMAT = "auto-flow-export"
const VERSION = 1
// What an import agrees to process. Real exports are far smaller and use 600000 rounds; a
// huge file or a file asking for billions of PBKDF2 rounds would only freeze the page.
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024
const MAX_ITERATIONS = 5000000

/** What an export file holds: only this envelope is plaintext. */
export interface ExportFile {
    format: string
    version: number
    kdf: {name: string, hash: string, iterations: number, salt: string}
    cipher: {name: string, iv: string}
    data: string
}

const toBase64 = (bytes: Uint8Array) => {
    let s = ""
    for (const b of bytes) s += String.fromCharCode(b)
    return btoa(s)
}
const fromBase64 = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0))

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"])
    return crypto.subtle.deriveKey({name: "PBKDF2", hash: "SHA-256", salt, iterations}, base,
        {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"])
}

export async function encryptExport(data: unknown, passphrase: string, iterations = 600000): Promise<ExportFile> {
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const key = await deriveKey(passphrase, salt, iterations)
    const cipherText = await crypto.subtle.encrypt({name: "AES-GCM", iv}, key, new TextEncoder().encode(JSON.stringify(data)))
    return {
        format: FORMAT,
        version: VERSION,
        kdf: {name: "PBKDF2", hash: "SHA-256", iterations, salt: toBase64(salt)},
        cipher: {name: "AES-GCM", iv: toBase64(iv)},
        data: toBase64(new Uint8Array(cipherText)),
    }
}

/** The records in file; throws a message for the user when it can't. file: the parsed JSON, any shape. */
export async function decryptExport(file: any, passphrase: string): Promise<unknown> {
    if (file?.format !== FORMAT || file.version !== VERSION || file.kdf?.name !== "PBKDF2" || file.kdf.hash !== "SHA-256"
        || file.cipher?.name !== "AES-GCM" || typeof file.data !== "string") throw new Error(t("import.notExport"))
    const {iterations} = file.kdf
    if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) throw new Error(t("import.unsupported"))
    if (file.data.length > MAX_IMPORT_BYTES) throw new Error(t("import.tooLarge"))
    let plain: ArrayBuffer
    try {
        const key = await deriveKey(passphrase, fromBase64(file.kdf.salt), iterations)
        plain = await crypto.subtle.decrypt({name: "AES-GCM", iv: fromBase64(file.cipher.iv)}, key, fromBase64(file.data))
    } catch {
        throw new Error(t("import.wrongPassphrase"))
    }
    return JSON.parse(new TextDecoder().decode(plain))
}
