/**
 * components/Library.tsx
 *
 * Shows the list of encrypted files stored in IndexedDB.
 * Allows the user to decrypt and preview any file using the in-memory vault key.
 */
import { useState } from 'react';
import {
    FolderOpen,
    FileText,
    Eye,
    EyeOff,
    Trash2,
    Lock,
    AlertCircle,
    Info,
    Database,
} from 'lucide-react';
import type { UseKeyManagement } from '../hooks/useKeyManagement';
import { formatBytes, timeAgo, formatDate } from '../lib/utils';

export function Library({ km }: { km: UseKeyManagement }) {
    const [decryptedMap, setDecryptedMap] = useState<Record<string, string>>({});
    const [revealedSet, setRevealedSet] = useState<Set<string>>(new Set());
    const [errorMap, setErrorMap] = useState<Record<string, string>>({});
    const [loadingSet, setLoadingSet] = useState<Set<string>>(new Set());

    const decryptFile = async (fileId: string) => {
        if (decryptedMap[fileId]) {
            // Already decrypted — toggle reveal
            setRevealedSet((prev) => {
                const n = new Set(prev);
                n.has(fileId) ? n.delete(fileId) : n.add(fileId);
                return n;
            });
            return;
        }

        setLoadingSet((p) => new Set(p).add(fileId));
        setErrorMap((p) => { const n = { ...p }; delete n[fileId]; return n; });
        try {
            const plaintext = await km.decryptFile(fileId);
            setDecryptedMap((p) => ({ ...p, [fileId]: plaintext }));
            setRevealedSet((p) => new Set(p).add(fileId));
        } catch (e) {
            setErrorMap((p) => ({ ...p, [fileId]: String(e) }));
        } finally {
            setLoadingSet((p) => { const n = new Set(p); n.delete(fileId); return n; });
        }
    };

    const handleDelete = async (fileId: string) => {
        try {
            await km.removeFile(fileId);
            setDecryptedMap((p) => { const n = { ...p }; delete n[fileId]; return n; });
            setRevealedSet((p) => { const n = new Set(p); n.delete(fileId); return n; });
        } catch (e) {
            setErrorMap((p) => ({ ...p, [fileId]: String(e) }));
        }
    };

    return (
        <div className="space-y-6 animate-slide-up">
            {/* Header */}
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                    <h2 className="section-title">
                        <FolderOpen size={20} className="text-violet-400" />
                        Encrypted Library
                    </h2>
                    <p className="text-slate-400 text-sm mt-1">
                        All files are AES-GCM-256 encrypted with per-file sub-keys. Only your vault key
                        can decrypt them.
                    </p>
                </div>
                {km.files.length > 0 && (
                    <span className="badge-violet">
                        <Database size={11} />
                        {km.files.length} file{km.files.length !== 1 ? 's' : ''}
                    </span>
                )}
            </div>

            {/* Security note */}
            <div className="status-info text-xs">
                <Info size={13} className="shrink-0" />
                Decryption happens in-browser using the session vault key. Data never leaves your
                device. On Arweave, only encrypted ciphertext would be stored permanently.
            </div>

            {/* Empty state */}
            {km.files.length === 0 && (
                <div className="card p-12 text-center space-y-3">
                    <FolderOpen size={36} className="mx-auto text-slate-700" />
                    <p className="text-slate-400 font-medium">No encrypted files yet</p>
                    <p className="text-slate-600 text-sm">
                        Go to the Upload tab to encrypt and store your first file.
                    </p>
                </div>
            )}

            {/* File list */}
            <div className="space-y-3">
                {km.files.map((file) => {
                    const isRevealed = revealedSet.has(file.id);
                    const decrypted = decryptedMap[file.id];
                    const err = errorMap[file.id];
                    const loading = loadingSet.has(file.id);

                    return (
                        <div key={file.id} className="card overflow-hidden animate-fade-in">
                            {/* File header row */}
                            <div className="p-4 flex items-center gap-3">
                                <div className="w-9 h-9 rounded-lg bg-slate-700/60 flex items-center justify-center shrink-0">
                                    <FileText size={16} className="text-slate-400" />
                                </div>

                                <div className="flex-1 min-w-0">
                                    <p className="font-medium text-slate-200 text-sm truncate">{file.name}</p>
                                    <div className="flex items-center gap-3 text-xs text-slate-500 mt-0.5">
                                        <span>{formatBytes(file.size)}</span>
                                        <span title={formatDate(file.createdAt)}>{timeAgo(file.createdAt)}</span>
                                        <span className="font-mono hidden sm:block truncate max-w-[120px]">
                                            {file.id.slice(0, 13)}…
                                        </span>
                                    </div>
                                </div>

                                {/* Encrypted badge */}
                                <span className="badge-amber shrink-0 hidden sm:flex">
                                    <Lock size={10} />
                                    Encrypted
                                </span>

                                {/* Actions */}
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                        onClick={() => decryptFile(file.id)}
                                        disabled={loading}
                                        className={`p-2 rounded-lg transition-colors ${isRevealed
                                                ? 'bg-violet-600/20 text-violet-400 hover:bg-violet-600/30'
                                                : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
                                            }`}
                                        title={isRevealed ? 'Hide plaintext' : 'Decrypt and preview'}
                                    >
                                        {loading ? (
                                            <span className="w-4 h-4 border border-violet-400 border-t-transparent rounded-full animate-spin block" />
                                        ) : isRevealed ? (
                                            <EyeOff size={15} />
                                        ) : (
                                            <Eye size={15} />
                                        )}
                                    </button>
                                    <button
                                        onClick={() => handleDelete(file.id)}
                                        className="p-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-500/50 hover:text-red-400 transition-colors"
                                        title="Delete file"
                                    >
                                        <Trash2 size={15} />
                                    </button>
                                </div>
                            </div>

                            {/* Error */}
                            {err && (
                                <div className="px-4 pb-3">
                                    <div className="status-error text-xs">
                                        <AlertCircle size={12} className="shrink-0" />
                                        {err}
                                    </div>
                                </div>
                            )}

                            {/* Decrypted content panel */}
                            {isRevealed && decrypted && (
                                <div className="border-t border-slate-700/50 animate-slide-up">
                                    <div className="px-4 py-2 bg-emerald-500/5 border-b border-emerald-500/10 flex items-center gap-1.5 text-xs text-emerald-400">
                                        <Eye size={11} />
                                        Decrypted content (in-memory only)
                                    </div>
                                    <div className="p-4">
                                        <pre className="code-block text-xs max-h-48 overflow-y-auto whitespace-pre-wrap break-all">
                                            {decrypted}
                                        </pre>
                                    </div>
                                </div>
                            )}

                            {/* Encrypted blob info (collapsed — educational) */}
                            <details className="group">
                                <summary className="px-4 py-2 text-xs text-slate-600 hover:text-slate-400 cursor-pointer border-t border-slate-700/30 flex items-center gap-1.5 transition-colors">
                                    <Lock size={10} />
                                    View encrypted blob
                                </summary>
                                <div className="px-4 pb-4 pt-2 space-y-2 animate-fade-in">
                                    <div>
                                        <p className="text-xs text-slate-500 mb-1">IV (96-bit nonce)</p>
                                        <p className="code-block text-[10px] text-violet-300 break-all py-2">
                                            {file.encryptedBlob.iv}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-xs text-slate-500 mb-1">GCM Tag (128-bit)</p>
                                        <p className="code-block text-[10px] text-emerald-300 break-all py-2">
                                            {file.encryptedBlob.tag}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-xs text-slate-500 mb-1">Ciphertext (base64)</p>
                                        <p className="code-block text-[10px] text-amber-300 break-all py-2 max-h-20 overflow-y-auto">
                                            {file.encryptedBlob.ciphertext}
                                        </p>
                                    </div>
                                </div>
                            </details>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
