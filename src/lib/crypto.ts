/**
 * lib/crypto.ts — All low-level cryptographic primitives for DeVault
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * THREAT MODEL & DESIGN PRINCIPLES
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * 1. KEY HIERARCHY
 *    ┌─────────────────────────────────────────────────────────────────────┐
 *    │  vaultKey (VK) — 256-bit random bytes, NEVER stored in plaintext   │
 *    │     ↑                                                               │
 *    │  Sealed (AES-GCM) under one or more protection keys:               │
 *    │     • passphraseKey (PK) = Argon2id(passphrase, salt)              │
 *    │     • platformRecoveryKey = HKDF(email ‖ serverPepper)             │
 *    │     • Shamir secret sharing → 3-of-5 guardian shares               │
 *    │                                                                     │
 *    │  Per-file sub-keys:  K_i = HKDF-SHA256(VK, fileId ‖ chunkIndex)   │
 *    └─────────────────────────────────────────────────────────────────────┘
 *
 * 2. WHAT STAYS CLIENT-SIDE ONLY
 *    • Raw passphrase — never transmitted
 *    • Argon2id computation — happens right here in the browser
 *    • vaultKey plaintext — ephemeral, in-memory only for the session
 *    • Shamir shares in plaintext — only during split/combine, then zeroed
 *
 * 3. WHAT COULD MOVE TO A SERVER (marked IN PRODUCTION)
 *    • The platform recovery key pepper — should live server-side
 *    • Wrapped-key blobs for platform recovery — server should store these
 *    • Guardian share delivery — server should email each guardian their share
 *
 * 4. WHAT IS SIMULATED IN THIS POC
 *    • Server identity verification before returning wrapped key blob
 *    • Email delivery of guardian shares
 *    • Secure memory zeroing (JS has no reliable way to zero memory)
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * SECURITY RULES: NEVER log, serialize, or transmit:
 *   • passphraseKey bytes
 *   • vaultKey bytes
 *   • Shamir share bytes in plaintext outside this module
 * ═══════════════════════════════════════════════════════════════════════════
 */

import { argon2id as hashWasmArgon2id } from 'hash-wasm';
import { split as sssplit, combine as sscombine } from 'shamirs-secret-sharing';
import type { EncryptedBlob } from '../types';

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

/** Argon2id parameters (RFC 9106 §4 minimum hardness for interactive logins). */
export const ARGON2_TIME_COST = 2;
export const ARGON2_MEMORY_COST_KIB = 65_536; // 64 MiB
export const ARGON2_PARALLELISM = 1;

export const VAULT_KEY_LENGTH_BYTES = 32; // 256 bits
export const AES_GCM_IV_LENGTH = 12;       // 96-bit nonce
export const AES_GCM_TAG_BITS = 128;
export const SALT_LENGTH_BYTES = 16;       // 128-bit Argon2 salt

export const SHAMIR_TOTAL_SHARES = 5;
export const SHAMIR_THRESHOLD = 3;

/**
 * Stored as the plaintext in the verification blob so we can confirm the
 * vault key is correct during unlock without decrypting any real user data.
 */
const VAULT_OK_TOKEN = 'DEVAULT_OK_v1';

/**
 * Platform pepper — a constant mixed into the platform recovery key derivation.
 * IN PRODUCTION: this value must be a secret known only to the server and
 * must be rotated on breach. It should NEVER appear in client-side code.
 * We include it here purely for the POC so the demo is self-contained.
 */
const PLATFORM_PEPPER = 'devault_platform_pepper_v1_2026_poc';

// ─────────────────────────────────────────────────────────────────────────────
// Utility helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Generates `length` cryptographically secure random bytes. */
export function randomBytes(length: number): Uint8Array {
    return crypto.getRandomValues(new Uint8Array(length));
}

