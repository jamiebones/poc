/**
 * components/Settings.tsx
 *
 * Vault settings panel:
 *   • View vault metadata (creation date, recovery method, salt preview)
 *   • Switch recovery method
 *   • Update passphrase
 *   • Reset / clear vault (destructive)
 */
import { useState } from 'react';
import {
    Settings,
    Shield,
    KeyRound,
    Trash2,
    Eye,
    EyeOff,
    CheckCircle2,
    AlertCircle,
    Info,
    LifeBuoy,
    Users,
    RefreshCw,
    Calendar,
    Mail,
} from 'lucide-react';
import type { UseKeyManagement } from '../hooks/useKeyManagement';
import type { RecoveryMethod } from '../types';
import { formatDate, truncateKey } from '../lib/utils';

export function AppSettings({ km }: { km: UseKeyManagement }) {
    const [showPassChange, setShowPassChange] = useState(false);
    const [showReset, setShowReset] = useState(false);

    // Passphrase change state
    const [oldPass, setOldPass] = useState('');
    const [newPass, setNewPass] = useState('');
    const [confirmPass, setConfirmPass] = useState('');
    const [showOld, setShowOld] = useState(false);
    const [showNew, setShowNew] = useState(false);
    const [passError, setPassError] = useState('');
    const [passSuccess, setPassSuccess] = useState(false);

    // Recovery method
    const [switchingMethod, setSwitchingMethod] = useState(false);

    // Reset confirmation
    const [resetConfirm, setResetConfirm] = useState('');

    const config = km.config;
    if (!config) return null;

    const handlePassChange = async () => {
        setPassError('');
        setPassSuccess(false);
        if (!oldPass) return setPassError('Enter current passphrase');
        if (newPass.length < 8) return setPassError('New passphrase must be 8+ characters');
        if (newPass !== confirmPass) return setPassError('New passphrases do not match');
        try {
            await km.updatePassphrase(oldPass, newPass);
            setPassSuccess(true);
            setOldPass('');
            setNewPass('');
            setConfirmPass('');
        } catch (e) {
            setPassError(String(e));
        }
    };

    const handleSwitchMethod = async (m: RecoveryMethod) => {
        setSwitchingMethod(true);
        try {
            await km.switchRecoveryMethod(m);
        } finally {
            setSwitchingMethod(false);
        }
    };

    const handleReset = async () => {
        if (resetConfirm !== 'RESET') return;
        await km.resetVault();
    };

    return (
        <div className="space-y-6 animate-slide-up max-w-2xl mx-auto">
            {/* Header */}
            <div>
                <h2 className="section-title">
                    <Settings size={20} className="text-violet-400" />
                    Vault Settings
                </h2>
                <p className="text-slate-400 text-sm mt-1">Manage your vault configuration and recovery options.</p>
            </div>

            {/* ── Vault info card ── */}
            <div className="card p-5 space-y-4">
                <p className="text-sm font-semibold text-slate-200 flex items-center gap-1.5">
                    <Shield size={15} className="text-violet-400" />
                    Vault Information
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-700/40 space-y-0.5">
                        <p className="text-xs text-slate-500 flex items-center gap-1">
                            <Mail size={10} /> Owner
                        </p>
                        <p className="text-slate-200">{config.email}</p>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-700/40 space-y-0.5">
                        <p className="text-xs text-slate-500 flex items-center gap-1">
                            <Calendar size={10} /> Created
                        </p>
                        <p className="text-slate-200">{formatDate(config.createdAt)}</p>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-700/40 space-y-0.5">
                        <p className="text-xs text-slate-500 flex items-center gap-1">
                            <Shield size={10} /> Recovery Method
                        </p>
                        <p className="text-slate-200 capitalize">{config.recoveryMethod}</p>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-700/40 space-y-0.5">
                        <p className="text-xs text-slate-500">Argon2id Salt (preview)</p>
                        <p className="font-mono text-xs text-violet-300">
                            {truncateKey(config.saltHex, 10, 10)}
                        </p>
                    </div>
                </div>

                {config.guardians && config.guardians.length > 0 && (
                    <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-700/40 space-y-1">
                        <p className="text-xs text-slate-500 flex items-center gap-1">
                            <Users size={10} /> Guardians
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {config.guardians.map((g) => (
                                <span key={g.index} className="badge-violet">
                                    {g.name}
                                </span>
                            ))}
                        </div>
                    </div>
                )}

                <div className="status-info text-xs">
                    <Info size={12} className="shrink-0" />
                    The vault key (VK) never appears here — it lives only in memory during the session.
                </div>
            </div>

            {/* ── Recovery method switcher ── */}
            <div className="card p-5 space-y-4">
                <p className="text-sm font-semibold text-slate-200">Switch Recovery Method</p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                        [
                            { id: 'platform' as RecoveryMethod, icon: <LifeBuoy size={16} />, label: 'Platform' },
                            { id: 'social' as RecoveryMethod, icon: <Users size={16} />, label: 'Social' },
                            { id: 'both' as RecoveryMethod, icon: <Shield size={16} />, label: 'Both' },
                        ] as const
                    ).map((opt) => (
                        <button
                            key={opt.id}
                            onClick={() => handleSwitchMethod(opt.id)}
                            disabled={switchingMethod || config.recoveryMethod === opt.id}
                            className={`flex items-center gap-2 p-3 rounded-xl border text-sm transition-all ${config.recoveryMethod === opt.id
                                    ? 'bg-violet-600/20 border-violet-500/50 text-violet-300 cursor-default'
                                    : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:border-slate-600 hover:text-slate-200 disabled:opacity-50'
                                }`}
                        >
                            {opt.icon}
                            {opt.label}
                            {config.recoveryMethod === opt.id && (
                                <CheckCircle2 size={14} className="ml-auto" />
                            )}
                        </button>
                    ))}
                </div>

                <p className="text-xs text-slate-500">
                    Switching to "social" requires guardians to be configured. Switching to "platform"
                    re-derives the platform recovery key.
                </p>
            </div>

            {/* ── Change passphrase ── */}
            <div className="card p-5 space-y-4">
                <button
                    onClick={() => setShowPassChange((v) => !v)}
                    className="w-full flex items-center justify-between text-sm font-semibold text-slate-200"
                >
                    <span className="flex items-center gap-1.5">
                        <KeyRound size={15} className="text-violet-400" />
                        Change Passphrase
                    </span>
                    <span className="text-slate-500 text-xs">{showPassChange ? '▲' : '▼'}</span>
                </button>

                {showPassChange && (
                    <div className="space-y-3 animate-slide-up">
                        <div>
                            <label className="label text-xs">Current passphrase</label>
                            <div className="relative">
                                <input
                                    className="input pr-10"
                                    type={showOld ? 'text' : 'password'}
                                    placeholder="Current passphrase"
                                    value={oldPass}
                                    onChange={(e) => setOldPass(e.target.value)}
                                />
                                <button
                                    onClick={() => setShowOld((v) => !v)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                                >
                                    {showOld ? <EyeOff size={14} /> : <Eye size={14} />}
                                </button>
                            </div>
                        </div>

                        <div>
                            <label className="label text-xs">New passphrase</label>
                            <div className="relative">
                                <input
                                    className="input pr-10"
                                    type={showNew ? 'text' : 'password'}
                                    placeholder="12+ word phrase recommended"
                                    value={newPass}
                                    onChange={(e) => setNewPass(e.target.value)}
                                />
                                <button
                                    onClick={() => setShowNew((v) => !v)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                                >
                                    {showNew ? <EyeOff size={14} /> : <Eye size={14} />}
                                </button>
                            </div>
                        </div>

                        <div>
                            <label className="label text-xs">Confirm new passphrase</label>
                            <input
                                className="input"
                                type="password"
                                placeholder="Re-enter new passphrase"
                                value={confirmPass}
                                onChange={(e) => setConfirmPass(e.target.value)}
                            />
                        </div>

                        {passError && (
                            <div className="status-error text-sm">
                                <AlertCircle size={14} className="shrink-0" />
                                {passError}
                            </div>
                        )}

                        {passSuccess && (
                            <div className="status-success text-sm">
                                <CheckCircle2 size={14} className="shrink-0" />
                                Passphrase updated successfully!
                            </div>
                        )}

                        <button
                            onClick={handlePassChange}
                            disabled={km.isLoading}
                            className="btn-primary"
                        >
                            {km.isLoading ? (
                                <RefreshCw size={15} className="animate-spin" />
                            ) : (
                                <KeyRound size={15} />
                            )}
                            Update Passphrase
                        </button>
                    </div>
                )}
            </div>

            {/* ── Danger zone ── */}
            <div className="card border-red-500/20 p-5 space-y-4">
                <button
                    onClick={() => setShowReset((v) => !v)}
                    className="w-full flex items-center justify-between text-sm font-semibold text-red-400"
                >
                    <span className="flex items-center gap-1.5">
                        <Trash2 size={15} />
                        Danger Zone — Reset Vault
                    </span>
                    <span className="text-slate-500 text-xs">{showReset ? '▲' : '▼'}</span>
                </button>

                {showReset && (
                    <div className="space-y-3 animate-slide-up">
                        <div className="status-error text-sm">
                            <AlertCircle size={14} className="shrink-0" />
                            <span>
                                This will <strong>permanently delete</strong> your vault config and all
                                encrypted files from IndexedDB. This action cannot be undone.
                            </span>
                        </div>

                        <div>
                            <label className="label text-xs text-red-400">
                                Type <span className="font-mono font-bold">RESET</span> to confirm
                            </label>
                            <input
                                className="input border-red-500/40 focus:ring-red-500/50"
                                placeholder="RESET"
                                value={resetConfirm}
                                onChange={(e) => setResetConfirm(e.target.value)}
                            />
                        </div>

                        <button
                            onClick={handleReset}
                            disabled={resetConfirm !== 'RESET'}
                            className="btn-danger"
                        >
                            <Trash2 size={15} />
                            Permanently Reset Vault
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
