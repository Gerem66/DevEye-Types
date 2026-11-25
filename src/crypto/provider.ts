import type { Bytes } from './bytes';

export const AES_KEY_BYTES = 32;
export const GCM_IV_BYTES = 12;
export const GCM_TAG_BYTES = 16;
export const X25519_BYTES = 32;

export type CryptoFailureReason =
    /** The authentication tag does not match: wrong key, wrong context, or altered bytes. */
    | 'tampered'
    /** Not the shape this function reads. */
    | 'malformed'
    /** The host has no source of randomness, or lacks the primitive. */
    | 'unsupported';

/** What every function of this module throws, so a caller tells a refused blob from a bug. */
export class CryptoFailure extends Error {
    constructor(
        public readonly reason: CryptoFailureReason,
        message: string
    ) {
        super(message);
        this.name = 'CryptoFailure';
    }
}

/**
 * An AES-256-GCM key as its provider holds it. Under WebCrypto it is a
 * non-extractable `CryptoKey`: no script reads its bytes back, and it clones to
 * another tab as a handle. The pure JavaScript provider keeps ordinary bytes in
 * memory.
 */
export interface AesKey {
    readonly provider: CryptoProvider['kind'];
}

export interface X25519KeyPair {
    publicKey: Bytes;
    privateKey: Bytes;
}

/**
 * The primitives the browser tier is built on, behind one interface with two
 * implementations: WebCrypto wherever the host offers it, pure JavaScript on a
 * page served over plain http, where browsers withhold `crypto.subtle`. Both
 * give the same bytes for the same input.
 */
export interface CryptoProvider {
    readonly kind: 'webcrypto' | 'pure';
    randomBytes(length: number): Bytes;
    sha256(data: Bytes): Promise<Bytes>;
    hmacSha256(key: Bytes, data: Bytes): Promise<Bytes>;
    /** HKDF-SHA256 to raw bytes: for a value that leaves this device. */
    hkdfSha256(ikm: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes>;
    /** HKDF-SHA256 straight into a key: under WebCrypto the derived bytes never reach a script. */
    hkdfAesKey(ikm: Bytes, salt: Bytes, info: Bytes): Promise<AesKey>;
    importAesKey(raw: Bytes): Promise<AesKey>;
    /** Ciphertext followed by its 16-byte tag. */
    aesGcmEncrypt(key: AesKey, iv: Bytes, plain: Bytes, aad?: Bytes): Promise<Bytes>;
    /** Throws {@link CryptoFailure} `tampered` when the tag does not match. */
    aesGcmDecrypt(key: AesKey, iv: Bytes, sealed: Bytes, aad?: Bytes): Promise<Bytes>;
    /** Decrypts 32 key bytes straight into a key, like {@link aesGcmDecrypt} then {@link importAesKey}. */
    aesGcmUnwrapKey(kek: AesKey, iv: Bytes, wrapped: Bytes, aad?: Bytes): Promise<AesKey>;
    x25519KeyPair(): Promise<X25519KeyPair>;
    x25519PublicKey(privateKey: Bytes): Promise<Bytes>;
    /** Throws {@link CryptoFailure} `malformed` on a peer key that yields the all-zero secret. */
    x25519Shared(privateKey: Bytes, peerPublicKey: Bytes): Promise<Bytes>;
}

/** The slice of `crypto` both providers draw randomness from: present on http pages too. */
export interface RandomSource {
    getRandomValues<T extends ArrayBufferView>(array: T): T;
}

export function hostRandom(): RandomSource {
    const host = (globalThis as { crypto?: RandomSource }).crypto;
    if (!host || typeof host.getRandomValues !== 'function') {
        throw new CryptoFailure(
            'unsupported',
            'This host has no cryptographic source of randomness'
        );
    }
    return host;
}

export function assertLength(bytes: Uint8Array, expected: number, what: string): void {
    if (bytes.length !== expected) {
        throw new CryptoFailure(
            'malformed',
            `${what} must be ${expected} bytes, got ${bytes.length}`
        );
    }
}
