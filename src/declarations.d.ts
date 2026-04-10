declare module 'shamirs-secret-sharing' {
    function split(
        secret: Uint8Array<ArrayBuffer>,
        config: { shares: number; threshold: number },
    ): Uint8Array<ArrayBuffer>[];
    function combine(shares: Uint8Array<ArrayBuffer>[]): Uint8Array<ArrayBuffer>;
    export { split, combine };
}
