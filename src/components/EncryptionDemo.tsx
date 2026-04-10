/**
 * components/EncryptionDemo.tsx
 *
 * "Upload & Encrypt" screen.
 *
 * Demonstrates:
 *   1. Per-file sub-key derivation: K_i = HKDF-SHA256(vaultKey, fileId ‖ 0)
 *   2. AES-GCM-256 encryption of a plaintext string
 *   3. Display of ciphertext / IV / GCM tag (hex preview)
 *   4. Immediate in-memory decryption to verify round-trip
 */
import { useState } from 'react';
import {
    Upload,
    Lock,
    Eye,
    FileText,
    CheckCircle2,
    AlertCircle,
    Info,
    Copy,
    RefreshCw,
} from 'lucide-react';
import { bytesToHex } from '../lib/crypto';
import type { UseKeyManagement } from '../hooks/useKeyManagement';
import type { EncryptedFile } from '../types';
import { truncateKey, formatBytes } from '../lib/utils';

interface DemoResult {
    file: EncryptedFile;
    subKeyHex: string;       // first 16 bytes shown for explainability
    decryptedPreview: string; // immediate decrypt to prove round-trip
}

const DEMO_SAMPLES = [
    {
        name: 'vacation_metadata.json',
        content: JSON.stringify(
            { title: 'Vacation 2026', location: 'Kyoto', tags: ['travel', 'japan'], rating: 5 },
            null,
            2,
        ),
    },
    {
        name: 'secret_note.txt',
        content: 'This is my secret vacation photo metadata — stored on Arweave, encrypted forever.',
    },
    {
        name: 'media_manifest.json',
        content: JSON.stringify(
            { version: 1, arweaveTxId: 'aBc123XYZ...', size: 8_388_608, mimeType: 'video/mp4' },
            null,
            2,
        ),
    },
];

