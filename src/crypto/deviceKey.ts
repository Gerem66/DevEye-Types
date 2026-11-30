import { CODE_ALPHABET } from './account';
import { concat, utf8, type Bytes } from './bytes';
import type { CryptoProvider } from './provider';

/** A device key is a raw X25519 public key. */
export const DEVICE_KEY_BYTES = 32;

const FINGERPRINT_LABEL = utf8('deveye/device-key/v1');
const FINGERPRINT_GROUPS = 5;
const FINGERPRINT_GROUP_LENGTH = 4;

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
 * A device key as two people compare it, `K7H2-9QXM-4ZPT-RW8N-B3CD`: the first
 * 100 bits of SHA-256 over a label and the key, in the recovery code's
 * alphabet. Whoever is about to seal for a key computes it on the very bytes
 * it will use, the agent prints its own (`deveye-agent status`), and the two
 * must read the same. The server's word for it is not asked.
 */
export async function deviceKeyFingerprint(
    provider: CryptoProvider,
    key: Uint8Array
): Promise<string> {
    if (key.length !== DEVICE_KEY_BYTES) throw new RangeError('a device key is 32 bytes');
    const digest = await provider.sha256(concat(FINGERPRINT_LABEL, key));
    const groups: string[] = [];
    for (let g = 0; g < FINGERPRINT_GROUPS; g += 1) {
        let group = '';
        for (let s = 0; s < FINGERPRINT_GROUP_LENGTH; s += 1) {
            const bit = (g * FINGERPRINT_GROUP_LENGTH + s) * 5;
            // Five bits read across a byte boundary, most significant first.
            const window = (digest[bit >> 3] << 8) | digest[(bit >> 3) + 1];
            group += CODE_ALPHABET[(window >> (11 - (bit & 7))) & 31];
        }
        groups.push(group);
    }
    return groups.join('-');
}
