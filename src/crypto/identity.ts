import { concat, fromBase64Url, toBase64Url, utf8, type Bytes } from './bytes';
import { keyFingerprint } from './fingerprint';
import {
    assertLength,
    CryptoFailure,
    GCM_IV_BYTES,
    GCM_TAG_BYTES,
    X25519_BYTES,
    type AesKey,
    type CryptoProvider,
    type X25519KeyPair
} from './provider';

/**
 * An account's identity: an X25519 pair its own device draws, so that another
 * account can seal something for it that nobody in between reads.
 *
 * The public half goes to whoever asks. The private half is stored wrapped,
 * as a client key is: under the key the device derives from the password
 * (`I1.<nonce | private key | tag>`), and once more under the recovery code's
 * when the account has one. The server keeps both wraps and opens neither.
 */
const WRAPPED = 'I1';
const WRAPPED_BYTES = GCM_IV_BYTES + X25519_BYTES + GCM_TAG_BYTES;
const FINGERPRINT_LABEL = utf8('deveye/identity-key/v1');

/** Which of the two wraps, and the key it is under. Each is bound to its slot: moved to the other, it does not open. */
export interface IdentityWrapping {
    kek: AesKey;
    copy: 'password' | 'recovery';
}

const aad = (userId: number, copy: IdentityWrapping['copy']): Bytes =>
    utf8(`deveye/identity/v1\nik:user:${userId}:${copy}`);

async function wrap(
    provider: CryptoProvider,
    userId: number,
    under: IdentityWrapping,
    privateKey: Bytes
): Promise<string> {
    assertLength(privateKey, X25519_BYTES, 'An identity private key');
    const iv = provider.randomBytes(GCM_IV_BYTES);
    const body = await provider.aesGcmEncrypt(under.kek, iv, privateKey, aad(userId, under.copy));
    return `${WRAPPED}.${toBase64Url(concat(iv, body))}`;
}

async function unwrap(
    provider: CryptoProvider,
    userId: number,
    under: IdentityWrapping,
    blob: string
): Promise<Bytes> {
    const parts = blob.split('.');
    const raw = parts.length === 2 && parts[0] === WRAPPED ? fromBase64Url(parts[1]) : null;
    if (!raw || raw.length !== WRAPPED_BYTES) {
        throw new CryptoFailure('malformed', 'Not a wrapped identity key');
    }
    return provider.aesGcmDecrypt(
        under.kek,
        raw.slice(0, GCM_IV_BYTES),
        raw.slice(GCM_IV_BYTES),
        aad(userId, under.copy)
    );
}

/** The bytes of an identity public key from its base64url; null for anything that is not one. */
export function identityKeyFromBase64Url(text: string): Bytes | null {
    const bytes = fromBase64Url(text);
    return bytes && bytes.length === X25519_BYTES ? bytes : null;
}

/**
 * An identity public key as two people compare it ({@link keyFingerprint}).
 * An account reads its own off the private key it just unwrapped; whoever is
 * about to seal for it reads it off the bytes it will seal for. The two must
 * read the same, and the server's word for it is not asked.
 */
export async function identityFingerprint(
    provider: CryptoProvider,
    publicKey: Uint8Array
): Promise<string> {
    if (publicKey.length !== X25519_BYTES) throw new RangeError('an identity key is 32 bytes');
    return keyFingerprint(provider, FINGERPRINT_LABEL, publicKey);
}

/** A fresh identity as the server stores it: the public key in base64url, and its wraps. */
export interface NewIdentity {
    publicKey: string;
    wrapped: string;
    recoveryWrapped?: string;
}

/**
 * Draws an account's pair. The private key is wrapped under the password's
 * key and, when the account has a recovery code, under that code's key too;
 * its bytes are wiped before this returns.
 */
export async function newIdentity(
    provider: CryptoProvider,
    userId: number,
    kek: AesKey,
    recoveryKek?: AesKey
): Promise<NewIdentity> {
    const pair = await provider.x25519KeyPair();
    try {
        const wrapped = await wrap(provider, userId, { kek, copy: 'password' }, pair.privateKey);
        const recoveryWrapped = recoveryKek
            ? await wrap(provider, userId, { kek: recoveryKek, copy: 'recovery' }, pair.privateKey)
            : undefined;
        return {
            publicKey: toBase64Url(pair.publicKey),
            wrapped,
            ...(recoveryWrapped ? { recoveryWrapped } : {})
        };
    } finally {
        pair.privateKey.fill(0);
    }
}

/**
 * The pair, from one of its wraps. `publicKey` is the one the server announces
 * for this account: the device checks it against the private key it just
 * unwrapped, so a substituted public key does not pass for its own. Throws
 * {@link CryptoFailure} `tampered` then, as for a wrap this key does not open.
 * The caller wipes the private key.
 */
export async function openIdentity(
    provider: CryptoProvider,
    userId: number,
    under: IdentityWrapping,
    stored: { publicKey: string; wrapped: string }
): Promise<X25519KeyPair> {
    const privateKey = await unwrap(provider, userId, under, stored.wrapped);
    const publicKey = await provider.x25519PublicKey(privateKey);
    if (toBase64Url(publicKey) !== stored.publicKey) {
        privateKey.fill(0);
        throw new CryptoFailure(
            'tampered',
            'The announced public key is not that of this identity'
        );
    }
    return { publicKey, privateKey };
}

/**
 * Moves a wrapped identity under another key, and to the other slot when `to`
 * says so: a password change, a recovery code just drawn, a forgotten password
 * made up for by the code. The private key passes through this function's
 * memory, and nowhere else.
 */
export async function rewrapIdentity(
    provider: CryptoProvider,
    userId: number,
    from: IdentityWrapping,
    to: IdentityWrapping,
    blob: string
): Promise<string> {
    const privateKey = await unwrap(provider, userId, from, blob);
    try {
        return await wrap(provider, userId, to, privateKey);
    } finally {
        privateKey.fill(0);
    }
}
