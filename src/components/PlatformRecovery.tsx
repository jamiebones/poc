/**
 * components/PlatformRecovery.tsx
 *
 * Simulates the "forgot passphrase → platform-managed recovery" flow.
 *
 * Real production flow:
 *   1. User requests recovery → POST /api/recovery/initiate (email)
 *   2. Server sends a time-limited OTP to the verified email address
 *   3. User enters OTP → POST /api/recovery/verify
 *   4. Server returns the wrapped vault key blob (after verifying identity)
 *   5. Browser derives platform recovery key → unwraps VK → re-wraps under new passphrase
 *
 * POC simulation:
 *   Steps 1–3 are simulated with a hardcoded "OTP" and setTimeout delays.
 *   Step 4 uses the locally stored platformLockedKey from IndexedDB.
 *   Step 5 runs entirely in the browser using crypto.ts primitives.
 *
 * SECURITY NOTE:
 *   The platform pepper used in derivePlatformRecoveryKey() must be a server-side
 *   secret in production. Here it is embedded in client code purely for the demo.
 */
import { useState } from 'react';
import {
    LifeBuoy,
    Mail,
    KeyRound,
    CheckCircle2,
    AlertCircle,
    Info,
    Eye,
    EyeOff,
    ArrowRight,
    RefreshCw,
    Server,
    Lock,
} from 'lucide-react';
import type { UseKeyManagement } from '../hooks/useKeyManagement';

const SIM_OTP = '847261'; // hard-coded simulation OTP

type Step = 1 | 2 | 3 | 'done';

