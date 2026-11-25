import { equalBytes, fromHex, toHex, utf8, type Bytes } from './bytes';
import { deriveAuthKey, deriveClientKek, deriveSessionKey } from './derive';
import { CryptoFailure, type CryptoProvider } from './provider';
import { newWrappedKey, openSealed, rewrapKey, seal, unwrapKey, wrapKey } from './seal';

/**
 * Known answers a provider must give, runnable where it will be used: in the
 * browser that is about to seal with it, on a page served over http, in a test.
 * The constants come from RFC 4231, RFC 5869, RFC 7748 and FIPS 180-4, and from
 * an independent implementation for the rest.
 */
export interface SelfTestResult {
    name: string;
    ok: boolean;
    /** Why it failed. */
    detail?: string;
}

const hex = (text: string): Bytes => {
    const bytes = fromHex(text);
    if (!bytes) throw new Error(`Bad test vector: ${text}`);
    return bytes;
};

const AES = {
    key: hex('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'),
    iv: hex('a0a1a2a3a4a5a6a7a8a9aaab'),
    aad: hex('6465766579652f73656c6674657374'),
    plain: hex('4c652073657276657572206e65206c697420706173206365747465207068726173652e'),
    sealed: hex(
        'aa7d5c5e20b974da1717a7bd625aacb7048c2971e1972109e87a43a60fc30760a11369a420448100bb9c54c325141ce9a98f58'
    )
};

const X25519 = {
    alicePrivate: hex('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a'),
    alicePublic: hex('8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a'),
    bobPrivate: hex('5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb'),
    bobPublic: hex('de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f'),
    shared: hex('4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742')
};

const MASTER = hex('404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f');
const DERIVED = {
    auth: hex('7110d1357e7d8afc6509f19efd3552dc6c288885478b493e15f5aa30b4f491bf'),
    session: hex('cdfe43650de11315da8c5835694ae37c38bf7e55dc8cc5b9f4e4c45dd2dedc7b'),
    clientKek: hex('e2caf1758c32ab694801b632a11bee2b4cb29f05d4479c9b352032fbcb66b121')
};

function same(actual: Bytes, expected: Bytes): void {
    if (!equalBytes(actual, expected)) throw new Error(`got ${toHex(actual)}`);
}

async function refused(
    run: () => Promise<unknown>,
    reason: CryptoFailure['reason']
): Promise<void> {
    try {
        await run();
    } catch (error) {
        if (error instanceof CryptoFailure && error.reason === reason) return;
        throw new Error(`refused for another reason: ${String(error)}`);
    }
    throw new Error('was accepted');
}

/** Flips one bit of the payload of a blob, past its clear prefix. */
function altered(blob: string): string {
    const at = blob.lastIndexOf('.') + 5;
    return blob.slice(0, at) + (blob[at] === 'A' ? 'B' : 'A') + blob.slice(at + 1);
}

