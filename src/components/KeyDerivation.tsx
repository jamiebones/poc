/**
 * components/KeyDerivation.tsx
 *
 * Handles two screens:
 *   mode="setup"  — Create a new vault (email, passphrase, recovery method choice)
 *   mode="unlock" — Unlock an existing vault (passphrase only)
 *
 * Cryptography performed:
 *   Setup:  generateSalt → Argon2id(passphrase, salt) → lockVaultKey → (split / platformWrap)
 *   Unlock: Argon2id(passphrase, salt) → unlockVaultKey → verifyVaultKey
 */
import { useState } from 'react';
import {
    Shield,
    Eye,
    EyeOff,
    KeyRound,
    UserPlus,
    AlertCircle,
    Info,
    CheckCircle2,
    Users,
    LifeBuoy,
    Lock,
} from 'lucide-react';
import type { UseKeyManagement } from '../hooks/useKeyManagement';
import type { RecoveryMethod } from '../types';
import {
    ARGON2_TIME_COST,
    ARGON2_MEMORY_COST_KIB,
    ARGON2_PARALLELISM,
} from '../lib/crypto';

// ─────────────────────────────────────────────────────────────────────────────
// Passphrase strength meter (purely for UX — not security)
// ─────────────────────────────────────────────────────────────────────────────

function passphraseStrength(p: string): { score: number; label: string; colour: string } {
    const words = p.trim().split(/\s+/).filter(Boolean).length;
    const len = p.length;
    if (len === 0) return { score: 0, label: '', colour: 'bg-slate-700' };
    if (words >= 12 || len >= 60) return { score: 4, label: 'Very strong', colour: 'bg-emerald-500' };
    if (words >= 6 || len >= 30) return { score: 3, label: 'Strong', colour: 'bg-emerald-400' };
    if (words >= 3 || len >= 16) return { score: 2, label: 'Fair', colour: 'bg-amber-400' };
    return { score: 1, label: 'Weak', colour: 'bg-red-500' };
}

// ─────────────────────────────────────────────────────────────────────────────
// Guardian input row
// ─────────────────────────────────────────────────────────────────────────────

interface GuardianInput {
    name: string;
    email: string;
}

