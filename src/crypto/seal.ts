import { concat, fromBase64Url, fromUtf8, toBase64Url, utf8, type Bytes } from './bytes';
import {
    AES_KEY_BYTES,
    assertLength,
    CryptoFailure,
    GCM_IV_BYTES,
    GCM_TAG_BYTES,
    type AesKey,
    type CryptoProvider
} from './provider';

/**
 * The blobs of the browser tier. Each is `<format>.<fields>.<base64url>`: the
 * dots tell it from a blob the server sealed, which has none, so the state of a
 * row reads from its prefix and an interrupted conversion picks up where it
 * stopped.
 *
 *     S1.<kid>.<nonce | ciphertext | tag>   a cell, under the data key `kid`
 *     K1.<nonce | ciphertext | tag>         a key, wrapped under another
 *
 * What the reader takes from the clear part (the format, the key id, the
 * caller's context) is authenticated with the ciphertext: change any of it and
 * the blob no longer opens.
 */
const SEALED = 'S1';
const WRAPPED = 'K1';
const MAX_KID = 0xffff_ffff;

const sealedAad = (kid: number, context: string): Bytes =>
    utf8(`deveye/sealed/v1\n${kid}\n${context}`);
const wrappedAad = (context: string): Bytes => utf8(`deveye/wrapped/v1\n${context}`);

function assertKid(kid: number): void {
    if (!Number.isInteger(kid) || kid < 0 || kid > MAX_KID) {
        throw new CryptoFailure('malformed', `A key id is an integer from 0 to ${MAX_KID}`);
    }
}

function splitPayload(payload: string): { iv: Bytes; body: Bytes } {
    const raw = fromBase64Url(payload);
    if (!raw || raw.length < GCM_IV_BYTES + GCM_TAG_BYTES) {
        throw new CryptoFailure('malformed', 'This blob is cut short');
    }
    return { iv: raw.slice(0, GCM_IV_BYTES), body: raw.slice(GCM_IV_BYTES) };
}

/**
 * The key id of a cell sealed by the browser tier, or null for anything else: a
 * blob of the server's tiers, a wrapped key, plain text. Reads the prefix only,
 * and says nothing of whether the blob opens.
 */
export function sealedKid(blob: string): number | null {
    const parts = blob.split('.');
    if (parts.length !== 3 || parts[0] !== SEALED || !/^(0|[1-9][0-9]{0,9})$/.test(parts[1])) {
        return null;
    }
    const kid = Number(parts[1]);
    return kid <= MAX_KID ? kid : null;
}

/**
 * Seals `plain` under the data key `kid`. `context` binds the blob to where it
 * lives (`<table>:<column>:<id>`): pass the same string to {@link openSealed},
 * and a blob copied onto another row does not open.
 */
export async function seal(
    provider: CryptoProvider,
    key: AesKey,
    kid: number,
    plain: string,
    context = ''
): Promise<string> {
    assertKid(kid);
    const iv = provider.randomBytes(GCM_IV_BYTES);
    const body = await provider.aesGcmEncrypt(key, iv, utf8(plain), sealedAad(kid, context));
    return `${SEALED}.${kid}.${toBase64Url(concat(iv, body))}`;
}

/**
 * Opens a blob written by {@link seal}. `keyOf` hands the data key of an id, or
 * null when this device does not hold it. Throws {@link CryptoFailure}:
 * `malformed` for what is not a sealed cell or names an unknown key, `tampered`
 * when the key, the context or the bytes are not those it was sealed with.
 */
export async function openSealed(
    provider: CryptoProvider,
    keyOf: (kid: number) => AesKey | null,
    blob: string,
    context = ''
): Promise<string> {
    const kid = sealedKid(blob);
    if (kid === null) throw new CryptoFailure('malformed', 'Not a cell sealed by the browser tier');
    const key = keyOf(kid);
    if (!key) throw new CryptoFailure('malformed', `No data key ${kid} on this device`);
    const { iv, body } = splitPayload(blob.slice(blob.lastIndexOf('.') + 1));
    const plain = await provider.aesGcmDecrypt(key, iv, body, sealedAad(kid, context));
    try {
        return fromUtf8(plain);
    } catch {
        throw new CryptoFailure('tampered', 'The opened cell is not text');
    }
}

/** True for a key wrapped by {@link wrapKey}. Reads the prefix only. */
export function isWrappedKey(blob: string): boolean {
    const parts = blob.split('.');
    return parts.length === 2 && parts[0] === WRAPPED;
}

/**
 * Wraps the 32 bytes of a key under `kek`. `context` names what the key is and
 * whose (`ck:user:12`): a wrapped key moved to another slot does not unwrap.
 */
export async function wrapKey(
    provider: CryptoProvider,
    kek: AesKey,
    raw: Bytes,
    context: string
): Promise<string> {
    assertLength(raw, AES_KEY_BYTES, 'A wrapped key');
    const iv = provider.randomBytes(GCM_IV_BYTES);
    const body = await provider.aesGcmEncrypt(kek, iv, raw, wrappedAad(context));
    return `${WRAPPED}.${toBase64Url(concat(iv, body))}`;
}

function wrappedPayload(blob: string): { iv: Bytes; body: Bytes } {
    if (!isWrappedKey(blob)) throw new CryptoFailure('malformed', 'Not a wrapped key');
    return splitPayload(blob.slice(WRAPPED.length + 1));
}

/** Unwraps into a key ready to use: under WebCrypto its bytes never reach a script. */
export async function unwrapKey(
    provider: CryptoProvider,
    kek: AesKey,
    blob: string,
    context: string
): Promise<AesKey> {
    const { iv, body } = wrappedPayload(blob);
    return provider.aesGcmUnwrapKey(kek, iv, body, wrappedAad(context));
}

/**
 * The bytes of a wrapped key, for the one case where a key must leave its
 * wrapping: handing it to someone else. The caller wipes them. To use a key,
 * {@link unwrapKey} instead.
 */
export async function unwrapKeyBytes(
    provider: CryptoProvider,
    kek: AesKey,
    blob: string,
    context: string
): Promise<Bytes> {
    const { iv, body } = wrappedPayload(blob);
    const raw = await provider.aesGcmDecrypt(kek, iv, body, wrappedAad(context));
    assertLength(raw, AES_KEY_BYTES, 'A wrapped key');
    return raw;
}

/**
 * Moves a wrapped key under another one (a password change, a recovery code)
 * without changing the key itself, and to another slot when `toContext` says
 * so. Its bytes pass through this function's memory, and nowhere else.
 */
export async function rewrapKey(
    provider: CryptoProvider,
    from: AesKey,
    to: AesKey,
    blob: string,
    context: string,
    toContext: string = context
): Promise<string> {
    const raw = await unwrapKeyBytes(provider, from, blob, context);
    try {
        return await wrapKey(provider, to, raw, toContext);
    } finally {
        raw.fill(0);
    }
}

/** A fresh data key, already wrapped: its bytes are wiped before this returns. */
export async function newWrappedKey(
    provider: CryptoProvider,
    kek: AesKey,
    context: string
): Promise<{ key: AesKey; wrapped: string }> {
    const raw = provider.randomBytes(AES_KEY_BYTES);
    try {
        const wrapped = await wrapKey(provider, kek, raw, context);
        return { key: await provider.importAesKey(raw), wrapped };
    } finally {
        raw.fill(0);
    }
}
