import { concat, type Bytes } from './bytes';
import {
    AES_KEY_BYTES,
    assertLength,
    CryptoFailure,
    GCM_IV_BYTES,
    GCM_TAG_BYTES,
    hostRandom,
    X25519_BYTES,
    type AesKey,
    type CryptoProvider,
    type X25519KeyPair
} from './provider';

/**
 * `crypto.subtle` as this file calls it. Declared here, not taken from the DOM
 * or Node typings: the same source compiles in a browser bundle, on the server
 * and in this package's own tests, whose typings disagree on details.
 */
interface NativeKey {
    readonly type: string;
}

interface Subtle {
    digest(algorithm: string, data: Bytes): Promise<ArrayBuffer>;
    importKey(
        format: string,
        data: Bytes,
        algorithm: string | object,
        extractable: boolean,
        usages: readonly string[]
    ): Promise<NativeKey>;
    exportKey(format: string, key: NativeKey): Promise<ArrayBuffer>;
    generateKey(
        algorithm: object,
        extractable: boolean,
        usages: readonly string[]
    ): Promise<{ publicKey: NativeKey; privateKey: NativeKey }>;
    sign(algorithm: string, key: NativeKey, data: Bytes): Promise<ArrayBuffer>;
    deriveBits(algorithm: object, key: NativeKey, length: number): Promise<ArrayBuffer>;
    deriveKey(
        algorithm: object,
        key: NativeKey,
        derived: object,
        extractable: boolean,
        usages: readonly string[]
    ): Promise<NativeKey>;
    encrypt(algorithm: object, key: NativeKey, data: Bytes): Promise<ArrayBuffer>;
    decrypt(algorithm: object, key: NativeKey, data: Bytes): Promise<ArrayBuffer>;
    unwrapKey(
        format: string,
        wrapped: Bytes,
        unwrappingKey: NativeKey,
        unwrapAlgorithm: object,
        keyAlgorithm: object,
        extractable: boolean,
        usages: readonly string[]
    ): Promise<NativeKey>;
}

/** A plain object, not a class: it must survive the structured clone that hands a key to another tab. */
interface WebAesKey extends AesKey {
    readonly provider: 'webcrypto';
    readonly handle: NativeKey;
}

/** The X25519 half of a provider, for a host whose WebCrypto does not have the curve yet. */
export type X25519Ops = Pick<CryptoProvider, 'x25519KeyPair' | 'x25519PublicKey' | 'x25519Shared'>;

const AES = { name: 'AES-GCM', length: 256 };
/** `unwrapKey` too: any key of this module may be the one that wraps another. */
const AES_USES = ['encrypt', 'decrypt', 'unwrapKey'];
const bytes = (buffer: ArrayBuffer): Bytes => new Uint8Array(buffer);

/** The PKCS#8 wrapping of a raw X25519 private key (RFC 8410): WebCrypto imports no raw private key. */
const PKCS8_X25519 = new Uint8Array([
    0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20
]);

/** The base point: multiplying by it gives the public key of a private key. */
const X25519_BASE = new Uint8Array(X25519_BYTES);
X25519_BASE[0] = 9;

/** The host's `crypto.subtle`, or null on a page served over plain http. */
export function hostSubtle(): object | null {
    return (globalThis as { crypto?: { subtle?: object } }).crypto?.subtle ?? null;
}

/**
 * `x25519` is called when the host's WebCrypto lacks the curve (older
 * browsers): it then answers for the three X25519 functions.
 */