export function PlatformRecovery({ km }: { km: UseKeyManagement }) {
    const [step, setStep] = useState<Step>(1);
    const [email, setEmail] = useState(km.config?.email ?? '');
    const [otpInput, setOtpInput] = useState('');
    const [newPass, setNewPass] = useState('');
    const [confirmPass, setConfirmPass] = useState('');
    const [showPass, setShowPass] = useState(false);
    const [error, setError] = useState('');
    const [simLoading, setSimLoading] = useState(false);
    const [otpRevealed, setOtpRevealed] = useState(false);

    // ── Step 1: Send recovery email ──────────────────────────────────────────
    const handleSendOtp = async () => {
        setError('');
        if (!email) return setError('Enter your email address');
        if (!km.config?.platformLockedKey) {
            return setError(
                'Platform recovery is not enabled for this vault. Use social recovery instead.',
            );
        }
        setSimLoading(true);
        // Simulate network call to /api/recovery/initiate
        await new Promise((r) => setTimeout(r, 1500));
        setSimLoading(false);
        setStep(2);
    };

    // ── Step 2: Verify OTP ──────────────────────────────────────────────────
    const handleVerifyOtp = async () => {
        setError('');
        if (!otpInput) return setError('Enter the OTP from your email');
        if (otpInput.trim() !== SIM_OTP) return setError('Incorrect OTP — hint: ' + SIM_OTP);
        setSimLoading(true);
        await new Promise((r) => setTimeout(r, 800));
        setSimLoading(false);
        setStep(3);
    };

    // ── Step 3: Set new passphrase & recover ────────────────────────────────
    const handleRecover = async () => {
        setError('');
        if (newPass.length < 8) return setError('New passphrase must be at least 8 characters');
        if (newPass !== confirmPass) return setError('Passphrases do not match');
        try {
            await km.platformRecovery(email, newPass);
            setStep('done');
        } catch (e) {
            setError(String(e));
        }
    };

    const reset = () => {
        setStep(1);
        setEmail(km.config?.email ?? '');
        setOtpInput('');
        setNewPass('');
        setConfirmPass('');
        setError('');
        setOtpRevealed(false);
    };

    // ─────────────────────────────────────────────────────────────────────────
    const steps = [
        { n: 1 as Step, label: 'Request' },
        { n: 2 as Step, label: 'Verify' },
        { n: 3 as Step, label: 'Restore' },
    ];

    return (
        <div className="space-y-6 animate-slide-up max-w-lg mx-auto">
            {/* Header */}
            <div>
                <h2 className="section-title">
                    <LifeBuoy size={20} className="text-violet-400" />
                    Platform-Managed Recovery
                </h2>
                <p className="text-slate-400 text-sm mt-1">
                    Recover your vault without your passphrase via email identity verification.
                </p>
            </div>

            {/* Status note */}
            {km.config && !km.config.platformLockedKey && (
                <div className="status-warning text-sm">
                    <AlertCircle size={14} className="shrink-0" />
                    Platform recovery is not enabled for this vault. Enable it in Settings.
                </div>
            )}

            {/* Step indicator */}
            {step !== 'done' && (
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

            {/* Production note */}
            <div className="status-info text-xs">
                <Server size={13} className="shrink-0" />
                <span>
                    <strong>IN PRODUCTION:</strong> Steps 1–2 call{' '}
                    <span className="font-mono">/api/recovery/initiate</span> and{' '}
                    <span className="font-mono">/api/recovery/verify</span>. The platform pepper stays
                    server-side. Here everything runs in the browser for the POC.
                </span>
            </div>

            {/* ── Step 1 ── */}
            {step === 1 && (
                <div className="card p-5 space-y-4 animate-slide-up">
                    <p className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                        <Mail size={15} className="text-violet-400" />
                        Step 1 — Request recovery email
                    </p>
                    <div>
                        <label className="label">Email address</label>
                        <input
                            className="input"
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="your-registered@email.com"
                        />
                    </div>

                    {error && (
                        <div className="status-error text-sm">
                            <AlertCircle size={14} className="shrink-0" />
                            {error}
                        </div>
                    )}

                    <button
                        onClick={handleSendOtp}
                        disabled={simLoading}
                        className="btn-primary w-full"
                    >
                        {simLoading ? (
                            <RefreshCw size={16} className="animate-spin" />
                        ) : (
                            <Mail size={16} />
                        )}
                        {simLoading ? 'Sending…' : 'Send Recovery Email'}
                    </button>
                </div>
            )}

            {/* ── Step 2 ── */}
            {step === 2 && (
                <div className="card p-5 space-y-4 animate-slide-up">
                    <p className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                        <KeyRound size={15} className="text-violet-400" />
                        Step 2 — Verify OTP
                    </p>

                    {/* Simulated email receipt */}
                    <div className="rounded-xl border border-slate-700/50 bg-slate-900/50 p-4 space-y-2">
                        <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">
                            📧 Simulated Email Received
                        </p>
                        <p className="text-sm text-slate-300">
                            From: <span className="text-violet-400">noreply@devault.app</span>
                        </p>
                        <p className="text-sm text-slate-300">
                            Subject: Your DeVault recovery code
                        </p>
                        <div className="divider" />
                        <p className="text-sm text-slate-400">
                            Your one-time recovery code is:
                        </p>
                        <div className="flex items-center gap-3">
                            <span className="font-mono text-2xl font-bold tracking-widest text-violet-300">
                                {otpRevealed ? SIM_OTP : '• • • • • •'}
                            </span>
                            <button
                                onClick={() => setOtpRevealed((v) => !v)}
                                className="text-slate-500 hover:text-slate-300 text-xs"
                            >
                                {otpRevealed ? <EyeOff size={14} /> : <Eye size={14} />}
                            </button>
                        </div>
                        <p className="text-xs text-slate-600">Valid for 15 minutes (simulated)</p>
                    </div>

                    <div>
                        <label className="label">Enter OTP</label>
                        <input
                            className="input font-mono text-center text-xl tracking-widest"
                            maxLength={6}
                            placeholder="000000"
                            value={otpInput}
                            onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                        />
                    </div>

                    {error && (
                        <div className="status-error text-sm">
                            <AlertCircle size={14} className="shrink-0" />
                            {error}
                        </div>
                    )}

                    <button
                        onClick={handleVerifyOtp}
                        disabled={simLoading || otpInput.length !== 6}
                        className="btn-primary w-full"
                    >
                        {simLoading ? <RefreshCw size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                        Verify Code
                    </button>
                </div>
            )}

            {/* ── Step 3 ── */}
            {step === 3 && (
                <div className="card p-5 space-y-4 animate-slide-up">
                    <p className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                        <Lock size={15} className="text-violet-400" />
                        Step 3 — Set new passphrase
                    </p>

                    <div className="status-success text-xs">
                        <CheckCircle2 size={13} className="shrink-0" />
                        Identity verified — vault key recovered. Set a new passphrase to re-lock your vault.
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
                        <label className="label">Confirm new passphrase</label>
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
                        onClick={handleRecover}
                        disabled={km.isLoading}
                        className="btn-primary w-full"
                    >
                        {km.isLoading ? (
                            <RefreshCw size={16} className="animate-spin" />
                        ) : (
                            <KeyRound size={16} />
                        )}
                        Recover & Unlock Vault
                    </button>
                </div>
            )}

            {/* ── Done ── */}
            {step === 'done' && (
                <div className="card p-6 text-center space-y-4 animate-slide-up">
                    <div className="w-14 h-14 rounded-2xl bg-emerald-600/20 border border-emerald-600/40 flex items-center justify-center mx-auto">
                        <CheckCircle2 size={28} className="text-emerald-400" />
                    </div>
                    <h3 className="text-lg font-semibold text-slate-100">Vault Recovered!</h3>
                    <p className="text-slate-400 text-sm">
                        Your vault key was recovered via the platform path and your vault is now unlocked
                        with the new passphrase.
                    </p>
                    <div className="status-info text-xs text-left">
                        <Info size={13} className="shrink-0" />
                        All encrypted files are intact — the vault key never changed, only its passphrase
                        wrapping was updated.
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