function GuardianRow({
    idx,
    value,
    onChange,
}: {
    idx: number;
    value: GuardianInput;
    onChange: (v: GuardianInput) => void;
}) {
    return (
        <div className="flex gap-2 items-center">
            <span className="w-6 h-6 rounded-full bg-violet-600/20 border border-violet-600/40 text-violet-400 text-xs flex items-center justify-center shrink-0 font-mono">
                {idx + 1}
            </span>
            <input
                className="input flex-1"
                placeholder="Guardian name"
                value={value.name}
                onChange={(e) => onChange({ ...value, name: e.target.value })}
            />
            <input
                className="input flex-1"
                placeholder="guardian@email.com"
                type="email"
                value={value.email}
                onChange={(e) => onChange({ ...value, email: e.target.value })}
            />
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Setup screen
// ─────────────────────────────────────────────────────────────────────────────

function SetupScreen({ km }: { km: UseKeyManagement }) {
    const [email, setEmail] = useState('');
    const [passphrase, setPassphrase] = useState('');
    const [confirm, setConfirm] = useState('');
    const [showPass, setShowPass] = useState(false);
    const [recoveryMethod, setRecoveryMethod] = useState<RecoveryMethod>('platform');
    const [guardians, setGuardians] = useState<GuardianInput[]>([
        { name: '', email: '' },
        { name: '', email: '' },
        { name: '', email: '' },
    ]);
    const [error, setError] = useState('');

    const strength = passphraseStrength(passphrase);
    const passMatch = passphrase.length === 0 || passphrase === confirm;

    const showShamir = recoveryMethod === 'social' || recoveryMethod === 'both';

    const addGuardian = () =>
        setGuardians((g) => (g.length < 5 ? [...g, { name: '', email: '' }] : g));

    const removeGuardian = (i: number) =>
        setGuardians((g) => g.filter((_, idx) => idx !== i));

    const handleSubmit = async () => {
        setError('');
        if (!email) return setError('Email is required');
        if (passphrase.length < 8) return setError('Passphrase must be at least 8 characters');
        if (passphrase !== confirm) return setError('Passphrases do not match');

        if (showShamir) {
            const filled = guardians.filter((g) => g.name && g.email);
            if (filled.length < 3) return setError('Add at least 3 guardians for social recovery');
        }

        try {
            await km.createVault({
                email,
                passphrase,
                recoveryMethod,
                guardianInputs: showShamir ? guardians.filter((g) => g.name && g.email) : undefined,
            });
        } catch (e) {
            setError(String(e));
        }
    };

    return (
        <div className="max-w-xl mx-auto space-y-6 animate-slide-up">
            {/* Hero */}
            <div className="text-center space-y-2 pb-2">
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-600 to-violet-800 flex items-center justify-center mx-auto shadow-xl shadow-violet-900/50 animate-pulse-glow">
                    <Shield size={32} className="text-white" />
                </div>
                <h2 className="text-2xl font-bold text-slate-100">Create your vault</h2>
                <p className="text-slate-400 text-sm max-w-sm mx-auto">
                    Your passphrase never leaves this browser. All keys are derived and used
                    entirely client-side.
                </p>
            </div>

            {/* Security notice */}
            <div className="status-info text-xs">
                <Info size={13} className="shrink-0" />
                <span>
                    Key derivation uses <strong>Argon2id</strong> (time={ARGON2_TIME_COST},
                    mem={ARGON2_MEMORY_COST_KIB / 1024} MiB, p={ARGON2_PARALLELISM}) ·&nbsp;
                    Encryption uses <strong>AES-GCM-256</strong> · Sub-keys via{' '}
                    <strong>HKDF-SHA256</strong>
                </span>
            </div>

            {/* Form card */}
            <div className="card p-6 space-y-5">
                {/* Email */}
                <div>
                    <label className="label">Email address</label>
                    <input
                        className="input"
                        type="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                    />
                    <p className="text-xs text-slate-500 mt-1">
                        Used for platform recovery key derivation (never sent to any server in this POC).
                    </p>
                </div>

                {/* Passphrase */}
                <div>
                    <label className="label">Vault passphrase</label>
                    <div className="relative">
                        <input
                            className="input pr-10"
                            type={showPass ? 'text' : 'password'}
                            placeholder="12+ word phrase recommended — e.g. correct horse battery staple…"
                            value={passphrase}
                            onChange={(e) => setPassphrase(e.target.value)}
                        />
                        <button
                            type="button"
                            onClick={() => setShowPass((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                        >
                            {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                    </div>

                    {/* Strength bar */}
                    {passphrase.length > 0 && (
                        <div className="mt-2 space-y-1">
                            <div className="flex gap-1 h-1">
                                {[1, 2, 3, 4].map((s) => (
                                    <div
                                        key={s}
                                        className={`flex-1 rounded-full transition-all duration-300 ${strength.score >= s ? strength.colour : 'bg-slate-700'
                                            }`}
                                    />
                                ))}
                            </div>
                            <p className={`text-xs font-medium`} style={{ color: undefined }}>
                                {strength.score <= 1 ? (
                                    <span className="text-red-400">{strength.label}</span>
                                ) : strength.score === 2 ? (
                                    <span className="text-amber-400">{strength.label}</span>
                                ) : (
                                    <span className="text-emerald-400">{strength.label}</span>
                                )}
                            </p>
                        </div>
                    )}
                </div>

                {/* Confirm passphrase */}
                <div>
                    <label className="label">Confirm passphrase</label>
                    <input
                        className={`input ${!passMatch ? 'border-red-500/50 focus:ring-red-500/50' : ''}`}
                        type="password"
                        placeholder="Re-enter your passphrase"
                        value={confirm}
                        onChange={(e) => setConfirm(e.target.value)}
                    />
                    {!passMatch && (
                        <p className="text-xs text-red-400 mt-1">Passphrases do not match</p>
                    )}
                </div>

                <div className="divider" />

                {/* Recovery method */}
                <div>
                    <label className="label">Recovery method</label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {(
                            [
                                {
                                    id: 'platform' as RecoveryMethod,
                                    icon: <LifeBuoy size={18} />,
                                    title: 'Platform',
                                    desc: 'Simple email recovery',
                                },
                                {
                                    id: 'social' as RecoveryMethod,
                                    icon: <Users size={18} />,
                                    title: 'Social',
                                    desc: 'Guardian-based (Shamir)',
                                },
                                {
                                    id: 'both' as RecoveryMethod,
                                    icon: <Shield size={18} />,
                                    title: 'Both',
                                    desc: 'Maximum resilience',
                                },
                            ] as const
                        ).map((opt) => (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => setRecoveryMethod(opt.id)}
                                className={`flex flex-col gap-1 p-3 rounded-xl border text-left transition-all duration-150 ${recoveryMethod === opt.id
                                        ? 'bg-violet-600/20 border-violet-500/50 text-violet-300'
                                        : 'bg-slate-800/40 border-slate-700/50 text-slate-400 hover:border-slate-600'
                                    }`}
                            >
                                {opt.icon}
                                <span className="text-sm font-semibold">{opt.title}</span>
                                <span className="text-xs opacity-80">{opt.desc}</span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Social recovery — guardian setup */}
                {showShamir && (
                    <div className="space-y-3 p-4 rounded-xl bg-slate-900/60 border border-slate-700/50">
                        <div className="flex items-center justify-between">
                            <p className="text-sm font-medium text-slate-300 flex items-center gap-1.5">
                                <Users size={14} />
                                Guardians ({guardians.length}) — threshold: 3-of-
                                {guardians.length}
                            </p>
                            {guardians.length < 5 && (
                                <button onClick={addGuardian} className="btn-ghost text-xs py-1 px-2">
                                    <UserPlus size={13} />
                                    Add
                                </button>
                            )}
                        </div>

                        <div className="space-y-2">
                            {guardians.map((g, i) => (
                                <div key={i} className="flex gap-2 items-center">
                                    <GuardianRow
                                        idx={i}
                                        value={g}
                                        onChange={(v) =>
                                            setGuardians((prev) => prev.map((x, j) => (j === i ? v : x)))
                                        }
                                    />
                                    {guardians.length > 3 && (
                                        <button
                                            onClick={() => removeGuardian(i)}
                                            className="text-slate-600 hover:text-red-400 transition-colors shrink-0"
                                        >
                                            ×
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>

                        <div className="status-warning text-xs">
                            <AlertCircle size={12} className="shrink-0" />
                            In production each guardian would receive their share by email.
                            Here shares are stored in IndexedDB for the demo.
                        </div>
                    </div>
                )}

                {/* Error */}
                {error && (
                    <div className="status-error text-sm">
                        <AlertCircle size={14} className="shrink-0" />
                        {error}
                    </div>
                )}

                {/* Submit */}
                <button
                    onClick={handleSubmit}
                    disabled={km.isLoading}
                    className="btn-primary w-full py-3 text-base"
                >
                    <KeyRound size={18} />
                    Create Vault
                </button>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Unlock screen
// ─────────────────────────────────────────────────────────────────────────────

function UnlockScreen({ km }: { km: UseKeyManagement }) {
    const [passphrase, setPassphrase] = useState('');
    const [showPass, setShowPass] = useState(false);
    const [error, setError] = useState('');

    const handleUnlock = async () => {
        setError('');
        if (!passphrase) return setError('Enter your passphrase');
        try {
            await km.unlockVault(passphrase);
        } catch (e) {
            setError(String(e));
        }
    };

    return (
        <div className="max-w-md mx-auto space-y-6 animate-slide-up">
            <div className="text-center space-y-2">
                <div className="w-16 h-16 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center mx-auto">
                    <Lock size={28} className="text-amber-400" />
                </div>
                <h2 className="text-2xl font-bold text-slate-100">Unlock vault</h2>
                {km.config?.email && (
                    <p className="text-slate-400 text-sm">
                        Vault registered to <span className="text-slate-300">{km.config.email}</span>
                    </p>
                )}
            </div>

            <div className="card p-6 space-y-4">
                <div>
                    <label className="label">Passphrase</label>
                    <div className="relative">
                        <input
                            className="input pr-10"
                            type={showPass ? 'text' : 'password'}
                            placeholder="Enter your vault passphrase"
                            value={passphrase}
                            onChange={(e) => setPassphrase(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleUnlock()}
                            autoFocus
                        />
                        <button
                            type="button"
                            onClick={() => setShowPass((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                        >
                            {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                    </div>
                </div>

                <div className="status-info text-xs">
                    <Info size={12} className="shrink-0" />
                    Argon2id derivation will take 1–3 s — this is intentional for security.
                </div>

                {error && (
                    <div className="status-error text-sm">
                        <AlertCircle size={14} className="shrink-0" />
                        {error}
                    </div>
                )}

                <button
                    onClick={handleUnlock}
                    disabled={km.isLoading}
                    className="btn-primary w-full py-3"
                >
                    <CheckCircle2 size={18} />
                    Unlock Vault
                </button>
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Public export — picks mode based on prop
// ─────────────────────────────────────────────────────────────────────────────

export function KeyDerivation({
    km,
    mode,
}: {
    km: UseKeyManagement;
    mode: 'setup' | 'unlock';
}) {
    return mode === 'setup' ? <SetupScreen km={km} /> : <UnlockScreen km={km} />;
}