export function bytesToHex(bytes: Uint8Array): string {
    return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

export function hexToBytes(hex: string): Uint8Array {
    if (hex.length % 2 !== 0) throw new Error('Invalid hex string');
    const arr = new Uint8Array(hex.length / 2);
    for (let i = 0; i < hex.length; i += 2) {
        arr[i / 2] = parseInt(hex.slice(i, i + 2), 16);
    }
    return arr;
}

export function bytesToBase64(bytes: Uint8Array): string {
    // Safe for all browsers — avoids spread overflow on large arrays
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
}

/** Generates a fresh 16-byte Argon2 salt. */
export function generateSalt(): Uint8Array {
    return randomBytes(SALT_LENGTH_BYTES);
}

// ─────────────────────────────────────────────────────────────────────────────
// Step 1 — Passphrase Key (PK) derivation via Argon2id
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Derives a 32-byte passphrase key (PK) from a user passphrase using Argon2id.
 *
 * This is the "K" referenced in the requirements.
 *
 * PRODUCTION TODO:
 *   Run this in a dedicated Web Worker (see src/workers/argon2.worker.ts
 *   scaffold) so the 300-800 ms computation never blocks the UI thread.
 *
 * @param passphrase — user-supplied secret (12+ words recommended)
 * @param salt       — per-user random 16-byte value stored with the vault
 * @returns 32-byte key bytes (Uint8Array)
 */
export async function derivePassphraseKey(
    passphrase: string,
    salt: Uint8Array,
): Promise<Uint8Array> {
    if (passphrase.trim().length < 8) {
        throw new Error('Passphrase must be at least 8 characters');
    }

    const hashHex = await hashWasmArgon2id({
        password: passphrase,
        salt,
        parallelism: ARGON2_PARALLELISM,
        iterations: ARGON2_TIME_COST,
        memorySize: ARGON2_MEMORY_COST_KIB,
        hashLength: VAULT_KEY_LENGTH_BYTES,
        outputType: 'hex',
    });

    return hexToBytes(hashHex);
}

// ─────────────────────────────────────────────────────────────────────────────
// Step 2 — Per-file sub-key derivation via HKDF-SHA256
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Derives a per-file encryption sub-key.
 *
 *   K_i = HKDF-SHA256(IKM=vaultKey, salt=∅, info=fileId ‖ chunkIndex)
 *
 * Using an empty HKDF salt is safe here because the vaultKey is already
 * sufficiently random (generated with crypto.getRandomValues). Adding the
 * fileId + chunkIndex in `info` ensures every file/chunk gets a unique key.
 *
 * @param vaultKeyBytes   32-byte master vault key (VK)
 * @param fileId          UUID v4 string identifying the file
 * @param chunkIndex      Chunk number (0 for non-chunked files)
 * @returns 32 bytes ready to use as an AES-GCM-256 key
 */
export async function deriveSubKey(
    vaultKeyBytes: Uint8Array,
    fileId: string,
    chunkIndex = 0,
): Promise<Uint8Array> {
    const enc = new TextEncoder();

    const hkdfKey = await crypto.subtle.importKey(
        'raw',
        new Uint8Array(vaultKeyBytes),
        { name: 'HKDF' },
        false, // not extractable
        ['deriveKey'],
    );

    // info = UTF-8(fileId) ‖ uint32(chunkIndex) big-endian
    const fileIdBytes = enc.encode(fileId);
    const chunkBytes = new Uint8Array(4);
    new DataView(chunkBytes.buffer).setUint32(0, chunkIndex, false);
    const info = new Uint8Array(fileIdBytes.length + 4);
    info.set(fileIdBytes, 0);
    info.set(chunkBytes, fileIdBytes.length);

    const subKey = await crypto.subtle.deriveKey(
        {
            name: 'HKDF',
            hash: 'SHA-256',
            salt: new Uint8Array(0), // intentionally empty — VK is already high-entropy
            info,
        },
        hkdfKey,
        { name: 'AES-GCM', length: 256 },
        true, // extractable so we can hand raw bytes to enqueue and encrypt
        ['encrypt', 'decrypt'],
    );

    const raw = await crypto.subtle.exportKey('raw', subKey);
    return new Uint8Array(raw);
}

// ─────────────────────────────────────────────────────────────────────────────
// AES-GCM-256 encryption / decryption
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Encrypts a UTF-8 string with AES-GCM-256.
 *
 * WebCrypto appends the 16-byte GCM authentication tag to the end of the
 * ciphertext buffer. We split it out into a separate `tag` field for
 * readability and to mirror what you'd store separately in a database.
 *
 * @param keyBytes  32-byte AES key
 * @param plaintext UTF-8 string to encrypt
 */
export async function encryptAESGCM(
    keyBytes: Uint8Array,
    plaintext: string,
): Promise<EncryptedBlob> {
    const iv = randomBytes(AES_GCM_IV_LENGTH);
    const enc = new TextEncoder();

    const aesKey = await crypto.subtle.importKey(
        'raw',
        new Uint8Array(keyBytes),
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt'],
    );

    const ciphertextWithTag = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: new Uint8Array(iv), tagLength: AES_GCM_TAG_BITS },
        aesKey,
        enc.encode(plaintext),
    );

    const ctArr = new Uint8Array(ciphertextWithTag);
    // WebCrypto places the tag at the END of the output buffer
    const tagOffset = ctArr.length - 16;
    const ciphertext = ctArr.slice(0, tagOffset);
    const tag = ctArr.slice(tagOffset);

    return {
        ciphertext: bytesToBase64(ciphertext),
        iv: bytesToBase64(iv),
        tag: bytesToBase64(tag),
    };
}

