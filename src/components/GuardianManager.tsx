/**
 * components/GuardianManager.tsx
 *
 * Shows the list of current Shamir-recovery guardians and allows
 * adding / removing them while the vault is unlocked.
 *
 * When a guardian is added or removed, the vault key is re-split with the
 * new guardian count and all shares are redistributed.
 *
 * PRODUCTION NOTE:
 *   After adding a guardian the NEW share must be delivered to that guardian
 *   (e.g., via encrypted email).  All existing guardians also need updated
 *   shares because re-splitting generates a fresh polynomial.
 */
import { useState } from 'react';
import {
    Users,
    UserPlus,
    Trash2,
    Copy,
    CheckCircle2,
    Eye,
    EyeOff,
    AlertCircle,
    Info,
    Mail,
    Shield,
} from 'lucide-react';
import { SHAMIR_THRESHOLD } from '../lib/crypto';
import type { UseKeyManagement } from '../hooks/useKeyManagement';
import { truncateKey } from '../lib/utils';

export function GuardianManager({ km }: { km: UseKeyManagement }) {
    const guardians = km.config?.guardians ?? [];

    const [newName, setNewName] = useState('');
    const [newEmail, setNewEmail] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [revealedSet, setRevealedSet] = useState<Set<number>>(new Set());
    const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

    const toggleReveal = (idx: number) =>
        setRevealedSet((prev) => {
            const n = new Set(prev);
            n.has(idx) ? n.delete(idx) : n.add(idx);
            return n;
        });

    const copyShare = (hex: string, idx: number) => {
        navigator.clipboard.writeText(hex).catch(() => { });
        setCopiedIdx(idx);
        setTimeout(() => setCopiedIdx(null), 2000);
    };

    const handleAdd = async () => {
        setError('');
        if (!newName.trim()) return setError('Guardian name is required');
        if (!newEmail.trim()) return setError('Guardian email is required');
        if (guardians.length >= 5) return setError('Maximum 5 guardians supported');
        setLoading(true);
        try {
            await km.addGuardian(newName.trim(), newEmail.trim());
            setNewName('');
            setNewEmail('');
        } catch (e) {
            setError(String(e));
        } finally {
            setLoading(false);
        }
    };

    const handleRemove = async (index: number) => {
        if (guardians.length <= 3) {
            return setError('Cannot remove: keep at least 3 guardians');
        }
        setLoading(true);
        try {
            await km.removeGuardian(index);
        } catch (e) {
            setError(String(e));
        } finally {
            setLoading(false);
        }
    };

    const threshold = Math.min(SHAMIR_THRESHOLD, guardians.length);

    return (
        <div className="space-y-6 animate-slide-up">
            {/* Header */}
            <div>
                <h2 className="section-title">
                    <Users size={20} className="text-violet-400" />
                    Guardian Management
                </h2>
                <p className="text-slate-400 text-sm mt-1">
                    Guardians hold shares of your vault key for social recovery.
                    {guardians.length > 0 && (
                        <span className="ml-1 text-violet-300">
                            Current threshold: {threshold}-of-{guardians.length}
                        </span>
                    )}
                </p>
            </div>

            {/* Security note */}
            <div className="status-warning text-xs">
                <Shield size={13} className="shrink-0" />
                <span>
                    <strong>POC ONLY:</strong> Shares are stored in IndexedDB for demo purposes.
                    In production, each guardian's share would be encrypted to their public key and
                    delivered by email — never persisted where you can access it.
                </span>
            </div>

            {/* Guardian list */}
            {guardians.length === 0 ? (
                <div className="card p-8 text-center text-slate-500 space-y-2">
                    <Users size={28} className="mx-auto opacity-40" />
                    <p className="text-sm">No guardians configured yet</p>
                    <p className="text-xs">Add at least 3 to enable social recovery</p>
                </div>
            ) : (
                <div className="space-y-2">
                    {guardians.map((g, i) => (
                        <div
                            key={g.index}
                            className="card p-4 flex items-center gap-3 animate-fade-in"
                        >
                            <div className="w-9 h-9 rounded-xl bg-violet-600/20 border border-violet-600/30 flex items-center justify-center shrink-0">
                                <span className="font-bold text-violet-300 text-sm">{g.index}</span>
                            </div>

                            <div className="flex-1 min-w-0">
                                <p className="font-medium text-slate-200 text-sm">{g.name}</p>
                                <p className="text-xs text-slate-500 flex items-center gap-1">
                                    <Mail size={10} />
                                    {g.email}
                                </p>
                                {revealedSet.has(i) && (
                                    <div className="mt-2 code-block text-[10px] animate-fade-in break-all py-2">
                                        <span className="text-violet-300">{g.shareHex}</span>
                                    </div>
                                )}
                            </div>

                            {/* Actions */}
                            <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                    onClick={() => toggleReveal(i)}
                                    className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 transition-colors"
                                    title="Reveal share hex"
                                >
                                    {revealedSet.has(i) ? <EyeOff size={14} /> : <Eye size={14} />}
                                </button>
                                <button
                                    onClick={() => copyShare(g.shareHex, i)}
                                    className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 transition-colors"
                                    title="Copy share to clipboard"
                                >
                                    {copiedIdx === i ? (
                                        <CheckCircle2 size={14} className="text-emerald-400" />
                                    ) : (
                                        <Copy size={14} />
                                    )}
                                </button>
                                <span className="badge-slate hidden sm:flex text-[10px]">
                                    {truncateKey(g.shareHex, 6, 6)}
                                </span>
                                {guardians.length > 3 && (
                                    <button
                                        onClick={() => handleRemove(g.index)}
                                        className="p-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-500/60 hover:text-red-400 transition-colors"
                                        title="Remove guardian"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Threshold info */}
            {guardians.length > 0 && (
                <div className="status-info text-xs">
                    <Info size={13} className="shrink-0" />
                    Recovery requires any <strong>{threshold}</strong> of{' '}
                    <strong>{guardians.length}</strong> shares. Any fewer reveals{' '}
                    <em>zero information</em> about the vault key (information-theoretic security).
                </div>
            )}

            {/* Add guardian form */}
            {guardians.length < 5 && (
                <div className="card p-5 space-y-3">
                    <p className="text-sm font-medium text-slate-300 flex items-center gap-1.5">
                        <UserPlus size={15} className="text-violet-400" />
                        Add guardian
                    </p>

                    <div className="flex gap-2">
                        <div className="flex-1">
                            <label className="label text-xs">Name</label>
                            <input
                                className="input"
                                placeholder="Alice Smith"
                                value={newName}
                                onChange={(e) => setNewName(e.target.value)}
                            />
                        </div>
                        <div className="flex-1">
                            <label className="label text-xs">Email</label>
                            <input
                                className="input"
                                type="email"
                                placeholder="alice@example.com"
                                value={newEmail}
                                onChange={(e) => setNewEmail(e.target.value)}
                            />
                        </div>
                    </div>

                    {error && (
                        <div className="status-error text-sm">
                            <AlertCircle size={14} className="shrink-0" />
                            {error}
                        </div>
                    )}

                    <button
                        onClick={handleAdd}
                        disabled={loading || km.isLoading}
                        className="btn-primary"
                    >
                        <UserPlus size={15} />
                        Add Guardian & Re-split
                    </button>

                    <p className="text-xs text-slate-600">
                        Adding a guardian re-splits the vault key — all existing guardians receive new shares.
                    </p>
                </div>
            )}
        </div>
    );
}
