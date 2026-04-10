/**
 * App.tsx — Root component with tab-based navigation
 *
 * Navigation state machine:
 *   uninitialized → shows "Setup" tab only
 *   locked        → shows "Unlock" tab only
 *   unlocked      → shows Upload / Library / Recovery / Settings tabs
 */
import { useState, useEffect } from 'react';
import {
    Shield,
    Lock,
    Unlock,
    Upload,
    FolderOpen,
    LifeBuoy,
    Settings,
    Users,
    AlertCircle,
    CheckCircle2,
    Info,
    AlertTriangle,
    X,
    ChevronRight,
    Database,
} from 'lucide-react';

import { useKeyManagement } from './hooks/useKeyManagement';
import { KeyDerivation } from './components/KeyDerivation';
import { EncryptionDemo } from './components/EncryptionDemo';
import { Library } from './components/Library';
import { PlatformRecovery } from './components/PlatformRecovery';
import { ShamirRecovery } from './components/ShamirRecovery';
import { GuardianManager } from './components/GuardianManager';
import { AppSettings } from './components/Settings';
import type { TabId, StatusMessage } from './types';

// ─────────────────────────────────────────────────────────────────────────────
// Toast component
// ─────────────────────────────────────────────────────────────────────────────

function Toast({ msg, onDismiss }: { msg: StatusMessage; onDismiss: () => void }) {
    const icons = {
        info: <Info size={15} className="shrink-0" />,
        success: <CheckCircle2 size={15} className="shrink-0" />,
        warning: <AlertTriangle size={15} className="shrink-0" />,
        error: <AlertCircle size={15} className="shrink-0" />,
    };
    const colours = {
        info: 'bg-slate-800 border-slate-600 text-slate-200',
        success: 'bg-emerald-900/60 border-emerald-600/50 text-emerald-200',
        warning: 'bg-amber-900/60 border-amber-600/50 text-amber-200',
        error: 'bg-red-900/60 border-red-600/50 text-red-200',
    };

    return (
        <div
            className={`flex items-start gap-2.5 px-4 py-3 rounded-xl border text-sm shadow-xl animate-slide-up max-w-sm ${colours[msg.type]}`}
        >
            {icons[msg.type]}
            <span className="flex-1 leading-snug">{msg.text}</span>
            <button onClick={onDismiss} className="opacity-60 hover:opacity-100 transition-opacity ml-1">
                <X size={14} />
            </button>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Tab definitions
// ─────────────────────────────────────────────────────────────────────────────

interface TabDef {
    id: TabId;
    label: string;
    icon: React.ReactNode;
}

const UNLOCKED_TABS: TabDef[] = [
    { id: 'upload', label: 'Upload', icon: <Upload size={16} /> },
    { id: 'library', label: 'Library', icon: <FolderOpen size={16} /> },
    { id: 'platform-recovery', label: 'Recovery', icon: <LifeBuoy size={16} /> },
    { id: 'shamir-recovery', label: 'Social', icon: <Users size={16} /> },
    { id: 'settings', label: 'Settings', icon: <Settings size={16} /> },
];

// ─────────────────────────────────────────────────────────────────────────────
// Main App
// ─────────────────────────────────────────────────────────────────────────────

export default function App() {
    const km = useKeyManagement();
    const [activeTab, setActiveTab] = useState<TabId>('upload');
    const [visibleToasts, setVisibleToasts] = useState<StatusMessage[]>([]);

    // Show latest status messages as toasts (auto-dismiss after 5 s)
    useEffect(() => {
        if (km.statusMessages.length === 0) return;
        const latest = km.statusMessages[0];
        setVisibleToasts((prev) => {
            if (prev.find((t) => t.id === latest.id)) return prev;
            return [latest, ...prev].slice(0, 5);
        });
        const timer = setTimeout(() => {
            setVisibleToasts((prev) => prev.filter((t) => t.id !== latest.id));
        }, 5000);
        return () => clearTimeout(timer);
    }, [km.statusMessages]);

    // When vault first unlocks, go to upload tab
    useEffect(() => {
        if (km.status === 'unlocked') setActiveTab('upload');
        if (km.status === 'locked' || km.status === 'uninitialized') setActiveTab('setup' as TabId);
    }, [km.status]);

    const dismissToast = (id: string) =>
        setVisibleToasts((prev) => prev.filter((t) => t.id !== id));

    // ── Render ──────────────────────────────────────────────────────────────
    return (
        <div className="min-h-screen flex flex-col">
            {/* ── Header ── */}
            <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur sticky top-0 z-40">
                <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
                    {/* Logo */}
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-violet-600 flex items-center justify-center shadow-lg shadow-violet-900/50">
                            <Shield size={18} className="text-white" />
                        </div>
                        <div>
                            <h1 className="font-bold text-slate-100 leading-none text-base">DeVault</h1>
                            <p className="text-[10px] text-slate-500 leading-none mt-0.5 hidden sm:block">
                                Arweave Media Storage POC
                            </p>
                        </div>
                    </div>

                    {/* Status chips */}
                    <div className="flex items-center gap-2 flex-wrap justify-end">
                        {km.status === 'unlocked' && (
                            <>
                                <span className="badge-emerald text-xs">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                    Unlocked
                                </span>
                                {km.config?.recoveryMethod && (
                                    <span className="badge-violet text-xs hidden sm:flex">
                                        <Database size={11} />
                                        {km.config.recoveryMethod}
                                    </span>
                                )}
                                <button
                                    onClick={km.lockVault}
                                    className="btn-secondary text-xs py-1.5 px-3"
                                >
                                    <Lock size={13} />
                                    Lock
                                </button>
                            </>
                        )}
                        {km.status === 'locked' && (
                            <span className="badge-amber">
                                <Lock size={11} />
                                Locked
                            </span>
                        )}
                        {km.status === 'uninitialized' && (
                            <span className="badge-slate">
                                <Shield size={11} />
                                No vault
                            </span>
                        )}
                    </div>
                </div>

                {/* ── Tab navigation (only when unlocked) ── */}
                {km.status === 'unlocked' && (
                    <div className="max-w-5xl mx-auto px-4 flex gap-1 pb-0 overflow-x-auto scrollbar-hide">
                        {UNLOCKED_TABS.map((tab) => (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id)}
                                className={`flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-t-lg border-b-2 transition-all duration-150 shrink-0 ${activeTab === tab.id
                                        ? 'text-violet-400 border-violet-500 bg-violet-500/5'
                                        : 'text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-800/40'
                                    }`}
                            >
                                {tab.icon}
                                {tab.label}
                            </button>
                        ))}
                    </div>
                )}
            </header>

            {/* ── Main content ── */}
            <main className="flex-1 max-w-5xl mx-auto w-full px-4 py-8">
                {/* Loading overlay */}
                {km.isLoading && (
                    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center">
                        <div className="card px-8 py-6 text-center space-y-3">
                            <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin mx-auto" />
                            <p className="text-slate-300 text-sm">
                                {km.statusMessages[0]?.text ?? 'Processing…'}
                            </p>
                            <p className="text-slate-500 text-xs">
                                Argon2id key derivation can take 1–3 seconds
                            </p>
                        </div>
                    </div>
                )}

                {/* Uninitialized — Setup */}
                {km.status === 'uninitialized' && (
                    <div className="animate-fade-in">
                        <KeyDerivation km={km} mode="setup" />
                    </div>
                )}

                {/* Locked — Unlock */}
                {km.status === 'locked' && (
                    <div className="animate-fade-in">
                        <KeyDerivation km={km} mode="unlock" />

                        {/* Quick access to recovery flows */}
                        <div className="mt-6 flex flex-wrap gap-3 justify-center">
                            <button
                                onClick={() => {
                                    km.lockVault(); // stays locked, but forces to recovery view
                                    setActiveTab('platform-recovery');
                                    // Temporarily unlock just the recovery screen
                                }}
                                className="btn-ghost text-sm text-slate-500 hover:text-violet-400"
                            >
                                <LifeBuoy size={14} />
                                Forgot passphrase? Platform recovery
                                <ChevronRight size={14} />
                            </button>
                            <button
                                onClick={() => setActiveTab('shamir-recovery')}
                                className="btn-ghost text-sm text-slate-500 hover:text-violet-400"
                            >
                                <Users size={14} />
                                Social recovery
                                <ChevronRight size={14} />
                            </button>
                        </div>

                        {/* Recovery screens accessible while locked */}
                        {(activeTab === 'platform-recovery' || activeTab === 'shamir-recovery') && (
                            <div className="mt-8 animate-slide-up">
                                {activeTab === 'platform-recovery' && <PlatformRecovery km={km} />}
                                {activeTab === 'shamir-recovery' && <ShamirRecovery km={km} />}
                            </div>
                        )}
                    </div>
                )}

                {/* Unlocked — tab panels */}
                {km.status === 'unlocked' && (
                    <div className="animate-fade-in">
                        {activeTab === 'upload' && <EncryptionDemo km={km} />}
                        {activeTab === 'library' && <Library km={km} />}
                        {activeTab === 'platform-recovery' && <PlatformRecovery km={km} />}
                        {activeTab === 'shamir-recovery' && (
                            <div className="space-y-6">
                                <GuardianManager km={km} />
                                <ShamirRecovery km={km} />
                            </div>
                        )}
                        {activeTab === 'settings' && <AppSettings km={km} />}
                    </div>
                )}
            </main>

            {/* ── Footer ── */}
            <footer className="border-t border-slate-800/50 mt-auto">
                <div className="max-w-5xl mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                    <span>
                        DeVault Key Management POC · All cryptography runs <strong className="text-slate-500">client-side only</strong>
                    </span>
                    <div className="flex items-center gap-4">
                        <span className="flex items-center gap-1">
                            <Unlock size={11} /> Web Crypto API
                        </span>
                        <span className="flex items-center gap-1">
                            <Shield size={11} /> Argon2id + AES-GCM-256
                        </span>
                        <span className="flex items-center gap-1">
                            <Users size={11} /> Shamir SSS 3-of-5
                        </span>
                    </div>
                </div>
            </footer>

            {/* ── Toast container ── */}
            <div className="fixed bottom-6 right-4 z-50 flex flex-col gap-2 items-end pointer-events-none">
                {visibleToasts.map((msg) => (
                    <div key={msg.id} className="pointer-events-auto">
                        <Toast msg={msg} onDismiss={() => dismissToast(msg.id)} />
                    </div>
                ))}
            </div>
        </div>
    );
}
