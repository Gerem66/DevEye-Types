import type { Bytes } from './bytes';
import { utf8 } from './bytes';
import type { AesKey, CryptoProvider } from './provider';

/**
 * The keys a password gives, all on the user's device:
 *
 *     authKey    = HKDF(Argon2id(password, instance salt), "deveye/auth/v1")   proves the password to the server
 *     masterKey  = Argon2id(password, account salt)                            never leaves the device
 *     sessionKey = HKDF(masterKey, "deveye/session/v1")                        unlocks the session tier
 *     clientKek  = HKDF(masterKey, "deveye/client-kek/v1")                     wraps the data keys of the browser tier
 *
 * The labels separate the keys: knowing one tells nothing of another, and the
 * server, which receives `authKey` and `sessionKey`, cannot derive `clientKek`.
 */
const INFO = {
    auth: utf8('deveye/auth/v1'),
    session: utf8('deveye/session/v1'),
    clientKek: utf8('deveye/client-kek/v1')
};

const NO_SALT = new Uint8Array(0);
const KEY_BYTES = 32;

/** The costs of one Argon2id run. `memoryKiB` is in kibibytes, as RFC 9106 counts it. */
export interface Argon2Params {
    memoryKiB: number;
    iterations: number;
    parallelism: number;
    hashLength: number;
}

/** What the server derives under today: 64 MiB, three passes. */
export const ARGON2_STANDARD: Argon2Params = {
    memoryKiB: 65_536,
    iterations: 3,
    parallelism: 1,
    hashLength: KEY_BYTES
};

/** OWASP's lighter setting of equal standing: 46 MiB, one pass. For devices `ARGON2_STANDARD` makes wait too long. */
export const ARGON2_LIGHT: Argon2Params = {
    memoryKiB: 47_104,
    iterations: 1,
    parallelism: 1,
    hashLength: KEY_BYTES
};

/**
 * Argon2id, supplied by the host: a WebAssembly worker in a browser, a native
 * binding on a server. The same password, salt and costs give the same bytes
 * everywhere.
 */
export type Argon2id = (password: string, salt: Bytes, params: Argon2Params) => Promise<Bytes>;

/** What the server receives in place of the password. `stretched` is Argon2id over the instance salt. */
export const deriveAuthKey = (provider: CryptoProvider, stretched: Bytes): Promise<Bytes> =>
    provider.hkdfSha256(stretched, NO_SALT, INFO.auth, KEY_BYTES);

/** What the server receives to unlock the session tier. */
export const deriveSessionKey = (provider: CryptoProvider, masterKey: Bytes): Promise<Bytes> =>
    provider.hkdfSha256(masterKey, NO_SALT, INFO.session, KEY_BYTES);

/** The key that wraps the browser tier's data keys. It is never sent anywhere. */
export const deriveClientKek = (provider: CryptoProvider, masterKey: Bytes): Promise<AesKey> =>
    provider.hkdfAesKey(masterKey, NO_SALT, INFO.clientKek);
