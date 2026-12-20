import { CODE_ALPHABET } from './account';
import { concat, type Bytes } from './bytes';
import type { CryptoProvider } from './provider';

const GROUPS = 5;
const GROUP_LENGTH = 4;

/**
 * A public key as two people compare it, `K7H2-9QXM-4ZPT-RW8N-B3CD`: the first
 * 100 bits of SHA-256 over a label and the key, in the recovery code's
 * alphabet. The label names the kind of key, so that the same bytes used as
 * two kinds of key do not read the same.
 */
export async function keyFingerprint(
    provider: CryptoProvider,
    label: Bytes,
    key: Uint8Array
): Promise<string> {
    const digest = await provider.sha256(concat(label, key));
    const groups: string[] = [];
    for (let g = 0; g < GROUPS; g += 1) {
        let group = '';
        for (let s = 0; s < GROUP_LENGTH; s += 1) {
            const bit = (g * GROUP_LENGTH + s) * 5;
            // Five bits read across a byte boundary, most significant first.
            const window = (digest[bit >> 3] << 8) | digest[(bit >> 3) + 1];
            group += CODE_ALPHABET[(window >> (11 - (bit & 7))) & 31];
        }
        groups.push(group);
    }
    return groups.join('-');
}