/**
 * Decrypts an AES-GCM-256 `EncryptedBlob` and returns the UTF-8 plaintext.
 *
 * Throws if the key is wrong or the ciphertext has been tampered with
 * (GCM authentication failure).
 */
export async function decryptAESGCM(
    keyBytes: Uint8Array,
    blob: EncryptedBlob,
): Promise<string> {
    const ciphertext = base64ToBytes(blob.ciphertext);
    const iv = base64ToBytes(blob.iv);
    const tag = base64ToBytes(blob.tag);

    // Reassemble ciphertext ‖ tag as WebCrypto expects
    const ctWithTag = new Uint8Array(ciphertext.length + tag.length);
    ctWithTag.set(ciphertext, 0);
    ctWithTag.set(tag, ciphertext.length);

    const aesKey = await crypto.subtle.importKey(
        'raw',
        new Uint8Array(keyBytes),
        { name: 'AES-GCM', length: 256 },
        false,
        ['decrypt'],
    );

    try {
        const plaintext = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: new Uint8Array(iv), tagLength: AES_GCM_TAG_BITS },
            aesKey,
            ctWithTag,
        );
        return new TextDecoder().decode(plaintext);
    } catch {
        // Do NOT leak details — just say "wrong key or tampered"
        throw new Error('Decryption failed: wrong key or ciphertext integrity check failed');
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Vault key wrapping (passphrase protection)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Seals the vault key under the passphrase key.
 * The VK is hex-encoded before encryption to guarantee a clean UTF-8 round-trip.
 */
export async function lockVaultKey(
    vaultKeyBytes: Uint8Array,
    passphraseKeyBytes: Uint8Array,
): Promise<EncryptedBlob> {
    return encryptAESGCM(passphraseKeyBytes, bytesToHex(vaultKeyBytes));
}

/**
 * Recovers the vault key from its passphrase-protected blob.
 * Throws if the passphrase key is wrong.
 */
export async function unlockVaultKey(
    lockedVault: EncryptedBlob,
    passphraseKeyBytes: Uint8Array,
): Promise<Uint8Array> {
    const vkHex = await decryptAESGCM(passphraseKeyBytes, lockedVault);
    return hexToBytes(vkHex);
}

// ─────────────────────────────────────────────────────────────────────────────
// Verification blob (proves VK is correct without decrypting user data)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Creates a small encrypted "canary" blob under VK.
 * Decrypting this on unlock proves the vault key is correct before we
 * attempt to decrypt any user media.
 */
export async function createVerificationBlob(
    vaultKeyBytes: Uint8Array,
): Promise<EncryptedBlob> {
    return encryptAESGCM(vaultKeyBytes, VAULT_OK_TOKEN);
}

/**
 * Verifies that `vaultKeyBytes` correctly decrypts the canary blob.
 * Returns `true` if the vault key is correct, `false` otherwise.
 */
export async function verifyVaultKey(
    vaultKeyBytes: Uint8Array,
    verificationBlob: EncryptedBlob,
): Promise<boolean> {
    try {
        const token = await decryptAESGCM(vaultKeyBytes, verificationBlob);
        return token === VAULT_OK_TOKEN;
    } catch {
        return false;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Platform-managed recovery
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Derives the platform recovery key for a given email address.
 *
 * IN PRODUCTION:
 *   • The `PLATFORM_PEPPER` is a server-side secret, not embedded here.
 *   • This function runs on the SERVER — the client never calls it.
 *   • Instead, the server derives this key and returns the decrypted VK
 *     (in a secure session) after verifying user identity via OTP/email link.
 *
 * POC SIMULATION:
 *   We derive the key client-side so the demo is entirely self-contained.
 */
async function derivePlatformRecoveryKey(email: string): Promise<Uint8Array> {
    const enc = new TextEncoder();

    // Mix email + pepper to form HKDF input key material
    const ikm = await crypto.subtle.importKey(
        'raw',
        enc.encode(email.toLowerCase().trim() + PLATFORM_PEPPER),
        { name: 'HKDF' },
        false,
        ['deriveKey'],
    );

    const recoveryKey = await crypto.subtle.deriveKey(
        {
            name: 'HKDF',
            hash: 'SHA-256',
            salt: enc.encode('devault-platform-recovery-salt-v1'),
            info: enc.encode('devault-platform-vault-key-protection'),
        },
        ikm,
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt'],
    );

    const raw = await crypto.subtle.exportKey('raw', recoveryKey);
    return new Uint8Array(raw);
}

/**
 * Wraps the vault key under the platform recovery key for storage.
 *
 * IN PRODUCTION: Call this on the server and store the result server-side,
 * returning only the wrapped blob after identity verification.
 */
export async function lockVaultKeyForPlatform(
    vaultKeyBytes: Uint8Array,
    email: string,
): Promise<EncryptedBlob> {
    const platformKey = await derivePlatformRecoveryKey(email);
    return encryptAESGCM(platformKey, bytesToHex(vaultKeyBytes));
}

/**
 * Recovers the vault key using the platform recovery path.
 *
 * IN PRODUCTION:
 *   The server executes this after confirming the user's identity (OTP /
 *   email magic link / security question) and returns the raw VK bytes over
 *   an authenticated, encrypted channel — NOT the wrapped blob.
 *   Here we simulate that by deriving the platform key client-side.
 *
 * @param platformLockedKey  EncryptedBlob stored during vault creation
 * @param email              User's email (must match setup email exactly)
 */
export async function unlockVaultKeyFromPlatform(
    platformLockedKey: EncryptedBlob,
    email: string,
): Promise<Uint8Array> {
    const platformKey = await derivePlatformRecoveryKey(email);
    const vkHex = await decryptAESGCM(platformKey, platformLockedKey);
    return hexToBytes(vkHex);
}

// ─────────────────────────────────────────────────────────────────────────────
// Shamir's Secret Sharing — via shamirs-secret-sharing (npm)
//
// shamirs-secret-sharing implements GF(2⁸) Shamir SSS with the same
// irreducible polynomial used by most audited implementations.
// The Buffer global is injected by vite-plugin-node-polyfills.
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Splits the vault key into `totalShares` Shamir shares where any
 * `threshold` of them can reconstruct it.
 *
 * IN PRODUCTION:
 *   • Each share should be encrypted to the guardian's public key
 *     (RSA-OAEP or X25519/ECIES) before delivery.
 *   • The vault owner must NOT retain individual shares after setup.
 *
 * @returns Array of Uint8Array shares
 */
export function splitVaultKey(
    vaultKeyBytes: Uint8Array,
    totalShares = SHAMIR_TOTAL_SHARES,
    threshold = SHAMIR_THRESHOLD,
): Uint8Array[] {
    if (threshold < 2) throw new Error('Threshold must be ≥ 2');
    if (threshold > totalShares) throw new Error('Threshold cannot exceed total shares');

    const bufferShares = sssplit(new Uint8Array(vaultKeyBytes) as Uint8Array<ArrayBuffer>, { shares: totalShares, threshold });
    return bufferShares.map((s) => new Uint8Array(s));
}

/**
 * Reconstructs the vault key from a threshold-satisfying set of shares.
 *
 * @param shares  Array of ≥ threshold Uint8Array shares
 * @throws if fewer than `threshold` shares provided or shares are invalid
 */
export function combineShares(shares: Uint8Array[]): Uint8Array {
    if (shares.length < SHAMIR_THRESHOLD) {
        throw new Error(
            `Not enough shares: need at least ${SHAMIR_THRESHOLD}, got ${shares.length}`,
        );
    }

    try {
        const recovered = sscombine(shares.map((s) => new Uint8Array(s) as Uint8Array<ArrayBuffer>));
        const result = new Uint8Array(recovered);
        if (result.length !== VAULT_KEY_LENGTH_BYTES) {
            throw new Error('Reconstructed key has unexpected length — shares may be corrupted');
        }
        return result;
    } catch (err) {
        if (err instanceof Error) throw err;
        throw new Error('Failed to reconstruct vault key: shares may be invalid or mismatched');
    }
}
// ─────────────────────────────────────────────────────────────────────────────
// Secure memory helpers (best-effort in JS — no perfect zeroing)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Best-effort memory zeroisation for sensitive Uint8Arrays.
 * JavaScript has no guaranteed memory model for this, but it at least
 * overwrites the buffer contents, reducing the window of exposure.
 */
export function zeroize(bytes: Uint8Array): void {
    bytes.fill(0);
}
