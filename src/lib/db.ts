/**
 * lib/db.ts — IndexedDB persistence layer
 *
 * Manages two object stores:
 *   "vault"  — a single VaultConfig record (key: "vault")
 *   "files"  — one EncryptedFile record per uploaded file (key: file.id)
 *
 * Uses a simple promise-wrapped IDBOpenDBRequest pattern.
 * In a production app you might replace this with Dexie.js or idb.
 *
 * SECURITY: All values written here are already encrypted. Nothing sensitive
 * ever reaches IndexedDB in plaintext.
 */

import type { VaultConfig, EncryptedFile } from '../types';

const DB_NAME = 'devault-poc';
const DB_VERSION = 1;

const STORE_VAULT = 'vault';
const STORE_FILES = 'files';

// ─────────────────────────────────────────────────────────────────────────────
// Open / initialize
// ─────────────────────────────────────────────────────────────────────────────

function openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = (event) => {
            const db = (event.target as IDBOpenDBRequest).result;
            if (!db.objectStoreNames.contains(STORE_VAULT)) {
                db.createObjectStore(STORE_VAULT); // key-value, key passed explicitly
            }
            if (!db.objectStoreNames.contains(STORE_FILES)) {
                db.createObjectStore(STORE_FILES, { keyPath: 'id' });
            }
        };

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Generic IDB helpers
// ─────────────────────────────────────────────────────────────────────────────

function idbGet<T>(db: IDBDatabase, store: string, key: string): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => reject(req.error);
    });
}

function idbPut<T>(db: IDBDatabase, store: string, value: T, key?: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        const req = key !== undefined
            ? tx.objectStore(store).put(value, key)
            : tx.objectStore(store).put(value);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
}

function idbDelete(db: IDBDatabase, store: string, key: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        const req = tx.objectStore(store).delete(key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
}

function idbGetAll<T>(db: IDBDatabase, store: string): Promise<T[]> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readonly');
        const req = tx.objectStore(store).getAll();
        req.onsuccess = () => resolve(req.result as T[]);
        req.onerror = () => reject(req.error);
    });
}

function idbClearStore(db: IDBDatabase, store: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        const req = tx.objectStore(store).clear();
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Vault config operations
// ─────────────────────────────────────────────────────────────────────────────

/** Reads the persisted vault config, or undefined if no vault has been set up. */
export async function loadVaultConfig(): Promise<VaultConfig | null> {
    const db = await openDB();
    const config = await idbGet<VaultConfig>(db, STORE_VAULT, 'vault');
    db.close();
    return config ?? null;
}

/** Persists the vault config (creates or overwrites). */
export async function saveVaultConfig(config: VaultConfig): Promise<void> {
    const db = await openDB();
    await idbPut(db, STORE_VAULT, config, 'vault');
    db.close();
}

/** Deletes the vault config (used in "Reset / clear vault"). */
export async function deleteVaultConfig(): Promise<void> {
    const db = await openDB();
    await idbDelete(db, STORE_VAULT, 'vault');
    db.close();
}

// ─────────────────────────────────────────────────────────────────────────────
// Encrypted file operations
// ─────────────────────────────────────────────────────────────────────────────

/** Returns all encrypted file records, sorted by createdAt descending. */
export async function loadFiles(): Promise<EncryptedFile[]> {
    const db = await openDB();
    const files = await idbGetAll<EncryptedFile>(db, STORE_FILES);
    db.close();
    return files.sort((a, b) => b.createdAt - a.createdAt);
}

/** Saves an encrypted file record. */
export async function saveFile(file: EncryptedFile): Promise<void> {
    const db = await openDB();
    await idbPut(db, STORE_FILES, file);
    db.close();
}

/** Deletes a single encrypted file record by ID. */
export async function deleteFile(id: string): Promise<void> {
    const db = await openDB();
    await idbDelete(db, STORE_FILES, id);
    db.close();
}

// ─────────────────────────────────────────────────────────────────────────────
// Nuclear option — wipe everything (used in "Reset vault")
// ─────────────────────────────────────────────────────────────────────────────

/** Clears both object stores. Equivalent to destroying the vault. */
export async function clearAllData(): Promise<void> {
    const db = await openDB();
    await idbClearStore(db, STORE_VAULT);
    await idbClearStore(db, STORE_FILES);
    db.close();
}
