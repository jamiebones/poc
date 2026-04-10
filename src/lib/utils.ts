/**
 * lib/utils.ts — UI utility helpers
 */
import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
    return twMerge(clsx(inputs));
}

/** Truncates a hex or base64 string for display (e.g., "a1b2c3…f9e8d7"). */
export function truncateKey(str: string, head = 8, tail = 8): string {
    if (str.length <= head + tail + 3) return str;
    return `${str.slice(0, head)}…${str.slice(-tail)}`;
}

/** Formats a timestamp (ms) as a human-readable date-time string. */
export function formatDate(ms: number): string {
    return new Intl.DateTimeFormat('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }).format(new Date(ms));
}

/** Returns a short human-readable relative time string. */
export function timeAgo(ms: number): string {
    const diff = Date.now() - ms;
    if (diff < 60_000) return 'just now';
    if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
    if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
    return `${Math.round(diff / 86_400_000)}d ago`;
}

/** Format bytes to human readable. */
export function formatBytes(n: number): string {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
