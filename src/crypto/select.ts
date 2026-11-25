import type { CryptoProvider } from './provider';
import { hostSubtle, webCryptoProvider } from './webcrypto';

/**
 * The provider for this host: WebCrypto wherever the page may use it, pure
 * JavaScript on a page served over plain http. The fallback is imported on
 * demand: a browser that has WebCrypto and its X25519 never downloads it.
 */
export async function pickProvider(): Promise<CryptoProvider> {
    const pure = async (): Promise<CryptoProvider> => (await import('./pure')).pureProvider();
    return hostSubtle() ? webCryptoProvider({ x25519: pure }) : pure();
}