function checks(p: CryptoProvider): [string, () => Promise<void>][] {
    return [
        [
            'SHA-256',
            async () =>
                same(
                    await p.sha256(utf8('abc')),
                    hex('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
                )
        ],
        [
            'HMAC-SHA256',
            async () =>
                same(
                    await p.hmacSha256(utf8('Jefe'), utf8('what do ya want for nothing?')),
                    hex('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843')
                )
        ],
        [
            'HKDF-SHA256',
            async () =>
                same(
                    await p.hkdfSha256(
                        new Uint8Array(22).fill(0x0b),
                        hex('000102030405060708090a0b0c'),
                        hex('f0f1f2f3f4f5f6f7f8f9'),
                        42
                    ),
                    hex(
                        '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865'
                    )
                )
        ],
        [
            'AES-256-GCM',
            async () => {
                const key = await p.importAesKey(AES.key);
                same(await p.aesGcmEncrypt(key, AES.iv, AES.plain, AES.aad), AES.sealed);
                same(await p.aesGcmDecrypt(key, AES.iv, AES.sealed, AES.aad), AES.plain);
            }
        ],
        [
            'AES-256-GCM refuses altered bytes',
            async () => {
                const key = await p.importAesKey(AES.key);
                const flipped = AES.sealed.slice();
                flipped[3] ^= 1;
                await refused(() => p.aesGcmDecrypt(key, AES.iv, flipped, AES.aad), 'tampered');
                await refused(
                    () => p.aesGcmDecrypt(key, AES.iv, AES.sealed, utf8('other')),
                    'tampered'
                );
            }
        ],
        [
            'X25519',
            async () => {
                same(await p.x25519PublicKey(X25519.alicePrivate), X25519.alicePublic);
                same(await p.x25519Shared(X25519.alicePrivate, X25519.bobPublic), X25519.shared);
                same(await p.x25519Shared(X25519.bobPrivate, X25519.alicePublic), X25519.shared);
                const fresh = await p.x25519KeyPair();
                same(await p.x25519PublicKey(fresh.privateKey), fresh.publicKey);
            }
        ],
        [
            'Key derivation',
            async () => {
                same(await deriveAuthKey(p, MASTER), DERIVED.auth);
                same(await deriveSessionKey(p, MASTER), DERIVED.session);
                // The key-wrapping key cannot be read back: what it wraps must unwrap under its known bytes.
                const wrapped = await wrapKey(
                    p,
                    await deriveClientKek(p, MASTER),
                    AES.key,
                    'selftest'
                );
                await unwrapKey(p, await p.importAesKey(DERIVED.clientKek), wrapped, 'selftest');
            }
        ],
        [
            'Sealed cell',
            async () => {
                const key = await p.importAesKey(AES.key);
                const keyOf = (kid: number) => (kid === 7 ? key : null);
                const blob = await seal(p, key, 7, 'héhé 🔐', 'notes:body:12');
                if ((await openSealed(p, keyOf, blob, 'notes:body:12')) !== 'héhé 🔐') {
                    throw new Error('round trip');
                }
                await refused(
                    () => openSealed(p, keyOf, altered(blob), 'notes:body:12'),
                    'tampered'
                );
                await refused(() => openSealed(p, keyOf, blob, 'notes:body:13'), 'tampered');
                await refused(
                    () => openSealed(p, () => key, blob.replace('S1.7.', 'S1.8.'), 'notes:body:12'),
                    'tampered'
                );
                await refused(() => openSealed(p, () => null, blob, 'notes:body:12'), 'malformed');
            }
        ],
        [
            'Wrapped key',
            async () => {
                const [first, second] = [
                    await p.importAesKey(AES.key),
                    await p.importAesKey(DERIVED.session)
                ];
                const { key, wrapped } = await newWrappedKey(p, first, 'ck:user:1');
                const blob = await seal(p, key, 1, 'ok');
                const moved = await rewrapKey(p, first, second, wrapped, 'ck:user:1');
                const again = await unwrapKey(p, second, moved, 'ck:user:1');
                if ((await openSealed(p, () => again, blob)) !== 'ok') {
                    throw new Error('round trip');
                }
                await refused(() => unwrapKey(p, first, moved, 'ck:user:1'), 'tampered');
                await refused(() => unwrapKey(p, second, moved, 'ck:user:2'), 'tampered');
                await refused(() => unwrapKey(p, second, altered(moved), 'ck:user:1'), 'tampered');
            }
        ]
    ];
}

/** Runs every known answer against `provider`. Never throws: a failure is a result. */
export async function selfTest(provider: CryptoProvider): Promise<SelfTestResult[]> {
    const results: SelfTestResult[] = [];
    for (const [name, run] of checks(provider)) {
        try {
            await run();
            results.push({ name, ok: true });
        } catch (error) {
            results.push({
                name,
                ok: false,
                detail: error instanceof Error ? error.message : String(error)
            });
        }
    }
    return results;
}
