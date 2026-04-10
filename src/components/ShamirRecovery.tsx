/**
 * components/ShamirRecovery.tsx
 *
 * Demonstrates Shamir's Secret Sharing recovery flow.
 *
 * This screen simulates the recovery process where a user collects shares from
 * their guardians and reconstructs the vault key.
 *
 * Real production flow:
 *   1. User contacts guardians (out-of-band: email, phone, etc.)
 *   2. Each guardian looks up their share (stored in their email or secure app)
 *   3. Guardian provides their share (hex string) to the user
 *   4. User enters ≥ threshold shares into this screen
 *   5. Shamir.combine() reconstructs the vault key
 *   6. User sets a new passphrase and re-locks the vault
 *
 * POC simulation:
 *   Guardian shares are stored in IndexedDB (config.guardians[*].shareHex).
 *   The user "copies" shares from the guardian table to simulate receiving them.
 *
 * SECURITY NOTE:
 *   In production, shares should NEVER be stored anywhere the vault owner controls.
 *   Each guardian should hold their share independently.
 */
import { useState } from 'react';
import {
    Users,
    Copy,
    CheckCircle2,
    AlertCircle,
    Info,
    Eye,
    EyeOff,
    KeyRound,
    RefreshCw,
    ArrowRight,
    Shield,
} from 'lucide-react';
import { SHAMIR_THRESHOLD } from '../lib/crypto';
import type { UseKeyManagement } from '../hooks/useKeyManagement';


type Step = 1 | 2 | 3 | 'done';

