import { concat, fromBase64Url, fromUtf8, toBase64Url, utf8, type Bytes } from './bytes';
import type { CellCipher } from './cells';
import {
    AES_KEY_BYTES,
    CryptoFailure,
    GCM_IV_BYTES,
    GCM_TAG_BYTES,
    type AesKey,
    type CryptoProvider
} from './provider';

/**
 * A key of its own for one item of a feature (a board, a document), for what
 * is too large or too scattered to live in declared cells. The parts of the
 * item are sealed under that key, and the key is kept as ONE cell of the
 * browser tier, in a declared column: whatever re-seals that cell (a key being
 * retired) carries the whole item with it, and a part moved to another item
 * does not open.
 *
 *     I1.<nonce | ciphertext | tag>     text sealed under an item key
 *
 * Bytes are sealed bare: nonce, ciphertext, tag. Either is authenticated with
 * its `label` (what the part is in the item) and with `bind` (which one: an id
 * stored beside it), so a part put in the place of another does not open.
 */
const ITEM = 'I1';
const LABEL = /^[a-z][a-zA-Z0-9-]*$/;

/** What sealing adds to the bytes of a part: the nonce and the tag. */
export const ITEM_SEAL_BYTES = GCM_IV_BYTES + GCM_TAG_BYTES;

/** The shortest payload: an empty text. 28 bytes are 38 characters of base64url. */
const TEXT = new RegExp(`^${ITEM}\\.[A-Za-z0-9_-]{38,}$`);

export interface ItemCipher {
    seal(plain: string, label: string, bind?: string): Promise<string>;
    /** Throws {@link CryptoFailure} on what this key does not open. */
    open(blob: string, label: string, bind?: string): Promise<string>;
    /** `null` for what this key does not open, or for what is not text sealed under an item key. */
    tryOpen(blob: string, label: string, bind?: string): Promise<string | null>;
    sealBytes(plain: Uint8Array, label: string, bind?: string): Promise<Bytes>;
    /** Throws {@link CryptoFailure} on what this key does not open. */
    openBytes(sealed: Uint8Array, label: string, bind?: string): Promise<Bytes>;
}

/**
 * True for text sealed under an item key. Reads the shape only: what a server
 * that holds no key can check before storing, and nothing of whether it opens.
 */
export function isItemSealed(blob: string): boolean {
    return TEXT.test(blob);
}

/** What `sealBytes` returned, as text a JSON field carries: for a part that is not text (compressed, binary). */
export function itemText(sealed: Uint8Array): string {
    return `${ITEM}.${toBase64Url(sealed)}`;
}

/** The bytes to hand to `openBytes`, `null` for what is not text sealed under an item key. */
export function itemBytes(blob: string): Bytes | null {
    return isItemSealed(blob) ? fromBase64Url(blob.slice(ITEM.length + 1)) : null;
}

function aadOf(label: string, bind: string): Bytes {
    if (!LABEL.test(label)) throw new CryptoFailure('malformed', `Not a part name: ${label}`);
    return utf8(`deveye/item/v1\n${label}\n${bind}`);
}

function itemCipher(provider: CryptoProvider, key: AesKey): ItemCipher {
    const sealBytes = async (plain: Uint8Array, label: string, bind = ''): Promise<Bytes> => {
        const iv = provider.randomBytes(GCM_IV_BYTES);
        return concat(
            iv,
            await provider.aesGcmEncrypt(key, iv, plain as Bytes, aadOf(label, bind))
        );
    };
    const openBytes = async (sealed: Uint8Array, label: string, bind = ''): Promise<Bytes> => {
        if (sealed.length < ITEM_SEAL_BYTES) {
            throw new CryptoFailure('malformed', 'This part is cut short');
        }
        const raw = sealed as Bytes;
        return provider.aesGcmDecrypt(
            key,
            raw.slice(0, GCM_IV_BYTES),
            raw.slice(GCM_IV_BYTES),
            aadOf(label, bind)
        );
    };
    const open = async (blob: string, label: string, bind = ''): Promise<string> => {
        const raw = itemBytes(blob);
        if (!raw) throw new CryptoFailure('malformed', 'Not sealed under an item key');
        const plain = await openBytes(raw, label, bind);
        try {
            return fromUtf8(plain);
        } catch {
            throw new CryptoFailure('tampered', 'The opened part is not text');
        }
    };
    return {
        seal: async (plain, label, bind) => itemText(await sealBytes(utf8(plain), label, bind)),
        open,
        async tryOpen(blob, label, bind) {
            try {
                return await open(blob, label, bind);
            } catch (e) {
                if (e instanceof CryptoFailure && e.reason !== 'unsupported') return null;
                throw e;
            }
        },
        sealBytes,
        openBytes
    };
}

/**
 * Draws the key of a new item. `cell` is what to store in the declared column:
 * the key, sealed by `tier` under `label`.
 */
export async function newItemKey(
    provider: CryptoProvider,
    tier: Pick<CellCipher, 'seal'>,
    label: string
): Promise<{ cell: string; cipher: ItemCipher }> {
    const raw = provider.randomBytes(AES_KEY_BYTES);
    try {
        const cell = await tier.seal(toBase64Url(raw), label);
        return { cell, cipher: itemCipher(provider, await provider.importAesKey(raw)) };
    } finally {
        raw.fill(0);
    }
}

/**
 * The cipher of an item, from its key cell. Throws {@link CryptoFailure} when
 * `tier` does not open the cell, or when what it holds is not a key.
 */
export async function openItemKey(
    provider: CryptoProvider,
    tier: Pick<CellCipher, 'open'>,
    label: string,
    cell: string
): Promise<ItemCipher> {
    const raw = fromBase64Url(await tier.open(cell, label));
    if (!raw || raw.length !== AES_KEY_BYTES) {
        throw new CryptoFailure('malformed', 'This cell does not hold an item key');
    }
    try {
        return itemCipher(provider, await provider.importAesKey(raw));
    } finally {
        raw.fill(0);
    }
}
