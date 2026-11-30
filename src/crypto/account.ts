import { fromBase64Url, toBase64Url, type Bytes } from './bytes';
import {
    ARGON2_STANDARD,
    deriveAuthKey,
    deriveClientKek,
    deriveSessionKey,
    type Argon2id
} from './derive';
import { AES_KEY_BYTES, CryptoFailure, type AesKey, type CryptoProvider } from './provider';
import { rewrapKey, unwrapKey, unwrapKeyBytes, wrapKey } from './seal';

/**
 * An account's keys, as its own devices handle them.
 *
 * A secret (the password, or the recovery code) gives two keys from one
 * Argon2id run: the session key, which the server receives and unlocks the
 * session tier with, and a key-wrapping key that never leaves the device.
 * Client keys are random; the device wraps each under the password's wrapping
 * key, and once more under the recovery code's when the account has one. The
 * server stores those wraps and cannot open them.
 */

/** How a secret is stretched: what the server tells the device, nothing secret in it. */
export interface KdfSpec {
    /** base64url. */
    salt: string;
    memoryKiB: number;
    iterations: number;
    parallelism: number;
}

export interface SecretKeys {
    /** base64url: what `secrecy.unlock` and the commands that re-wrap take. */
    sessionKey: string;
    /** Wraps the client keys. */
    kek: AesKey;
}

const SALT_BYTES = 16;

/** A fresh salt for a secret about to be set. */
export const newSalt = (provider: CryptoProvider): string =>
    toBase64Url(provider.randomBytes(SALT_BYTES));

/** How a secret about to be set is stretched: a salt of its own, at the current costs. */
export const newKdf = (provider: CryptoProvider): KdfSpec => ({
    salt: newSalt(provider),
    memoryKiB: ARGON2_STANDARD.memoryKiB,
    iterations: ARGON2_STANDARD.iterations,
    parallelism: ARGON2_STANDARD.parallelism
});

/** Both keys of a secret. The stretched bytes are wiped before this returns. */
export async function secretKeys(
    provider: CryptoProvider,
    argon2id: Argon2id,
    secret: string,
    kdf: KdfSpec
): Promise<SecretKeys> {
    const salt = fromBase64Url(kdf.salt);
    if (!salt) throw new CryptoFailure('malformed', 'This salt is not base64url');
    const master = await argon2id(secret, salt, {
        memoryKiB: kdf.memoryKiB,
        iterations: kdf.iterations,
        parallelism: kdf.parallelism,
        hashLength: AES_KEY_BYTES
    });
    try {
        const [sessionKey, kek] = [
            await deriveSessionKey(provider, master),
            await deriveClientKek(provider, master)
        ];
        return { sessionKey: toBase64Url(sessionKey), kek };
    } finally {
        master.fill(0);
    }
}

/**
 * The key a device signs in with, in place of the password: base64url. `kdf`
 * is the instance's, the same for every account, so that nothing has to be
 * read about an account before it has proven itself.
 */
export async function authKey(
    provider: CryptoProvider,
    argon2id: Argon2id,
    password: string,
    kdf: KdfSpec
): Promise<string> {
    const salt = fromBase64Url(kdf.salt);
    if (!salt) throw new CryptoFailure('malformed', 'This salt is not base64url');
    const stretched = await argon2id(password, salt, {
        memoryKiB: kdf.memoryKiB,
        iterations: kdf.iterations,
        parallelism: kdf.parallelism,
        hashLength: AES_KEY_BYTES
    });
    try {
        return toBase64Url(await deriveAuthKey(provider, stretched));
    } finally {
        stretched.fill(0);
    }
}

/** No 0/O or 1/I: a code is read off paper. 32 symbols, so a byte picks one without bias. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_GROUPS = 4;
const CODE_GROUP_LENGTH = 4;

/** A recovery code, `K7H2-9QXM-4ZPT-RW8N`: 80 bits drawn on the device, which alone ever sees it. */
export function newRecoveryCode(provider: CryptoProvider): string {
    const bytes = provider.randomBytes(CODE_GROUPS * CODE_GROUP_LENGTH);
    const symbols = Array.from(bytes, (b) => CODE_ALPHABET[b & 31]);
    bytes.fill(0);
    const groups: string[] = [];
    for (let g = 0; g < CODE_GROUPS; g += 1) {
        groups.push(symbols.slice(g * CODE_GROUP_LENGTH, (g + 1) * CODE_GROUP_LENGTH).join(''));
    }
    return groups.join('-');
}