export function ShamirRecovery({ km }: { km: UseKeyManagement }) {
    const guardians = km.config?.guardians ?? [];
    const hasEnoughGuardians = guardians.length >= SHAMIR_THRESHOLD;

    const [step, setStep] = useState<Step>(1);
    const [shareInputs, setShareInputs] = useState<string[]>(
        Array(SHAMIR_THRESHOLD).fill(''),
    );
    const [newPass, setNewPass] = useState('');
    const [confirmPass, setConfirmPass] = useState('');
    const [showPass, setShowPass] = useState(false);
    const [error, setError] = useState('');
    const [revealedShares, setRevealedShares] = useState<Set<number>>(new Set());
    const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

    const toggleReveal = (idx: number) => {
        setRevealedShares((prev) => {
            const next = new Set(prev);
            next.has(idx) ? next.delete(idx) : next.add(idx);
            return next;
        });
    };

    const copyShare = (shareHex: string, idx: number) => {
        navigator.clipboard.writeText(shareHex).catch(() => { });
        setCopiedIdx(idx);
        setTimeout(() => setCopiedIdx(null), 2000);
    };

    const pasteShare = (guardianShareHex: string, slotIdx: number) => {
        setShareInputs((prev) => prev.map((v, i) => (i === slotIdx ? guardianShareHex : v)));
    };

    const filledShares = shareInputs.filter((s) => s.trim().length > 0);

    const handleReconstruct = async () => {
        setError('');
        if (filledShares.length < SHAMIR_THRESHOLD) {
            return setError(`Need at least ${SHAMIR_THRESHOLD} shares — have ${filledShares.length}`);
        }
        if (newPass.length < 8) return setError('New passphrase must be at least 8 characters');
        if (newPass !== confirmPass) return setError('Passphrases do not match');

        try {
            await km.shamirRecovery(filledShares, newPass);
            setStep('done');
        } catch (e) {
            setError(String(e));
        }
    };

    const reset = () => {
        setStep(1);
        setShareInputs(Array(SHAMIR_THRESHOLD).fill(''));
        setNewPass('');
        setConfirmPass('');
        setError('');
        setRevealedShares(new Set());
    };

    const addShareSlot = () =>
        setShareInputs((p) => (p.length < guardians.length ? [...p, ''] : p));

    const removeShareSlot = (i: number) =>
        setShareInputs((p) => p.filter((_, idx) => idx !== i));

    const steps = [
        { n: 1 as Step, label: 'Collect shares' },
        { n: 2 as Step, label: 'Enter shares' },
        { n: 3 as Step, label: 'Set passphrase' },
    ];

    return (
        <div className="space-y-6 animate-slide-up max-w-2xl mx-auto">
            {/* Header */}
            <div>
                <h2 className="section-title">
                    <Users size={20} className="text-violet-400" />
                    Social Recovery (Shamir {SHAMIR_THRESHOLD}-of-{guardians.length || '?'})
                </h2>
                <p className="text-slate-400 text-sm mt-1">
                    Reconstruct your vault key from guardian shares — no single party has the full key.
                </p>
            </div>

            {!km.config?.guardians && (
                <div className="status-warning text-sm">
                    <AlertCircle size={14} className="shrink-0" />
                    Social recovery is not set up for this vault. Add guardians in the Settings or
                    Social tab while the vault is unlocked.
                </div>
            )}

            {km.config?.guardians && !hasEnoughGuardians && (
                <div className="status-warning text-sm">
                    <AlertCircle size={14} className="shrink-0" />
                    Only {guardians.length} guardian(s) configured — need at least 3 for recovery.
                </div>
            )}

            {/* Step indicator */}
            {step !== 'done' && hasEnoughGuardians && (
                <div className="flex items-center gap-2">
                    {steps.map((s, i) => (
                        <div key={s.n} className="flex items-center gap-2">
                            <div
                                className={
                                    step === s.n
                                        ? 'step-dot-active'
                                        : (step as number) > (s.n as number)
                                            ? 'step-dot-done'
                                            : 'step-dot-idle'
                                }
                            >
                                {(step as number) > (s.n as number) ? '✓' : s.n}
                            </div>
                            <span
                                className={`text-sm hidden sm:block ${step === s.n ? 'text-violet-300 font-medium' : 'text-slate-500'
                                    }`}
                            >
                                {s.label}
                            </span>
                            {i < steps.length - 1 && (
                                <ArrowRight size={14} className="text-slate-700 mx-1" />
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* Security note */}
            <div className="status-info text-xs">
                <Shield size={13} className="shrink-0" />
                <span>
                    Shares are combined using <strong>Shamir's Secret Sharing</strong> (GF(2⁸) finite field).
                    Any {SHAMIR_THRESHOLD} of {guardians.length || 'N'} shares reconstruct the vault key.
                    Fewer than {SHAMIR_THRESHOLD} shares reveal <em>zero information</em> about the key.
                </span>
            </div>

            {hasEnoughGuardians && step !== 'done' && (
                <>
                    {/* ── Step 1: Guardian share table ── */}
                    {(step === 1 || step === 2) && (
                        <div className="card p-5 space-y-4">
                            <p className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                                <Users size={15} className="text-violet-400" />
                                Registered guardians
                            </p>
                            <p className="text-xs text-slate-500">
                                Contact each guardian and ask for their share. In production they would have
                                received it by email. Here you can copy it directly from the table below.
                            </p>

                            <div className="space-y-2">
                                {guardians.map((g, i) => (
                                    <div
                                        key={g.index}
                                        className="flex items-center gap-3 p-3 rounded-xl bg-slate-900/60 border border-slate-700/40"
                                    >
                                        <span className="step-dot-idle text-[11px]">{g.index}</span>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-slate-200">{g.name}</p>
                                            <p className="text-xs text-slate-500">{g.email}</p>
                                            {revealedShares.has(i) && (
                                                <p className="font-mono text-[10px] text-violet-300 break-all mt-1 animate-fade-in">
                                                    {g.shareHex}
                                                </p>
                                            )}
                                        </div>
                                        <div className="flex gap-1.5 shrink-0">
                                            <button
                                                onClick={() => toggleReveal(i)}
                                                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 transition-colors"
                                                title="Reveal share"
                                            >
                                                {revealedShares.has(i) ? <EyeOff size={13} /> : <Eye size={13} />}
                                            </button>
                                            <button
                                                onClick={() => copyShare(g.shareHex, i)}
                                                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 transition-colors"
                                                title="Copy share to clipboard"
                                            >
                                                {copiedIdx === i ? (
                                                    <CheckCircle2 size={13} className="text-emerald-400" />
                                                ) : (
                                                    <Copy size={13} />
                                                )}
                                            </button>
                                            <button
                                                onClick={() => {
                                                    // Find an empty slot and paste there
                                                    const emptyIdx = shareInputs.findIndex((s) => !s.trim());
                                                    if (emptyIdx >= 0) pasteShare(g.shareHex, emptyIdx);
                                                    else if (shareInputs.length < guardians.length) {
                                                        setShareInputs((p) => [...p, g.shareHex]);
                                                    }
                                                    setStep(2);
                                                }}
                                                className="btn-ghost text-xs py-1.5 px-2.5"
                                                title="Paste this share into input form"
                                            >
                                                Use ↓
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <button
                                onClick={() => setStep(2)}
                                className="btn-primary w-full"
                            >
                                <ArrowRight size={16} />
                                Continue — Enter shares manually
                            </button>
                        </div>
                    )}

                    {/* ── Step 2: Enter share hex inputs ── */}
                    {step === 2 && (
                        <div className="card p-5 space-y-4 animate-slide-up">
                            <p className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                                <KeyRound size={15} className="text-violet-400" />
                                Enter {SHAMIR_THRESHOLD}+ guardian shares
                            </p>

                            <div className="space-y-2">
                                {shareInputs.map((share, i) => (
                                    <div key={i} className="flex gap-2 items-center">
                                        <span className="step-dot-idle text-[11px] shrink-0">{i + 1}</span>
                                        <input
                                            className="input-mono flex-1 py-2.5 text-xs"
                                            placeholder="Guardian share hex (paste from clipboard or guardian email)"
                                            value={share}
                                            onChange={(e) =>
                                                setShareInputs((p) => p.map((v, idx) => (idx === i ? e.target.value.trim() : v)))
                                            }
                                        />
                                        {share && (
                                            <span className="text-xs text-emerald-400 shrink-0">
                                                <CheckCircle2 size={14} />
                                            </span>
                                        )}
                                        {shareInputs.length > SHAMIR_THRESHOLD && (
                                            <button
                                                onClick={() => removeShareSlot(i)}
                                                className="text-slate-600 hover:text-red-400 shrink-0 text-lg leading-none"
                                            >
                                                ×
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>

                            {shareInputs.length < guardians.length && (
                                <button onClick={addShareSlot} className="btn-ghost text-xs py-1.5 w-full">
                                    + Add another share slot
                                </button>
                            )}

                            <div className="flex items-center justify-between text-xs text-slate-500">
                                <span>
                                    Filled: {filledShares.length} / {shareInputs.length} slots
                                </span>
                                <span>
                                    Need: {SHAMIR_THRESHOLD} minimum
                                </span>
                            </div>

                            {filledShares.length >= SHAMIR_THRESHOLD && (
                                <button onClick={() => setStep(3)} className="btn-primary w-full">
                                    <ArrowRight size={16} />
                                    Continue — Set new passphrase
                                </button>
                            )}
                        </div>
                    )}

                    {/* ── Step 3: New passphrase ── */}
                    {step === 3 && (
                        <div className="card p-5 space-y-4 animate-slide-up">
                            <p className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                                <KeyRound size={15} className="text-violet-400" />
                                Set new passphrase
                            </p>

                            <div className="status-info text-xs">
                                <Info size={13} className="shrink-0" />
                                Vault key will be reconstructed from shares, then re-locked under your new
                                passphrase. Old shares become invalid — new ones are issued to guardians.
                            </div>

                            <div>
                                <label className="label">New passphrase</label>
                                <div className="relative">
                                    <input
                                        className="input pr-10"
                                        type={showPass ? 'text' : 'password'}
                                        placeholder="12+ word phrase recommended"
                                        value={newPass}
                                        onChange={(e) => setNewPass(e.target.value)}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPass((v) => !v)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                                    >
                                        {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                                    </button>
                                </div>
                            </div>

                            <div>
                                <label className="label">Confirm passphrase</label>
                                <input
                                    className="input"
                                    type="password"
                                    placeholder="Re-enter passphrase"
                                    value={confirmPass}
                                    onChange={(e) => setConfirmPass(e.target.value)}
                                />
                            </div>

                            {error && (
                                <div className="status-error text-sm">
                                    <AlertCircle size={14} className="shrink-0" />
                                    {error}
                                </div>
                            )}

                            <button
                                onClick={handleReconstruct}
                                disabled={km.isLoading}
                                className="btn-primary w-full"
                            >
                                {km.isLoading ? (
                                    <RefreshCw size={16} className="animate-spin" />
                                ) : (
                                    <Users size={16} />
                                )}
                                Reconstruct & Recover
                            </button>
                        </div>
                    )}
                </>
            )}

            {/* ── Done ── */}
            {step === 'done' && (
                <div className="card p-6 text-center space-y-4 animate-slide-up">
                    <div className="w-14 h-14 rounded-2xl bg-emerald-600/20 border border-emerald-600/40 flex items-center justify-center mx-auto">
                        <CheckCircle2 size={28} className="text-emerald-400" />
                    </div>
                    <h3 className="text-lg font-semibold text-slate-100">Vault Recovered!</h3>
                    <p className="text-slate-400 text-sm">
                        Vault key was reconstructed from {filledShares.length} guardian shares and your
                        vault is now unlocked with the new passphrase.
                    </p>
                    <div className="status-info text-xs text-left">
                        <Info size={13} className="shrink-0" />
                        New shares have been issued. Please notify your guardians to replace their old
                        shares with the new ones shown in the Guardians tab.
                    </div>
                    <button onClick={reset} className="btn-secondary">
                        <RefreshCw size={15} />
                        Run again
                    </button>
                </div>
            )}
        </div>
    );
}
