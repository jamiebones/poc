/**
 * hooks/useKeyManagement.ts
 *
 * Central React hook that owns all vault state and orchestrates the
 * cryptographic workflows.
 *
 * State machine:
 *   uninitialized  → (createVault)  → locked
 *   locked         → (unlockVault)  → unlocked
 *   unlocked       → (lockVault)    → locked
 *   any            → (resetVault)   → uninitialized
 *
 * SECURITY: `vaultKey` lives only in this hook's closure.  It is NEVER
 * serialised to localStorage, IndexedDB, or the network.  It is cleared on
 * explicit lock or page reload (React state is in-memory only).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';

import {
    derivePassphraseKey,
    deriveSubKey,
    encryptAESGCM,
    decryptAESGCM,
    lockVaultKey,
    unlockVaultKey,
    createVerificationBlob,
    verifyVaultKey,
    lockVaultKeyForPlatform,
    unlockVaultKeyFromPlatform,
    splitVaultKey,
    combineShares,
    generateSalt,
    randomBytes,
    bytesToHex,
    hexToBytes,
    zeroize,
} from '../lib/crypto';

import {
    loadVaultConfig,
    saveVaultConfig,
    loadFiles,
    saveFile,
    deleteFile,
    clearAllData,
} from '../lib/db';

import type {
    VaultConfig,
    EncryptedFile,
    VaultStatus,
    Guardian,
    RecoveryMethod,
    StatusMessage,
} from '../types';

// ─────────────────────────────────────────────────────────────────────────────
// Public interface
// ─────────────────────────────────────────────────────────────────────────────

export interface UseKeyManagement {
    // Vault state
    status: VaultStatus;
    config: VaultConfig | null;
    files: EncryptedFile[];
    isLoading: boolean;
    statusMessages: StatusMessage[];
    clearStatusMessages: () => void;

    // Setup
    createVault: (opts: CreateVaultOptions) => Promise<void>;

    // Unlock / lock
    unlockVault: (passphrase: string) => Promise<void>;
    lockVault: () => void;

    // File operations (vault must be unlocked)
    encryptAndStoreFile: (name: string, content: string, mimeType?: string) => Promise<EncryptedFile>;
    decryptFile: (fileId: string) => Promise<string>;
    removeFile: (fileId: string) => Promise<void>;

    // Recovery — Platform
    platformRecovery: (email: string, newPassphrase: string) => Promise<void>;

    // Recovery — Social / Shamir
    addGuardian: (name: string, email: string) => Promise<void>;
    removeGuardian: (index: number) => Promise<void>;
    shamirRecovery: (shareHexList: string[], newPassphrase: string) => Promise<void>;

    // Settings
    switchRecoveryMethod: (method: RecoveryMethod) => Promise<void>;
    updatePassphrase: (oldPassphrase: string, newPassphrase: string) => Promise<void>;
    resetVault: () => Promise<void>;
}

export interface CreateVaultOptions {
    email: string;
    passphrase: string;
    recoveryMethod: RecoveryMethod;
    guardianInputs?: Array<{ name: string; email: string }>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────────────────────

export function useKeyManagement(): UseKeyManagement {
    const [status, setStatus] = useState<VaultStatus>('uninitialized');
    const [config, setConfig] = useState<VaultConfig | null>(null);
    const [files, setFiles] = useState<EncryptedFile[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [statusMessages, setStatusMessages] = useState<StatusMessage[]>([]);

    // The vault key lives in a ref to avoid triggering extra re-renders and
    // to keep it out of the serialised React DevTools snapshot.
    const vaultKeyRef = useRef<Uint8Array | null>(null);

    // ── Toast helper ──────────────────────────────────────────────────────────
    const toast = useCallback(
        (type: StatusMessage['type'], text: string) => {
            const msg: StatusMessage = { id: uuidv4(), type, text, timestamp: Date.now() };
            setStatusMessages((prev) => [msg, ...prev].slice(0, 20));
        },
        [],
    );

    const clearStatusMessages = useCallback(() => setStatusMessages([]), []);

    // ── Load persisted state on mount ─────────────────────────────────────────
    useEffect(() => {
        (async () => {
            try {
                const cfg = await loadVaultConfig();
                if (cfg) {
                    setConfig(cfg);
                    setStatus('locked');
                    toast('info', 'Vault found — enter your passphrase to unlock');
                } else {
                    setStatus('uninitialized');
                }
            } catch (err) {
                toast('error', `Failed to load vault: ${String(err)}`);
                setStatus('uninitialized');
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ── Reload files whenever the vault becomes unlocked ──────────────────────
    useEffect(() => {
        if (status === 'unlocked') {
            loadFiles().then(setFiles).catch((err) => toast('error', String(err)));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [status]);

    // ── createVault ───────────────────────────────────────────────────────────
    const createVault = useCallback(
        async ({ email, passphrase, recoveryMethod, guardianInputs }: CreateVaultOptions) => {
            setIsLoading(true);
            try {
                toast('info', 'Generating vault key…');
                const salt = generateSalt();
                const saltHex = bytesToHex(salt);

                // 1. Generate a permanent random vault key (VK)
                const vaultKey = randomBytes(32);

                // 2. Derive passphrase key via Argon2id
                toast('info', 'Deriving passphrase key with Argon2id (64 MiB, 2 iterations)…');
                const passphraseKey = await derivePassphraseKey(passphrase, salt);

                // 3. Lock VK under PK for regular unlock
                const lockedVaultKey = await lockVaultKey(vaultKey, passphraseKey);

                // 4. Create verification canary
                const verificationBlob = await createVerificationBlob(vaultKey);

                // 5. Platform recovery: lock VK under platform recovery key
                let platformLockedKey = undefined;
                if (recoveryMethod === 'platform' || recoveryMethod === 'both') {
                    toast('info', 'Creating platform recovery key…');
                    platformLockedKey = await lockVaultKeyForPlatform(vaultKey, email);
                }

                // 6. Shamir recovery: split VK into guardian shares
                let guardians: Guardian[] | undefined = undefined;
                if (
                    (recoveryMethod === 'social' || recoveryMethod === 'both') &&
                    guardianInputs &&
                    guardianInputs.length >= 3
                ) {
                    toast('info', `Splitting vault key into ${guardianInputs.length} Shamir shares…`);
                    const shares = splitVaultKey(vaultKey, guardianInputs.length, 3);
                    guardians = shares.map((share, i) => ({
                        index: i + 1,
                        name: guardianInputs[i].name,
                        email: guardianInputs[i].email,
                        shareHex: bytesToHex(share),
                    }));
                    toast(
                        'success',
                        `${guardians.length} guardian shares created — in production these would be emailed`,
                    );
                }

                const now = Date.now();
                const newConfig: VaultConfig = {
                    email,
                    saltHex,
                    recoveryMethod,
                    lockedVaultKey,
                    platformLockedKey,
                    guardians,
                    verificationBlob,
                    createdAt: now,
                    updatedAt: now,
                };

                await saveVaultConfig(newConfig);

                // Store VK in memory for the session
                vaultKeyRef.current = vaultKey;
                setConfig(newConfig);
                setFiles([]);
                setStatus('unlocked');

                toast('success', 'Vault created and unlocked — key derived securely in browser ✓');
            } catch (err) {
                toast('error', `Vault creation failed: ${String(err)}`);
                throw err;
            } finally {
                setIsLoading(false);
            }
        },
        [toast],
    );

    // ── unlockVault ───────────────────────────────────────────────────────────
    const unlockVault = useCallback(
        async (passphrase: string) => {
            if (!config) throw new Error('No vault config loaded');
            setIsLoading(true);
            try {
                toast('info', 'Deriving passphrase key with Argon2id…');
                const salt = hexToBytes(config.saltHex);
                const passphraseKey = await derivePassphraseKey(passphrase, salt);

                const vaultKey = await unlockVaultKey(config.lockedVaultKey, passphraseKey);

                const valid = await verifyVaultKey(vaultKey, config.verificationBlob);
                if (!valid) throw new Error('Incorrect passphrase');

                vaultKeyRef.current = vaultKey;
                setStatus('unlocked');
                toast('success', 'Vault unlocked — key derived securely in browser ✓');
            } catch (err) {
                toast('error', `Unlock failed: ${String(err)}`);
                throw err;
            } finally {
                setIsLoading(false);
            }
        },
        [config, toast],
    );

    // ── lockVault ─────────────────────────────────────────────────────────────
    const lockVault = useCallback(() => {
        if (vaultKeyRef.current) {
            zeroize(vaultKeyRef.current);
            vaultKeyRef.current = null;
        }
        setStatus('locked');
        setFiles([]);
        toast('info', 'Vault locked');
    }, [toast]);

    // ── Require unlocked helper ───────────────────────────────────────────────
    function requireUnlocked(): Uint8Array {
        if (status !== 'unlocked' || !vaultKeyRef.current) {
            throw new Error('Vault is locked — unlock first');
        }
        return vaultKeyRef.current;
    }

    // ── encryptAndStoreFile ───────────────────────────────────────────────────
    const encryptAndStoreFile = useCallback(
        async (name: string, content: string, mimeType = 'text/plain'): Promise<EncryptedFile> => {
            const vaultKey = requireUnlocked();

            const fileId = uuidv4();
            const subKey = await deriveSubKey(vaultKey, fileId, 0);
            const encryptedBlob = await encryptAESGCM(subKey, content);

            const file: EncryptedFile = {
                id: fileId,
                name,
                mimeType,
                size: new TextEncoder().encode(content).length,
                encryptedBlob,
                createdAt: Date.now(),
            };

            await saveFile(file);
            setFiles((prev) => [file, ...prev]);
            toast('success', `"${name}" encrypted and stored — sub-key derived via HKDF-SHA256`);
            return file;
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [status, toast],
    );

    // ── decryptFile ───────────────────────────────────────────────────────────
    const decryptFile = useCallback(
        async (fileId: string): Promise<string> => {
            const vaultKey = requireUnlocked();
            const file = files.find((f) => f.id === fileId);
            if (!file) throw new Error(`File ${fileId} not found`);

            const subKey = await deriveSubKey(vaultKey, fileId, 0);
            return decryptAESGCM(subKey, file.encryptedBlob);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [status, files],
    );

    // ── removeFile ────────────────────────────────────────────────────────────
    const removeFile = useCallback(
        async (fileId: string) => {
            requireUnlocked();
            await deleteFile(fileId);
            setFiles((prev) => prev.filter((f) => f.id !== fileId));
            toast('info', 'File removed from vault');
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [status, toast],
    );

    // ── Platform recovery ─────────────────────────────────────────────────────
    const platformRecovery = useCallback(
        async (email: string, newPassphrase: string) => {
            if (!config?.platformLockedKey) {
                throw new Error('Platform recovery key not found — vault was not set up with platform recovery');
            }
            setIsLoading(true);
            try {
                // IN PRODUCTION: This call would go to the server after identity verification.
                // The server derives the platform recovery key (with the secret pepper),
                // decrypts the VK, and returns it in a secure response.
                toast('info', 'Simulating platform identity verification…');
                await new Promise((r) => setTimeout(r, 1200)); // simulate async server call

                if (email.toLowerCase().trim() !== config.email.toLowerCase().trim()) {
                    throw new Error('Email does not match the vault registration email');
                }

                toast('info', 'Recovering vault key via platform recovery path…');
                const recoveredVK = await unlockVaultKeyFromPlatform(config.platformLockedKey, email);

                // Set new passphrase — derive new PK, re-lock VK under new PK
                const newSalt = generateSalt();
                toast('info', 'Deriving new passphrase key with Argon2id…');
                const newPK = await derivePassphraseKey(newPassphrase, newSalt);
                const newLockedVK = await lockVaultKey(recoveredVK, newPK);
                const newPlatformLockedKey = await lockVaultKeyForPlatform(recoveredVK, email);

                const updatedConfig: VaultConfig = {
                    ...config,
                    saltHex: bytesToHex(newSalt),
                    lockedVaultKey: newLockedVK,
                    platformLockedKey: newPlatformLockedKey,
                    updatedAt: Date.now(),
                };

                await saveVaultConfig(updatedConfig);
                vaultKeyRef.current = recoveredVK;
                setConfig(updatedConfig);
                setStatus('unlocked');
                toast('success', 'Vault recovered and unlocked with new passphrase ✓');
            } catch (err) {
                toast('error', `Platform recovery failed: ${String(err)}`);
                throw err;
            } finally {
                setIsLoading(false);
            }
        },
        [config, toast],
    );

    // ── Add guardian ──────────────────────────────────────────────────────────
    const addGuardian = useCallback(
        async (name: string, email: string) => {
            const vaultKey = requireUnlocked();
            if (!config) throw new Error('No config');

            const existingGuardians = config.guardians ?? [];
            const totalGuardians = existingGuardians.length + 1;

            // Re-split with new total (threshold stays 3)
            const threshold = Math.min(3, totalGuardians);
            toast('info', `Re-splitting vault key for ${totalGuardians} guardian(s)…`);
            const allGuardianInputs = [
                ...existingGuardians.map((g) => ({ name: g.name, email: g.email })),
                { name, email },
            ];
            const shares = splitVaultKey(vaultKey, totalGuardians, threshold);

            const newGuardians: Guardian[] = shares.map((share, i) => ({
                index: i + 1,
                name: allGuardianInputs[i].name,
                email: allGuardianInputs[i].email,
                shareHex: bytesToHex(share),
            }));

            const updatedConfig: VaultConfig = {
                ...config,
                recoveryMethod:
                    config.recoveryMethod === 'platform' ? 'both' : 'social',
                guardians: newGuardians,
                updatedAt: Date.now(),
            };

            await saveVaultConfig(updatedConfig);
            setConfig(updatedConfig);
            toast('success', `Guardian "${name}" added — shares redistributed`);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [config, status, toast],
    );

    // ── Remove guardian ───────────────────────────────────────────────────────
    const removeGuardian = useCallback(
        async (guardianIndex: number) => {
            const vaultKey = requireUnlocked();
            if (!config) throw new Error('No config');

            const remaining = (config.guardians ?? []).filter((g) => g.index !== guardianIndex);
            if (remaining.length < 2) {
                throw new Error('Cannot remove: need at least 2 guardians for social recovery');
            }

            const threshold = Math.min(3, remaining.length);
            const shares = splitVaultKey(vaultKey, remaining.length, threshold);
            const newGuardians: Guardian[] = remaining.map((g, i) => ({
                ...g,
                index: i + 1,
                shareHex: bytesToHex(shares[i]),
            }));

            const updatedConfig: VaultConfig = {
                ...config,
                guardians: newGuardians,
                updatedAt: Date.now(),
            };
            await saveVaultConfig(updatedConfig);
            setConfig(updatedConfig);
            toast('info', 'Guardian removed — shares redistributed');
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [config, status, toast],
    );

    // ── Shamir recovery ───────────────────────────────────────────────────────
    const shamirRecovery = useCallback(
        async (shareHexList: string[], newPassphrase: string) => {
            setIsLoading(true);
            try {
                toast('info', `Reconstructing vault key from ${shareHexList.length} shares…`);
                const shares = shareHexList.map(hexToBytes);
                const recoveredVK = combineShares(shares);

                // Verify reconstructed key is correct using the canary blob
                if (!config?.verificationBlob) throw new Error('No verification blob found');
                const valid = await verifyVaultKey(recoveredVK, config.verificationBlob);
                if (!valid) throw new Error('Reconstructed key did not pass verification — shares may be wrong');

                // Re-lock VK under new passphrase
                const newSalt = generateSalt();
                toast('info', 'Deriving new passphrase key with Argon2id…');
                const newPK = await derivePassphraseKey(newPassphrase, newSalt);
                const newLockedVK = await lockVaultKey(recoveredVK, newPK);

                // Optionally re-lock for platform if it was enabled
                let newPlatformLockedKey = config?.platformLockedKey;
                if (config?.email && (config.recoveryMethod === 'platform' || config.recoveryMethod === 'both')) {
                    newPlatformLockedKey = await lockVaultKeyForPlatform(recoveredVK, config.email);
                }

                // Re-split shares under new configuration (old shares are now invalid)
                const guardians = config?.guardians;
                let newGuardians: Guardian[] | undefined = undefined;
                if (guardians && guardians.length >= 2) {
                    const threshold = Math.min(3, guardians.length);
                    const newShares = splitVaultKey(recoveredVK, guardians.length, threshold);
                    newGuardians = guardians.map((g, i) => ({
                        ...g,
                        shareHex: bytesToHex(newShares[i]),
                    }));
                }

                const updatedConfig: VaultConfig = {
                    ...(config!),
                    saltHex: bytesToHex(newSalt),
                    lockedVaultKey: newLockedVK,
                    platformLockedKey: newPlatformLockedKey,
                    guardians: newGuardians,
                    updatedAt: Date.now(),
                };

                await saveVaultConfig(updatedConfig);
                vaultKeyRef.current = recoveredVK;
                setConfig(updatedConfig);
                setStatus('unlocked');
                toast('success', 'Vault recovered via social recovery — new passphrase set ✓');
            } catch (err) {
                toast('error', `Social recovery failed: ${String(err)}`);
                throw err;
            } finally {
                setIsLoading(false);
            }
        },
        [config, toast],
    );

    // ── switchRecoveryMethod ──────────────────────────────────────────────────
    const switchRecoveryMethod = useCallback(
        async (method: RecoveryMethod) => {
            const vaultKey = requireUnlocked();
            if (!config) throw new Error('No config');

            const updates: Partial<VaultConfig> = { recoveryMethod: method };

            if (method === 'platform' || method === 'both') {
                updates.platformLockedKey = await lockVaultKeyForPlatform(vaultKey, config.email);
            }

            const updatedConfig = { ...config, ...updates, updatedAt: Date.now() };
            await saveVaultConfig(updatedConfig);
            setConfig(updatedConfig);
            toast('success', `Recovery method updated to "${method}"`);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [config, status, toast],
    );

    // ── updatePassphrase ──────────────────────────────────────────────────────
    const updatePassphrase = useCallback(
        async (oldPassphrase: string, newPassphrase: string) => {
            if (!config) throw new Error('No config');
            setIsLoading(true);
            try {
                // Verify old passphrase first
                const oldSalt = hexToBytes(config.saltHex);
                const oldPK = await derivePassphraseKey(oldPassphrase, oldSalt);
                const vaultKey = await unlockVaultKey(config.lockedVaultKey, oldPK);
                const valid = await verifyVaultKey(vaultKey, config.verificationBlob);
                if (!valid) throw new Error('Current passphrase is incorrect');

                // Re-lock under new passphrase
                const newSalt = generateSalt();
                const newPK = await derivePassphraseKey(newPassphrase, newSalt);
                const newLockedVK = await lockVaultKey(vaultKey, newPK);

                const updatedConfig: VaultConfig = {
                    ...config,
                    saltHex: bytesToHex(newSalt),
                    lockedVaultKey: newLockedVK,
                    updatedAt: Date.now(),
                };
                await saveVaultConfig(updatedConfig);
                vaultKeyRef.current = vaultKey;
                setConfig(updatedConfig);
                toast('success', 'Passphrase updated — new Argon2id key derived ✓');
            } catch (err) {
                toast('error', `Passphrase update failed: ${String(err)}`);
                throw err;
            } finally {
                setIsLoading(false);
            }
        },
        [config, toast],
    );

    // ── resetVault ────────────────────────────────────────────────────────────
    const resetVault = useCallback(async () => {
        if (vaultKeyRef.current) {
            zeroize(vaultKeyRef.current);
            vaultKeyRef.current = null;
        }
        await clearAllData();
        setConfig(null);
        setFiles([]);
        setStatus('uninitialized');
        setStatusMessages([]);
        toast('info', 'Vault reset — all local data cleared');
    }, [toast]);

    return {
        status,
        config,
        files,
        isLoading,
        statusMessages,
        clearStatusMessages,
        createVault,
        unlockVault,
        lockVault,
        encryptAndStoreFile,
        decryptFile,
        removeFile,
        platformRecovery,
        addGuardian,
        removeGuardian,
        shamirRecovery,
        switchRecoveryMethod,
        updatePassphrase,
        resetVault,
    };
}
