import { gcm } from '@noble/ciphers/aes.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';

import type { Bytes } from './bytes';
import {
    AES_KEY_BYTES,
    assertLength,
    CryptoFailure,
    GCM_IV_BYTES,
    GCM_TAG_BYTES,
    hostRandom,
    X25519_BYTES,
    type AesKey,
    type CryptoProvider
} from './provider';

/** Ordinary bytes in memory: this provider has nowhere safer to keep a key. */
interface PureAesKey extends AesKey {
    readonly provider: 'pure';
    readonly raw: Bytes;
}

const owned = (bytes: Uint8Array): Bytes => new Uint8Array(bytes);

/**
 * The same primitives in pure JavaScript, for a page served over plain http:
 * browsers withhold `crypto.subtle` there, but still give randomness. Same
 * bytes as the WebCrypto provider, slower, and with keys a script can read.
 */
export function pureProvider(): CryptoProvider {
    const random = hostRandom();

    const raw = (key: AesKey): Bytes => {
        if (key.provider !== 'pure' || !('raw' in key)) {
            throw new CryptoFailure('malformed', 'This key belongs to another provider');
        }
        return (key as PureAesKey).raw;
    };
    const wrap = (bytes: Uint8Array): PureAesKey => {
        assertLength(bytes, AES_KEY_BYTES, 'An AES-256 key');
        return { provider: 'pure', raw: owned(bytes) };
    };
    const open = (key: Bytes, iv: Bytes, sealed: Bytes, aad?: Bytes): Bytes => {
        assertLength(iv, GCM_IV_BYTES, 'The nonce');
        try {
            return owned(gcm(key, iv, aad).decrypt(sealed));
        } catch {
            throw new CryptoFailure('tampered', 'The authentication tag does not match');
        }
    };

    return {
        kind: 'pure',
        randomBytes: (length) => random.getRandomValues(new Uint8Array(length)),
        sha256: (data) => Promise.resolve(owned(sha256(data))),
        hmacSha256: (key, data) => Promise.resolve(owned(hmac(sha256, key, data))),
        hkdfSha256: (ikm, salt, info, length) =>
            Promise.resolve(owned(hkdf(sha256, ikm, salt, info, length))),
        hkdfAesKey: (ikm, salt, info) =>
            Promise.resolve(wrap(hkdf(sha256, ikm, salt, info, AES_KEY_BYTES))),
        importAesKey: async (bytes) => wrap(bytes),
        async aesGcmEncrypt(key, iv, plain, aad) {
            assertLength(iv, GCM_IV_BYTES, 'The nonce');
            return owned(gcm(raw(key), iv, aad).encrypt(plain));
        },
        aesGcmDecrypt: async (key, iv, sealed, aad) => open(raw(key), iv, sealed, aad),
        async aesGcmUnwrapKey(kek, iv, wrapped, aad) {
            const key = raw(kek);
            if (wrapped.length !== AES_KEY_BYTES + GCM_TAG_BYTES) {
                throw new CryptoFailure('malformed', 'A wrapped key is 32 bytes and its tag');
            }
            return wrap(open(key, iv, wrapped, aad));
        },
        async x25519KeyPair() {
            const privateKey = random.getRandomValues(new Uint8Array(X25519_BYTES));
            return { privateKey, publicKey: owned(x25519.getPublicKey(privateKey)) };
        },
        async x25519PublicKey(privateKey) {
            assertLength(privateKey, X25519_BYTES, 'An X25519 private key');
            return owned(x25519.getPublicKey(privateKey));
        },
        async x25519Shared(privateKey, peerPublicKey) {
            assertLength(privateKey, X25519_BYTES, 'An X25519 private key');
            assertLength(peerPublicKey, X25519_BYTES, 'An X25519 public key');
            try {
                return owned(x25519.getSharedSecret(privateKey, peerPublicKey));
            } catch {
                throw new CryptoFailure(
                    'malformed',
                    'This X25519 public key gives no shared secret'
                );
            }
        }
    };
}
