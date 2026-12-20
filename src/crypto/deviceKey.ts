import { utf8, type Bytes } from './bytes';
import { keyFingerprint } from './fingerprint';
import type { CryptoProvider } from './provider';

/** A device key is a raw X25519 public key. */
export const DEVICE_KEY_BYTES = 32;

const FINGERPRINT_LABEL = utf8('deveye/device-key/v1');

/**
 * The bytes of a device key from the base64 the server hands over
 * (`devicePublicKeySchema`); null for anything that is not one, in its one
 * canonical spelling.
 */
export function deviceKeyFromBase64(text: string): Bytes | null {
    if (!/^[A-Za-z0-9+/]{43}=$/.test(text)) return null;
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < out.length; i += 1) out[i] = binary.charCodeAt(i);
    return out.length === DEVICE_KEY_BYTES && btoa(binary) === text ? out : null;
}

/**
 * A device key as two people compare it ({@link keyFingerprint}). Whoever is
 * about to seal for a key computes it on the very bytes it will use, the agent
 * prints its own (`deveye-agent status`), and the two must read the same. The
 * server's word for it is not asked.
 */
export async function deviceKeyFingerprint(
    provider: CryptoProvider,
    key: Uint8Array
): Promise<string> {
    if (key.length !== DEVICE_KEY_BYTES) throw new RangeError('a device key is 32 bytes');
    return keyFingerprint(provider, FINGERPRINT_LABEL, key);
}