/** A code as it is stretched: how it was typed (spaces, dashes, case) does not count. */
export const normalizeRecoveryCode = (code: string): string =>
    code.replace(/[\s-]/g, '').toUpperCase();

/** The two wraps of a client key. Each is bound to its slot: moved to another, it does not open. */
type Copy = 'password' | 'recovery';
const slot = (userId: number, kid: number, copy: Copy): string =>
    `ck:user:${userId}:${kid}:${copy}`;

/** A client key by its id, as the device addresses it. */
export interface ClientKeyRef {
    userId: number;
    kid: number;
}

/**
 * A fresh client key, wrapped under the password's key and, when the account
 * has a recovery code, under that code's key too.
 */
export async function newClientKey(
    provider: CryptoProvider,
    ref: ClientKeyRef,
    kek: AesKey,
    recoveryKek?: AesKey
): Promise<{ key: AesKey; wrapped: string; recoveryWrapped?: string }> {
    const raw = provider.randomBytes(AES_KEY_BYTES);
    try {
        const wrapped = await wrapKey(provider, kek, raw, slot(ref.userId, ref.kid, 'password'));
        const recoveryWrapped = recoveryKek
            ? await wrapKey(provider, recoveryKek, raw, slot(ref.userId, ref.kid, 'recovery'))
            : undefined;
        return {
            key: await provider.importAesKey(raw),
            wrapped,
            ...(recoveryWrapped ? { recoveryWrapped } : {})
        };
    } finally {
        raw.fill(0);
    }
}

/** A client key, from its wrap under the password's key. */
export const openClientKey = (
    provider: CryptoProvider,
    ref: ClientKeyRef,
    kek: AesKey,
    wrapped: string
): Promise<AesKey> => unwrapKey(provider, kek, wrapped, slot(ref.userId, ref.kid, 'password'));

/** The same wrap, under a new password's key. */
export const rewrapClientKey = (
    provider: CryptoProvider,
    ref: ClientKeyRef,
    from: AesKey,
    to: AesKey,
    wrapped: string
): Promise<string> => rewrapKey(provider, from, to, wrapped, slot(ref.userId, ref.kid, 'password'));

/** The wrap under a recovery code's key, made from the one under the password's: for a code just drawn. */
export const recoveryCopyOf = (
    provider: CryptoProvider,
    ref: ClientKeyRef,
    kek: AesKey,
    recoveryKek: AesKey,
    wrapped: string
): Promise<string> =>
    rewrapKey(
        provider,
        kek,
        recoveryKek,
        wrapped,
        slot(ref.userId, ref.kid, 'password'),
        slot(ref.userId, ref.kid, 'recovery')
    );

/** The wrap under a new password's key, made from the one under the recovery code's: for a forgotten password. */
export const passwordCopyFromRecovery = (
    provider: CryptoProvider,
    ref: ClientKeyRef,
    recoveryKek: AesKey,
    kek: AesKey,
    recoveryWrapped: string
): Promise<string> =>
    rewrapKey(
        provider,
        recoveryKek,
        kek,
        recoveryWrapped,
        slot(ref.userId, ref.kid, 'recovery'),
        slot(ref.userId, ref.kid, 'password')
    );

/** The same recovery wrap, under a new recovery code's key. */
export const rewrapRecoveryCopy = (
    provider: CryptoProvider,
    ref: ClientKeyRef,
    from: AesKey,
    to: AesKey,
    recoveryWrapped: string
): Promise<string> =>
    rewrapKey(provider, from, to, recoveryWrapped, slot(ref.userId, ref.kid, 'recovery'));

/**
 * A client key out of its wrap, base64url: what the device hands the server
 * when the account gives up password encryption, and the server keeps a copy
 * from then on.
 */
export async function surrenderClientKey(
    provider: CryptoProvider,
    ref: ClientKeyRef,
    kek: AesKey,
    wrapped: string
): Promise<string> {
    const raw = await unwrapKeyBytes(provider, kek, wrapped, slot(ref.userId, ref.kid, 'password'));
    try {
        return toBase64Url(raw);
    } finally {
        raw.fill(0);
    }
}

/** A client key the server keeps a copy of, as it hands it over. */
export async function importHeldKey(provider: CryptoProvider, held: string): Promise<AesKey> {
    const raw: Bytes | null = fromBase64Url(held);
    if (!raw || raw.length !== AES_KEY_BYTES) {
        throw new CryptoFailure('malformed', 'Not a 32-byte key');
    }
    try {
        return await provider.importAesKey(raw);
    } finally {
        raw.fill(0);
    }
}