export function webCryptoProvider(
    options: { x25519?: () => Promise<X25519Ops> } = {}
): CryptoProvider {
    const found = hostSubtle();
    if (!found) throw new CryptoFailure('unsupported', 'WebCrypto is not available on this page');
    const subtle = found as Subtle;
    const random = hostRandom();

    const native = (key: AesKey): NativeKey => {
        if (key.provider !== 'webcrypto' || !('handle' in key)) {
            throw new CryptoFailure('malformed', 'This key belongs to another provider');
        }
        return (key as WebAesKey).handle;
    };
    const wrap = (handle: NativeKey): WebAesKey => ({ provider: 'webcrypto', handle });
    const gcm = (iv: Bytes, aad?: Bytes): object => {
        assertLength(iv, GCM_IV_BYTES, 'The nonce');
        return {
            name: 'AES-GCM',
            iv,
            tagLength: GCM_TAG_BYTES * 8,
            ...(aad ? { additionalData: aad } : {})
        };
    };
    /** WebCrypto reports a tag that does not match as `OperationError`; anything else is a bug, and stays one. */
    const tampered = (error: unknown): never => {
        if ((error as { name?: string } | null)?.name !== 'OperationError') throw error;
        throw new CryptoFailure('tampered', 'The authentication tag does not match');
    };

    let curve: Promise<X25519Ops> | null = null;
    const nativeCurve: X25519Ops = {
        async x25519KeyPair(): Promise<X25519KeyPair> {
            const pair = await subtle.generateKey({ name: 'X25519' }, true, ['deriveBits']);
            const pkcs8 = bytes(await subtle.exportKey('pkcs8', pair.privateKey));
            return {
                publicKey: bytes(await subtle.exportKey('raw', pair.publicKey)),
                privateKey: pkcs8.slice(pkcs8.length - X25519_BYTES)
            };
        },
        x25519PublicKey: (privateKey) => nativeCurve.x25519Shared(privateKey, X25519_BASE),
        async x25519Shared(privateKey, peerPublicKey) {
            assertLength(privateKey, X25519_BYTES, 'An X25519 private key');
            assertLength(peerPublicKey, X25519_BYTES, 'An X25519 public key');
            try {
                const [own, peer] = await Promise.all([
                    subtle.importKey(
                        'pkcs8',
                        concat(PKCS8_X25519, privateKey),
                        { name: 'X25519' },
                        false,
                        ['deriveBits']
                    ),
                    subtle.importKey('raw', peerPublicKey, { name: 'X25519' }, false, [])
                ]);
                return bytes(
                    await subtle.deriveBits({ name: 'X25519', public: peer }, own, X25519_BYTES * 8)
                );
            } catch {
                throw new CryptoFailure(
                    'malformed',
                    'This X25519 public key gives no shared secret'
                );
            }
        }
    };
    const curveOps = (): Promise<X25519Ops> =>
        (curve ??= subtle.generateKey({ name: 'X25519' }, true, ['deriveBits']).then(
            () => nativeCurve,
            () => {
                if (!options.x25519) {
                    throw new CryptoFailure(
                        'unsupported',
                        'This WebCrypto has no X25519, and no fallback was given'
                    );
                }
                return options.x25519();
            }
        ));

    const hkdfKey = (ikm: Bytes): Promise<NativeKey> =>
        subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits', 'deriveKey']);

    return {
        kind: 'webcrypto',
        randomBytes: (length) => random.getRandomValues(new Uint8Array(length)),
        sha256: async (data) => bytes(await subtle.digest('SHA-256', data)),
        async hmacSha256(key, data) {
            const handle = await subtle.importKey(
                'raw',
                key,
                { name: 'HMAC', hash: 'SHA-256' },
                false,
                ['sign']
            );
            return bytes(await subtle.sign('HMAC', handle, data));
        },
        async hkdfSha256(ikm, salt, info, length) {
            return bytes(
                await subtle.deriveBits(
                    { name: 'HKDF', hash: 'SHA-256', salt, info },
                    await hkdfKey(ikm),
                    length * 8
                )
            );
        },
        async hkdfAesKey(ikm, salt, info) {
            return wrap(
                await subtle.deriveKey(
                    { name: 'HKDF', hash: 'SHA-256', salt, info },
                    await hkdfKey(ikm),
                    AES,
                    false,
                    AES_USES
                )
            );
        },
        async importAesKey(raw) {
            assertLength(raw, AES_KEY_BYTES, 'An AES-256 key');
            return wrap(await subtle.importKey('raw', raw, AES, false, AES_USES));
        },
        aesGcmEncrypt: async (key, iv, plain, aad) =>
            bytes(await subtle.encrypt(gcm(iv, aad), native(key), plain)),
        async aesGcmDecrypt(key, iv, sealed, aad) {
            const [handle, params] = [native(key), gcm(iv, aad)];
            return bytes(await subtle.decrypt(params, handle, sealed).catch(tampered));
        },
        async aesGcmUnwrapKey(kek, iv, wrapped, aad) {
            const [handle, params] = [native(kek), gcm(iv, aad)];
            if (wrapped.length !== AES_KEY_BYTES + GCM_TAG_BYTES) {
                throw new CryptoFailure('malformed', 'A wrapped key is 32 bytes and its tag');
            }
            return wrap(
                await subtle
                    .unwrapKey('raw', wrapped, handle, params, AES, false, AES_USES)
                    .catch(tampered)
            );
        },
        x25519KeyPair: async () => (await curveOps()).x25519KeyPair(),
        x25519PublicKey: async (privateKey) => (await curveOps()).x25519PublicKey(privateKey),
        x25519Shared: async (privateKey, peerPublicKey) =>
            (await curveOps()).x25519Shared(privateKey, peerPublicKey)
    };
}
