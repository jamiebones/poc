# DeVault — Hybrid Key Management POC

> **A production-grade, fully client-side cryptographic key management proof-of-concept for a decentralised Arweave media storage platform.**

[![Tech Stack](https://img.shields.io/badge/stack-React%2019%20%2B%20Vite%20%2B%20TypeScript-violet)](#)
[![Crypto](https://img.shields.io/badge/crypto-Argon2id%20%2B%20AES--GCM--256%20%2B%20Shamir%20SSS-blue)](#)
[![Storage](https://img.shields.io/badge/storage-IndexedDB%20(encrypted)-green)](#)
[![License](https://img.shields.io/badge/license-MIT-lightgrey)](#license)

---

## Table of Contents

1. [Overview](#overview)
2. [Features](#features)
3. [Quick Start](#quick-start)
4. [Architecture Overview](#architecture-overview)
5. [Cryptographic Primitives](#cryptographic-primitives)
6. [Recovery Paths](#recovery-paths)
7. [Demo Walkthrough](#demo-walkthrough)
8. [Project Structure](#project-structure)
9. [Key Dependencies](#key-dependencies)
10. [Security Audit Notes](#security-audit-notes)
11. [Production Next Steps](#production-next-steps)
12. [License](#license)

---

## Overview

DeVault is a browser-native, zero-trust key management system designed for a decentralised media storage platform built on top of [Arweave](https://arweave.org). It demonstrates how to manage end-to-end encryption keys entirely client-side — no server ever sees a passphrase, vault key, or unencrypted file in plaintext.

The POC covers the full lifecycle of a cryptographic vault:

- **Vault creation** — Argon2id key stretching from a user passphrase into a protection key that seals a randomly generated vault key.
- **Per-file encryption** — Every file receives a unique sub-key derived from the vault key via HKDF-SHA256, then encrypted with AES-GCM-256.
- **Two independent recovery paths** — Platform recovery (email OTP) and Social recovery (Shamir's Secret Sharing with configurable guardians), both independently and simultaneously selectable.
- **Passphrase change without re-encryption** — Because all files are sealed under a random vault key (not the passphrase directly), rotating the passphrase only re-wraps the small vault key blob.
- **Fully encrypted persistence** — Every byte that touches IndexedDB is already AES-GCM ciphertext; nothing sensitive exists in plaintext storage at any point.

---

## Features

| Feature | Detail |
|---|---|
| Vault creation | Argon2id (64 MiB, 2 iterations) + AES-GCM-256-wrapped random VaultKey |
| Per-file sub-keys | `K_i = HKDF-SHA256(VaultKey, fileId ‖ chunkIndex)` |
| AES-GCM-256 encryption | 96-bit random IV per encryption, 128-bit GCM auth tag |
| Platform recovery | VaultKey wrapped under `HKDF(email ‖ pepper)`, recovered via email OTP |
| Social recovery | Shamir 3-of-5 secret sharing of the VaultKey |
| Both recovery paths | Platform and Social can be active simultaneously |
| Passphrase rotation | Old passphrase verified → VaultKey re-wrapped under new Argon2id key |
| Guardian management | Add/remove guardians; vault is re-split on every change |
| Recovery method switching | Switch between Platform/Social/Both without touching file ciphertext |
| Vault verification canary | `AES-GCM(VK, "DEVAULT_OK_v1")` lets unlock fail fast on wrong passphrase |
| Encrypted file library | Browse, preview, and delete files; ciphertext blob always visible |
| Vault reset | Full IndexedDB wipe with `RESET` confirmation guard |

---

## Quick Start

### Prerequisites

- **Node.js 18+**
- A modern browser with [Web Crypto API](https://caniuse.com/cryptography) support (Chrome, Firefox, Safari, Edge)

### Installation & Running

```bash
# Clone / enter the project directory
cd key-management-poc

# Install dependencies
npm install

# Start the development server
npm run dev
```

Open **http://localhost:5173** in your browser.

### Other Scripts

```bash
# Type-check without emitting output
npm run type-check

# Production build
npm run build

# Preview the production build locally
npm run preview
```

---

## Architecture Overview

```
Passphrase
    │
    ▼  Argon2id (time=2, mem=64 MiB, p=1, salt=16 B random)
    │
PassphraseKey (PK) ◄──────── ephemeral, never stored
    │
    │  AES-GCM-256 seal
    ▼
lockedVaultKey ──────────────► IndexedDB (encrypted blob)
    │  (seals the VaultKey VK)
    │
VaultKey (VK) ◄─────────────── ephemeral: lives in React ref only for the session
    │
    ├──► AES-GCM-256(VK, "DEVAULT_OK_v1") → verificationBlob (IndexedDB)
    │
    │  HKDF-SHA256 per file
    ▼
K_i = HKDF(VK, fileId ‖ chunkIndex) ──► AES-GCM-256 ──► ciphertext → IndexedDB / Arweave
```

### Key Hierarchy

```
┌─────────────────────────────────────────────────────────────────────┐
│  vaultKey (VK) — 256-bit CSPRNG bytes, NEVER stored in plaintext   │
│     ↑                                                               │
│  Sealed (AES-GCM) under one or more protection keys:               │
│    • passphraseKey (PK) = Argon2id(passphrase, salt)               │
│    • platformRecoveryKey  = HKDF(email ‖ serverPepper)             │
│    • Shamir 3-of-5 shares → distributed to guardians               │
│                                                                     │
│  Per-file sub-keys: K_i = HKDF-SHA256(VK, fileId ‖ chunkIndex)    │
└─────────────────────────────────────────────────────────────────────┘
```

### State Machine

```
 uninitialized  ──(createVault)──►  locked  ──(unlockVault)──►  unlocked
                                      ▲                              │
                                      └──────(lockVault)─────────────┘
       ▲                                                             │
       └──────────────────────(resetVault)─────────────────────────-┘
```

The `vaultKey` exists only in the `useKeyManagement` hook's React `ref` while the vault is in the `unlocked` state. It is never serialised, never written to IndexedDB, and is cleared on `lockVault()` or page reload.

---

## Cryptographic Primitives

### 1. Passphrase Key Derivation — Argon2id

```
PK = Argon2id(passphrase, salt, time=2, mem=64 MiB, p=1, outLen=32)
```

- Salt is a freshly generated 16-byte CSPRNG value stored in `VaultConfig.saltHex`.
- Parameters follow [RFC 9106 §4](https://www.rfc-editor.org/rfc/rfc9106#section-4) minimum interactive hardness.
- Runs in the browser via `hash-wasm` (Argon2 reference implementation compiled to WASM).
- Computation takes ~1–3 seconds on modern hardware — a deliberate brute-force throttle.

### 2. Vault Key — Generation and Sealing

```
VK  = crypto.getRandomValues(32 bytes)   // generated once at vault creation
PK  = Argon2id(passphrase, salt)         // derived, never stored
lockedVaultKey = AES-GCM-256(key=PK, plaintext=hex(VK), iv=random 12 B)
```

- `VK` is permanent for the lifetime of the vault. Changing passphrase only re-wraps `VK`.
- A verification canary `AES-GCM(VK, "DEVAULT_OK_v1")` is stored and checked on every unlock to reject incorrect passphrases without touching any file ciphertext.

### 3. Per-File Sub-Key Derivation — HKDF-SHA256

```
K_i = HKDF-SHA256(IKM=VK, salt=∅, info=UTF8(fileId) ‖ uint32BE(chunkIndex))
```

- An empty HKDF salt is safe because `VK` is already uniformly random.
- `fileId` (UUID v4) and `chunkIndex` in the `info` field guarantee domain separation — no two files ever share a key.
- Sub-key is derived via `crypto.subtle.deriveKey` as a non-extractable `CryptoKey`.

### 4. File Encryption — AES-GCM-256

```
iv         = crypto.getRandomValues(12 bytes)   // fresh per operation
ciphertext = AES-GCM-256(key=K_i, plaintext, iv, tagLen=128)
```

- Stored as an `EncryptedBlob { ciphertext, iv, tag }` — all base64-encoded.
- The GCM authentication tag guarantees both confidentiality and integrity; tampering with any byte causes decryption to fail.

---

## Recovery Paths

| Path | Mechanism | Storage (POC) | Storage (Prod) | Identity Proof |
|---|---|---|---|----|
| **Platform** | `VK` wrapped under `HKDF(email ‖ pepper)` | IndexedDB | Server-side blob + server-side pepper | Email OTP |
| **Social** | Shamir 3-of-5 split of `VK` bytes | IndexedDB (shares visible) | Each guardian holds only their share | ≥ 3-of-5 guardian cooperation |
| **Both** | Both paths enabled simultaneously | — | — | Either path independently |

### Platform Recovery Flow

```
[User]  POST /api/recovery/initiate  {email}
[Server] generates OTP → sends email → stores session
[User]  POST /api/recovery/verify    {email, otp}
[Server] verifies OTP → returns wrapped-key blob
[User]  platformRecoveryKey = HKDF(email ‖ pepper)
        VK  = AES-GCM-decrypt(platformRecoveryKey, blob)
        newPK = Argon2id(newPassphrase, freshSalt)
        lockedVaultKey = AES-GCM(newPK, VK)
        → vault unlocked under new passphrase
```

> In the POC, steps 1–3 are simulated with a `setTimeout` delay and the hardcoded OTP `847261`. The pepper is embedded in `crypto.ts` solely for the self-contained demo.

### Social Recovery (Shamir SSS) Flow

```
[Setup]    VK → Shamir.split(VK, total=5, threshold=3)
           → 5 shares distributed to guardians (email / encrypted storage)

[Recovery] User collects ≥ 3 shares from guardians (out-of-band)
           VK = Shamir.combine([share_a, share_b, share_c])
           newPK = Argon2id(newPassphrase, freshSalt)
           lockedVaultKey = AES-GCM(newPK, VK)
           → vault unlocked under new passphrase
```

> Shamir's scheme provides **information-theoretic security** — any combination of fewer than the threshold shares reveals exactly zero bits about `VK`.

---

## Demo Walkthrough

### 1. Create a Vault

1. Open **http://localhost:5173** — you land on the **Setup** screen.
2. Enter an email (e.g. `alice@example.com`) and a passphrase (a 12-word phrase works well).
3. Choose a **Recovery Method**:
   - **Platform** — simple email recovery (default, best for a quick demo)
   - **Social** — requires ≥ 3 guardians with names and emails
   - **Both** — enables both paths simultaneously
4. Click **Create Vault**.
5. Argon2id runs for ~1–3 seconds; you land on the **Upload** tab once complete.

### 2. Encrypt a File

1. Go to **Upload**.
2. Click one of the sample buttons (`vacation_metadata.json`, `secret_note.txt`, `media_manifest.json`) to load preset demo content, or type your own.
3. Click **Encrypt & Store**.
4. The result panel shows:
   - The 96-bit random IV (one-time nonce)
   - The base64-encoded ciphertext
   - The 128-bit GCM authentication tag
   - An immediate decryption round-trip verification confirming the plaintext is recoverable.

### 3. Browse Encrypted Files

1. Go to **Library**.
2. Click the eye icon to decrypt and preview any file in plaintext.
3. Expand **"View encrypted blob"** to inspect the raw AES-GCM components (`iv`, `ciphertext`, `tag`).
4. Use the trash icon to permanently delete a file from IndexedDB.

### 4. Test Platform Recovery

1. Click **Lock** in the header (simulates closing the browser session).
2. Click **Forgot passphrase? Platform recovery** below the unlock form.
3. Enter the email used during vault setup.
4. Click **Send Recovery Email** — a simulated OTP email delay plays out.
5. Click the eye icon to reveal the hardcoded demo OTP: **`847261`**, then enter it.
6. Enter and confirm a new passphrase and click **Recover & Unlock Vault**.
7. The vault reopens — all previously encrypted files are still accessible and decryptable.

### 5. Test Social Recovery (Shamir SSS)

> Vault must have been created with **Social** or **Both** recovery. If it was created as Platform-only, go to **Settings → Switch Recovery Method → Social** first.

1. Go to the **Social** tab → **Guardian Management**.
2. Add at least 3 guardians (name + email for each).
3. Reveal and copy each guardian's share hex (click the eye icon, then the copy icon).
4. Lock the vault (click **Lock** in the header).
5. Click **Social recovery** on the locked screen.
6. In **Step 1**, load the available guardian share table and click **Use ↓** to paste shares into input slots, or paste the hex strings manually.
7. Confirm at least 3 slots are filled.
8. Set a new passphrase and click **Reconstruct & Recover**.
9. The vault reopens — all files are intact and decryptable.

### 6. Settings

From the **Settings** tab you can:

- **View vault metadata** — registration email, creation date, current recovery method, salt preview.
- **Switch recovery method** — change between Platform / Social / Both without touching any file ciphertext.
- **Change passphrase** — enter the current passphrase and a new one; Argon2id re-runs and the vault key is re-wrapped.
- **Reset vault** — type `RESET` in the confirmation input to permanently wipe all IndexedDB data.

---

## Reproducing Both Recovery Paths End-to-End

```
Step A: Create vault
        Email:      test@example.com
        Passphrase: "correct horse battery staple sample phrase test"
        Recovery:   Both
        Guardians:  Alice (alice@a.com), Bob (bob@b.com), Carol (carol@c.com)

Step B: Encrypt 2+ files via the Upload tab

Step C: Platform Recovery Test
        Lock the vault
        Forgot Passphrase → email: test@example.com
        OTP: 847261
        New passphrase: "my new secure platform passphrase"
        Verify files are still decryptable in Library

Step D: Reset the vault (Settings → Reset → type RESET)

Step E: Re-create with the same settings (Step A)

Step F: Social Recovery Test
        Guardian Management → add 3 guardians → copy all 3 share hex values
        Lock the vault
        Social Recovery → paste 3 shares into slots
        New passphrase: "social recovery new passphrase test"
        Verify files are still decryptable in Library
```

---

## Project Structure

```
src/
├── types/
│   └── index.ts              — Shared TypeScript types (VaultConfig, EncryptedBlob,
│                               Guardian, VaultState, EncryptedFile, RecoveryMethod …)
├── lib/
│   ├── crypto.ts             — All cryptographic primitives:
│   │                           Argon2id, AES-GCM-256, HKDF-SHA256,
│   │                           Shamir SSS wrappers, platform recovery key derivation,
│   │                           vault key lock/unlock/verify, zeroize helper
│   ├── db.ts                 — IndexedDB persistence layer
│   │                           (vault config store + encrypted files store)
│   └── utils.ts              — UI helpers (cn, formatBytes, formatDate, truncateKey)
├── hooks/
│   └── useKeyManagement.ts   — Central vault state machine + public React hook API:
│                               createVault, unlockVault, lockVault, encryptAndStoreFile,
│                               decryptFile, platformRecovery, addGuardian,
│                               removeGuardian, shamirRecovery, switchRecoveryMethod,
│                               updatePassphrase, resetVault
└── components/
    ├── KeyDerivation.tsx     — Setup (create vault) and Unlock screens
    ├── EncryptionDemo.tsx    — Upload & encrypt a file, show blob components
    ├── Library.tsx           — Encrypted file list, decrypt preview, delete
    ├── PlatformRecovery.tsx  — 3-step email OTP platform recovery flow
    ├── ShamirRecovery.tsx    — Shamir share collection + vault reconstruction
    ├── GuardianManager.tsx   — Add / remove / reveal / copy guardians
    └── Settings.tsx          — Vault metadata, passphrase change, method switch, reset
App.tsx                       — Tab navigation shell + toast notification system
```

---

## Key Dependencies

| Package | Version | Purpose | Security Note |
|---|---|---|---|
| `hash-wasm` | ^4.11 | Argon2id in WebAssembly | Wraps the audited Argon2 reference C implementation |
| `shamirs-secret-sharing` | ^2.0 | Shamir's Secret Sharing | Uses `crypto.getRandomValues`; zero external deps |
| `uuid` | ^11 | Random file IDs (UUID v4) | Uses `crypto.getRandomValues` internally |
| `react` | ^19 | UI framework | — |
| `vite` | ^6 | Build tool / dev server | — |
| `vite-plugin-node-polyfills` | ^0.26 | Node polyfills for browser | Required by `shamirs-secret-sharing` |
| `lucide-react` | ^0.468 | Icon set | No security implications |
| `tailwindcss` | ^3 | Utility-first styling | No security implications |
| `clsx` + `tailwind-merge` | — | Class name utilities | No security implications |

> No analytics, telemetry, or external network requests are made by the application. All crypto runs in the browser.

---

## Security Audit Notes

### What this POC does correctly

- **Argon2id** with 64 MiB memory hardness and 2 time iterations per RFC 9106 §4 — each brute-force guess costs ~1–3 seconds and 64 MiB of attacker RAM.
- **AES-GCM-256** with a freshly generated 96-bit nonce **per encryption call** — no nonce reuse is possible.
- **HKDF-SHA256** per-file sub-key derivation with `fileId + chunkIndex` as domain separator — every file/chunk gets a cryptographically independent key.
- **GCM authentication tag** (128-bit) provides ciphertext integrity and authenticity — bit-flipping attacks are rejected at decryption.
- **Vault key is random** — passphrase changes (or recovery) only re-wrap the small VK blob; no file ciphertext needs re-encryption.
- **Verification canary blob** — wrong passphrase is detected via a constant-time AES-GCM failure before any file decryption is attempted.
- **Shamir information-theoretic security** — any combination of shares strictly below the threshold reveals exactly zero bits about `VK`.
- **All crypto runs client-side** — no passphrase, vault key, or plaintext file ever leaves the browser.
- **IndexedDB contains only ciphertext** — an attacker who can read the database obtains no useful plaintext.

### What this POC does NOT do (production gaps)

| Gap | Production Fix |
|---|---|
| Platform pepper is embedded in client JavaScript | Pepper must live server-side; server derives and applies the recovery key |
| OCT is hardcoded (`847261`) and not rate-limited | Real time-limited OTP sent via email; rate-limited + CSRF-protected endpoint |
| Shamir shares stored in IndexedDB (vault owner has all shares) | Shares encrypted to each guardian's public key and delivered by email; never stored where the vault owner can access them |
| `vaultKey` stored in a mutable React `ref` (JS heap) | Store as a non-extractable `CryptoKey` via `crypto.subtle` to limit extraction surface |
| No reliable memory zeroing of key bytes | JS lacks guaranteed memory zeroing; use a hardware enclave or TEE in production |
| Argon2id runs on the main browser thread | Move to a dedicated Web Worker (`src/workers/argon2.worker.ts`) to prevent UI jank |
| No guardian share rotation workflow | Add re-split + re-deliver flow triggered by guardian removal or breach disclosure |
| No multi-device vault sync | Store encrypted vault config record on Arweave; per-device re-wrapping on first unlock |
| No CSRF / auth tokens on recovery endpoints | Add server-side session management and CSRF tokens for all recovery API calls |

### Threat Model

| Threat | Mitigation |
|---|---|
| Attacker reads all of IndexedDB | All stored values are AES-GCM-256 ciphertext — useless without `VK` |
| Brute-force passphrase offline | Argon2id 64 MiB memory — each guess takes ~1–3 s and 64 MiB of RAM at minimum |
| Guardian collusion (< threshold) | Shamir information-theoretic bound — sub-threshold coalition learns zero bits |
| Platform pepper disclosure | In production, pepper is server-side and never shipped to the client |
| Recovery MitM | OTP delivered over TLS + email; time-limited and rate-limited |
| Memory dump of running browser | `VK` exists in JS heap during session; non-extractable `CryptoKey` reduces surface |
| Supply-chain compromise of crypto deps | Only `hash-wasm` and `shamirs-secret-sharing` touch key material; both are audited |
| Wrong passphrase amplified decryption | Canary blob forces an AES-GCM authentication failure on first check; no file ciphertext is touched |

---

## Production Next Steps

1. **Backend API** — Replace simulated recovery with real server endpoints:
   - `POST /api/recovery/initiate` — validate email, send time-limited OTP
   - `POST /api/recovery/verify` — verify OTP, issue short-lived session token
   - `GET /api/recovery/wrapped-key` — return the user's wrapped VK blob (session-authenticated)
   - Store the platform pepper and wrapped VK blob server-side; never in client code

2. **Arweave integration** — Upload `EncryptedBlob` payloads to Arweave via `arweave-js`. Store only the Arweave transaction ID in IndexedDB. Bundle encrypted vault config on Arweave for multi-device support.

3. **Web Worker for Argon2** — Move `derivePassphraseKey()` to `src/workers/argon2.worker.ts` so the 1–3 s computation never blocks the UI thread.

4. **Non-extractable WebCrypto keys** — Re-implement `vaultKey` storage as a non-extractable `CryptoKey` object (`crypto.subtle.importKey(..., extractable=false, ...)`) to prevent direct memory reads of key bytes.

5. **Guardian share delivery** — Implement a guardian portal or encrypted email delivery (e.g. NaCl box / RSA-OAEP to each guardian's public key) so shares are never written to vault-owner-controlled storage after setup.

6. **Multi-device support** — Sync the encrypted `VaultConfig` record to Arweave; add a per-device re-wrapping mechanism so any device can unlock the vault after registering.

7. **Key rotation** — Add a periodic re-split + re-delivery of Shamir shares (e.g. triggered annually or on guardian change) and a VK rotation path (re-encrypt all files under a new VK).

8. **Rate limiting and audit logging** — Add server-side rate limiting on recovery endpoints and an audit trail of recovery attempts.

---

## License

MIT — see [LICENSE](LICENSE). This project is a proof-of-concept for educational and architectural validation purposes.

> **⚠️ DISCLAIMER:** This POC contains intentional simplifications — a client-side platform pepper, hardcoded OTP, and Shamir shares stored in IndexedDB — that would constitute security vulnerabilities in a production system. Review the Security Audit Notes and Production Gaps table carefully before building on or deploying any variant of this system.

