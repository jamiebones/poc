// ─────────────────────────────────────────────────────────────────────────────
// types/index.ts — Shared type definitions for the DeVault key-management POC
// ─────────────────────────────────────────────────────────────────────────────

// ── Recovery methods ─────────────────────────────────────────────────────────

/** Which recovery path the user has enabled for their vault. */
export type RecoveryMethod = 'platform' | 'social' | 'both';

// ── Encrypted data container ──────────────────────────────────────────────────

/**
 * A sealed AES-GCM-256 blob.
 * All three fields are base64-encoded.
 *
 *  ciphertext — encrypted payload (without the GHASH tag)
 *  iv         — 12-byte random IV (one-time nonce)
 *  tag        — 16-byte GCM authentication tag
 *
 * SECURITY: Never reuse the same (key, iv) pair. We generate a fresh IV on
 * every encrypt call.
 */
export interface EncryptedBlob {
    ciphertext: string;
    iv: string;
    tag: string;
}

// ── Guardian (Shamir participant) ─────────────────────────────────────────────

/**
 * Represents one guardian in a social-recovery scheme.
 *
 * shareHex is the raw Shamir share bytes stored as a hex string.
 *
 * PRODUCTION NOTE:
 *   In a real deployment this share would be encrypted to the guardian's
 *   public key (e.g. via NaCl box or RSA-OAEP) before storage and would
 *   never persist in plaintext. The guardian stores their share; the vault
 *   owner never has all shares in one place after setup is complete.
 */
export interface Guardian {
    index: number;       // 1-based Shamir share index
    name: string;
    email: string;
    shareHex: string;    // raw Shamir share bytes as hex (POC only — see above note)
}

// ── Vault metadata (persisted to IndexedDB) ───────────────────────────────────

/**
 * Everything stored in the "vault" object store.
 *
 * Key hierarchy:
 *   vaultKey (VK)       — random 32-byte permanent master key
 *   passphraseKey (PK)  — Argon2id(passphrase, salt) — ephemeral, derived
 *   lockedVaultKey      — AES-GCM(PK, hex(VK))  — stored, unlocked with PK
 *   platformLockedKey   — AES-GCM(platformKey, hex(VK)) — for platform recovery
 *   guardians[*].share  — Shamir.split(VK) — for social recovery
 *   verificationBlob    — AES-GCM(VK, VAULT_OK_TOKEN)  — proves VK is correct
 */
export interface VaultConfig {
    email: string;
    saltHex: string;                   // Argon2id salt (base64 would also work; we use hex)
    recoveryMethod: RecoveryMethod;
    lockedVaultKey: EncryptedBlob;     // VK wrapped under passphrase key
    platformLockedKey?: EncryptedBlob; // VK wrapped under platform recovery key
    guardians?: Guardian[];            // Shamir shares (platform-raw for POC)
    verificationBlob: EncryptedBlob;   // Constant "VAULT_OK_v1" encrypted under VK
    createdAt: number;
    updatedAt: number;
}

// ── Encrypted media file (persisted to IndexedDB) ─────────────────────────────

/**
 * A "file" in the user's vault.  Only the encrypted version leaves the CPU
 * registers.  The plaintext exists in memory only while the vault is unlocked
 * and the user explicitly requests decryption.
 */
export interface EncryptedFile {
    id: string;          // UUID v4 — also the HKDF info context for sub-key derivation
    name: string;
    mimeType: string;
    size: number;        // byte length of the original plaintext
    encryptedBlob: EncryptedBlob;
    createdAt: number;
}

// ── Vault lifecycle state ─────────────────────────────────────────────────────

export type VaultStatus = 'uninitialized' | 'locked' | 'unlocked';

export interface VaultState {
    status: VaultStatus;
    config: VaultConfig | null;
    /**
     * The live vault key for the current session.
     * Never persisted — cleared on page reload or manual lock.
     * SECURITY: In a production app, store this in a closure or WeakRef,
     *           not in plain React state, to limit exposure surface.
     */
    vaultKey: Uint8Array | null;
    files: EncryptedFile[];
}

// ── Navigation tabs ───────────────────────────────────────────────────────────

export type TabId =
    | 'setup'
    | 'unlock'
    | 'upload'
    | 'library'
    | 'platform-recovery'
    | 'shamir-recovery'
    | 'settings';

// ── Toast / status messages ───────────────────────────────────────────────────

export type StatusType = 'info' | 'success' | 'warning' | 'error';

export interface StatusMessage {
    id: string;
    type: StatusType;
    text: string;
    timestamp: number;
}
