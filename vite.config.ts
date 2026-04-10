import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [
        react(),
        // Injects a Buffer polyfill required by shamirs-secret-sharing
        nodePolyfills({ globals: { Buffer: true } }),
    ],
    // hash-wasm loads its own WASM via fetch(); no special wasm plugin needed.
    // If you move Argon2 derivation to a Web Worker (recommended for production),
    // configure the worker.format here:
    worker: {
        format: 'es',
    },
    optimizeDeps: {
        // Exclude hash-wasm from pre-bundling so Vite doesn't try to bundle WASM
        exclude: ['hash-wasm'],
    },
});