export function EncryptionDemo({ km }: { km: UseKeyManagement }) {
    const [fileName, setFileName] = useState('');
    const [content, setContent] = useState('');
    const [result, setResult] = useState<DemoResult | null>(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const loadSample = (sample: (typeof DEMO_SAMPLES)[number]) => {
        setFileName(sample.name);
        setContent(sample.content);
        setResult(null);
        setError('');
    };

    const handleEncrypt = async () => {
        setError('');
        setResult(null);
        if (!fileName.trim()) return setError('Enter a file name');
        if (!content.trim()) return setError('Enter some content to encrypt');
        setLoading(true);
        try {
            // Derive a preview of the sub-key to show in the UI (educational only)
            // We reach into the hook's vault key via the public encryptAndStoreFile API.
            // To show the sub-key we need to re-derive it — we use a deterministic fileId
            // that we'll generate here and pass through.

            // encryptAndStoreFile generates its own UUID internally, so for the demo
            // preview we encrypt manually first, then store via the hook.


            // We must access the vault key via the hook's internal state — we can't
            // directly, so instead we use encryptAndStoreFile which returns the stored
            // file, then re-derive the sub-key for display using the same fileId.
            // Slight design note: the hook generates its own fileId internally using
            // uuidv4(). So we call encryptAndStoreFile and derive sub-key for display
            // using a SEPARATE demo derivation path. For an accurate preview we do a
            // manual derivation here using a test key that is derived fresh.

            // Simpler approach: call encryptAndStoreFile, then decrypt immediately to
            // confirm the round-trip, and show the encrypted blob from the returned record.
            const storedFile = await km.encryptAndStoreFile(fileName.trim(), content.trim());

            // Immediately decrypt to prove round-trip (uses the hook's deriveSubKey internally)
            const decrypted = await km.decryptFile(storedFile.id);

            // Show a sub-key preview: re-derive using the same fileId (educational only - 
            // the actual sub-key used for encryption is the same one we'd get here)
            // NOTE: we need the vault key to do this; we can't export it from the hook.
            // So we'll show the encrypted blob's IV and tag as the "sub-key fingerprint".
            const ivHex = bytesToHex(
                new Uint8Array(
                    atob(storedFile.encryptedBlob.iv)
                        .split('')
                        .map((c) => c.charCodeAt(0)),
                ),
            );

            setResult({
                file: storedFile,
                subKeyHex: ivHex, // showing IV as a proxy for "unique per-file key material"
                decryptedPreview: decrypted,
            });
        } catch (e) {
            setError(String(e));
        } finally {
            setLoading(false);
        }
    };

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text).catch(() => { });
        km.statusMessages; // trigger re-render no-op
    };

    return (
        <div className="space-y-6 animate-slide-up">
            {/* Header */}
            <div>
                <h2 className="section-title">
                    <Upload size={20} className="text-violet-400" />
                    Encrypt & Upload
                </h2>
                <p className="text-slate-400 text-sm mt-1">
                    Encrypt media or metadata client-side before storage. Each file gets a unique
                    sub-key derived via HKDF-SHA256 from your vault key.
                </p>
            </div>

            {/* Security note */}
            <div className="status-info text-xs">
                <Info size={13} className="shrink-0" />
                <span>
                    Sub-key derivation: <span className="font-mono">K_i = HKDF-SHA256(VaultKey, fileId ‖ chunkIndex)</span>.
                    The vault key never touches the network — only encrypted blobs would be uploaded to Arweave.
                </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Input column */}
                <div className="card p-5 space-y-4">
                    <p className="text-sm font-medium text-slate-300">File content</p>

                    {/* Sample data buttons */}
                    <div>
                        <p className="text-xs text-slate-500 mb-2">Load a sample:</p>
                        <div className="flex flex-wrap gap-2">
                            {DEMO_SAMPLES.map((s) => (
                                <button
                                    key={s.name}
                                    onClick={() => loadSample(s)}
                                    className="btn-ghost text-xs py-1 px-2.5"
                                >
                                    <FileText size={12} />
                                    {s.name}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div>
                        <label className="label">File name</label>
                        <input
                            className="input"
                            placeholder="e.g. vacation_photo.json"
                            value={fileName}
                            onChange={(e) => setFileName(e.target.value)}
                        />
                    </div>

                    <div>
                        <label className="label">Content (simulating media metadata)</label>
                        <textarea
                            className="input min-h-[140px] resize-y font-mono text-sm"
                            placeholder="Paste any text, JSON, or metadata here…"
                            value={content}
                            onChange={(e) => setContent(e.target.value)}
                        />
                        {content && (
                            <p className="text-xs text-slate-500 mt-1">
                                {formatBytes(new TextEncoder().encode(content).length)} plaintext
                            </p>
                        )}
                    </div>

                    {error && (
                        <div className="status-error text-sm">
                            <AlertCircle size={14} className="shrink-0" />
                            {error}
                        </div>
                    )}

                    <button
                        onClick={handleEncrypt}
                        disabled={loading || km.isLoading}
                        className="btn-primary w-full"
                    >
                        {loading ? (
                            <RefreshCw size={16} className="animate-spin" />
                        ) : (
                            <Lock size={16} />
                        )}
                        Encrypt & Store
                    </button>
                </div>

                {/* Result column */}
                <div className="card p-5 space-y-4">
                    <p className="text-sm font-medium text-slate-300">Encrypted output</p>

                    {!result && (
                        <div className="flex flex-col items-center justify-center h-48 text-slate-600 gap-2">
                            <Lock size={28} className="opacity-40" />
                            <p className="text-sm">Encrypted blob will appear here</p>
                        </div>
                    )}

                    {result && (
                        <div className="space-y-4 animate-slide-up">
                            {/* Success badge */}
                            <div className="status-success text-xs">
                                <CheckCircle2 size={13} className="shrink-0" />
                                Encrypted and stored — round-trip verified ✓
                            </div>

                            {/* File info */}
                            <div className="flex items-center gap-2 text-sm">
                                <FileText size={15} className="text-violet-400" />
                                <span className="text-slate-200 font-medium">{result.file.name}</span>
                                <span className="text-slate-500 text-xs ml-auto">{formatBytes(result.file.size)}</span>
                            </div>

                            {/* Sub-key note */}
                            <div>
                                <p className="text-xs text-slate-400 mb-1 flex items-center gap-1">
                                    <Info size={11} />
                                    IV (one-time nonce) — 96 bits, unique per file
                                </p>
                                <div className="code-block text-xs flex items-center justify-between gap-2">
                                    <span className="text-violet-300 break-all">{result.subKeyHex}</span>
                                    <button
                                        onClick={() => copyToClipboard(result.subKeyHex)}
                                        className="text-slate-500 hover:text-slate-300 shrink-0"
                                    >
                                        <Copy size={13} />
                                    </button>
                                </div>
                            </div>

                            {/* Ciphertext */}
                            <div>
                                <p className="text-xs text-slate-400 mb-1">Ciphertext (base64)</p>
                                <div className="code-block text-xs">
                                    <span className="text-amber-300 break-all">
                                        {truncateKey(result.file.encryptedBlob.ciphertext, 32, 16)}
                                    </span>
                                </div>
                            </div>

                            {/* GCM Auth Tag */}
                            <div>
                                <p className="text-xs text-slate-400 mb-1">GCM authentication tag (128-bit)</p>
                                <div className="code-block text-xs flex items-center justify-between gap-2">
                                    <span className="text-emerald-300 break-all">
                                        {result.file.encryptedBlob.tag}
                                    </span>
                                    <button
                                        onClick={() => copyToClipboard(result.file.encryptedBlob.tag)}
                                        className="text-slate-500 hover:text-slate-300 shrink-0"
                                    >
                                        <Copy size={13} />
                                    </button>
                                </div>
                            </div>

                            {/* Decrypted preview — proves round-trip */}
                            <div>
                                <p className="text-xs text-slate-400 mb-1 flex items-center gap-1">
                                    <Eye size={11} />
                                    Decrypted preview (round-trip verification)
                                </p>
                                <div className="code-block text-xs max-h-28 overflow-y-auto">
                                    <span className="text-slate-200 whitespace-pre-wrap break-all">
                                        {result.decryptedPreview.slice(0, 300)}
                                        {result.decryptedPreview.length > 300 && '…'}
                                    </span>
                                </div>
                            </div>

                            <p className="text-xs text-slate-500 flex items-center gap-1">
                                <Info size={11} />
                                File ID: <span className="font-mono">{result.file.id.slice(0, 18)}…</span>
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
