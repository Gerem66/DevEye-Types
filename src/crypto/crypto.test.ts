import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
import { describe, it } from 'node:test';

import {
    ARGON2_LIGHT,
    ARGON2_STANDARD,
    concat,
    CryptoFailure,
    deriveAuthKey,
    deriveSessionKey,
    equalBytes,
    fromBase64Url,
    fromHex,
    isWrappedKey,
    newWrappedKey,
    openSealed,
    seal,
    sealedKid,
    selfTest,
    toBase64Url,
    toHex,
    unwrapKey,
    utf8,
    webCryptoProvider,
    wrapKey,
    pickProvider,
    type AesKey,
    type Bytes,
    type CryptoProvider
} from './index';
import { pureProvider } from './pure';

/** Node's own crypto is the referee: an implementation neither provider calls. */
const PROVIDERS: readonly CryptoProvider[] = [webCryptoProvider(), pureProvider()];
const random = (length: number): Bytes => new Uint8Array(nodeCrypto.randomBytes(length));
const upTo = (max: number): number => nodeCrypto.randomInt(max + 1);

const failure = (reason: CryptoFailure['reason']) => (error: unknown) =>
    error instanceof CryptoFailure && error.reason === reason;
const anyFailure = (error: unknown): boolean => error instanceof CryptoFailure;

function nodeGcm(key: Bytes, iv: Bytes, plain: Bytes, aad: Bytes): Bytes {
    const cipher = nodeCrypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(aad);
    return new Uint8Array(
        Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()])
    );
}

for (const provider of PROVIDERS) {
    describe(`with the ${provider.kind} provider`, () => {
        describe('the provider gives the bytes any other implementation gives', () => {
            it('passes every known answer', async () => {
                const failed = (await selfTest(provider)).filter((result) => !result.ok);
                assert.deepEqual(failed, []);
            });

            it('AES-256-GCM, both ways, against Node', async () => {
                for (let round = 0; round < 40; round += 1) {
                    const [raw, iv, plain, aad] = [
                        random(32),
                        random(12),
                        random(upTo(300)),
                        random(upTo(40))
                    ];
                    const key = await provider.importAesKey(raw);
                    const sealed = await provider.aesGcmEncrypt(key, iv, plain, aad);
                    assert.equal(toHex(sealed), toHex(nodeGcm(raw, iv, plain, aad)));
                    assert.equal(
                        toHex(await provider.aesGcmDecrypt(key, iv, sealed, aad)),
                        toHex(plain)
                    );
                }
            });

            it('with no associated data, as with an empty one', async () => {
                const [raw, iv, plain] = [random(32), random(12), random(20)];
                const key = await provider.importAesKey(raw);
                const sealed = await provider.aesGcmEncrypt(key, iv, plain);
                assert.equal(toHex(sealed), toHex(nodeGcm(raw, iv, plain, new Uint8Array(0))));
                assert.equal(toHex(await provider.aesGcmDecrypt(key, iv, sealed)), toHex(plain));
            });

            it('SHA-256, HMAC and HKDF against Node', async () => {
                for (let round = 0; round < 40; round += 1) {
                    const [key, data, salt, info] = [
                        random(1 + upTo(80)),
                        random(upTo(200)),
                        random(upTo(40)),
                        random(upTo(40))
                    ];
                    const length = 1 + upTo(95);
                    assert.equal(
                        toHex(await provider.sha256(data)),
                        nodeCrypto.createHash('sha256').update(data).digest('hex')
                    );
                    assert.equal(
                        toHex(await provider.hmacSha256(key, data)),
                        nodeCrypto.createHmac('sha256', key).update(data).digest('hex')
                    );
                    assert.equal(
                        toHex(await provider.hkdfSha256(key, salt, info, length)),
                        Buffer.from(
                            nodeCrypto.hkdfSync('sha256', key, salt, info, length)
                        ).toString('hex')
                    );
                }
            });

            it('a key derived in place is the key its bytes would give', async () => {
                const [ikm, salt, info, iv, plain] = [
                    random(32),
                    random(16),
                    utf8('label'),
                    random(12),
                    random(50)
                ];
                const inPlace = await provider.hkdfAesKey(ikm, salt, info);
                const fromBytes = await provider.importAesKey(
                    await provider.hkdfSha256(ikm, salt, info, 32)
                );
                const sealed = await provider.aesGcmEncrypt(inPlace, iv, plain);
                assert.equal(
                    toHex(await provider.aesGcmDecrypt(fromBytes, iv, sealed)),
                    toHex(plain)
                );
            });

            it('X25519 against Node', async () => {
                for (let round = 0; round < 10; round += 1) {
                    const theirs = nodeCrypto.generateKeyPairSync('x25519');
                    const theirPublic = new Uint8Array(
                        Buffer.from(theirs.publicKey.export({ format: 'jwk' }).x!, 'base64url')
                    );
                    const ours = await provider.x25519KeyPair();
                    const ourPublic = nodeCrypto.createPublicKey({
                        key: { kty: 'OKP', crv: 'X25519', x: toBase64Url(ours.publicKey) },
                        format: 'jwk'
                    });
                    assert.equal(
                        toHex(await provider.x25519Shared(ours.privateKey, theirPublic)),
                        nodeCrypto
                            .diffieHellman({ privateKey: theirs.privateKey, publicKey: ourPublic })
                            .toString('hex')
                    );
                }
            });
        });

        describe('the provider refuses what it must', () => {
            it('altered bytes, a wrong nonce, a wrong key, other associated data', async () => {
                const [raw, iv, plain, aad] = [random(32), random(12), random(64), random(8)];
                const key = await provider.importAesKey(raw);
                const sealed = await provider.aesGcmEncrypt(key, iv, plain, aad);
                for (let at = 0; at < sealed.length; at += 1) {
                    const flipped = sealed.slice();
                    flipped[at] ^= 0x01;
                    await assert.rejects(
                        provider.aesGcmDecrypt(key, iv, flipped, aad),
                        failure('tampered')
                    );
                }
                await assert.rejects(
                    provider.aesGcmDecrypt(key, random(12), sealed, aad),
                    failure('tampered')
                );
                await assert.rejects(
                    provider.aesGcmDecrypt(
                        await provider.importAesKey(random(32)),
                        iv,
                        sealed,
                        aad
                    ),
                    failure('tampered')
                );
                await assert.rejects(provider.aesGcmDecrypt(key, iv, sealed), failure('tampered'));
                await assert.rejects(
                    provider.aesGcmDecrypt(key, iv, sealed.slice(0, 10), aad),
                    failure('tampered')
                );
            });

            it('a key or a nonce of the wrong size, a key of another provider', async () => {
                await assert.rejects(provider.importAesKey(random(16)), failure('malformed'));
                const key = await provider.importAesKey(random(32));
                await assert.rejects(
                    provider.aesGcmEncrypt(key, random(16), random(4)),
                    failure('malformed')
                );
                const foreign: AesKey = {
                    provider: provider.kind === 'pure' ? 'webcrypto' : 'pure'
                };
                await assert.rejects(
                    provider.aesGcmEncrypt(foreign, random(12), random(4)),
                    failure('malformed')
                );
            });

            it('an X25519 public key that gives no secret', async () => {
                const { privateKey } = await provider.x25519KeyPair();
                await assert.rejects(
                    provider.x25519Shared(privateKey, new Uint8Array(32)),
                    failure('malformed')
                );
                await assert.rejects(
                    provider.x25519Shared(privateKey, random(31)),
                    failure('malformed')
                );
            });

            it(
                'a key handed to another tab still works, and still hides its bytes',
                { skip: provider.kind !== 'webcrypto' },
                async () => {
                    const [raw, iv, plain] = [random(32), random(12), random(30)];
                    const key = await provider.importAesKey(raw);
                    const sealed = await provider.aesGcmEncrypt(key, iv, plain);
                    const cloned = structuredClone(key);
                    assert.equal(
                        toHex(await provider.aesGcmDecrypt(cloned, iv, sealed)),
                        toHex(plain)
                    );
                    const handle = (cloned as unknown as { handle: nodeCrypto.webcrypto.CryptoKey })
                        .handle;
                    assert.equal(handle.extractable, false);
                    await assert.rejects(nodeCrypto.webcrypto.subtle.exportKey('raw', handle));
                }
            );
        });

        describe('a sealed cell', () => {
            const keys = async () => {
                const [current, former] = [
                    await provider.importAesKey(random(32)),
                    await provider.importAesKey(random(32))
                ];
                return {
                    current,
                    former,
                    keyOf: (kid: number) => (kid === 2 ? current : kid === 1 ? former : null)
                };
            };

            it('reads back, whatever the text', async () => {
                const { current, keyOf } = await keys();
                for (const text of [
                    '',
                    'a',
                    'héhé 🔐',
                    'x'.repeat(1_200_000),
                    '{"a":[1,2,{"b":null}]}',
                    '\u0000￿'
                ]) {
                    const blob = await seal(provider, current, 2, text, 'notes:body:9');
                    assert.equal(sealedKid(blob), 2);
                    assert.match(blob, /^S1\.2\.[A-Za-z0-9_-]+$/);
                    assert.equal(await openSealed(provider, keyOf, blob, 'notes:body:9'), text);
                }
            });

            it('never comes out twice the same, and opens under the key it names', async () => {
                const { current, former, keyOf } = await keys();
                const [first, second, old] = [
                    await seal(provider, current, 2, 'same'),
                    await seal(provider, current, 2, 'same'),
                    await seal(provider, former, 1, 'older')
                ];
                assert.notEqual(first, second);
                assert.equal(await openSealed(provider, keyOf, old), 'older');
            });

            it('does not open once any character of it has changed', async () => {
                const { current, keyOf } = await keys();
                const blob = await seal(
                    provider,
                    current,
                    2,
                    'the server keeps this and cannot read it',
                    'ctx'
                );
                const alphabet =
                    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.';
                for (let at = 0; at < blob.length; at += 1) {
                    const other = alphabet[(alphabet.indexOf(blob[at]) + 1) % alphabet.length];
                    const changed = blob.slice(0, at) + other + blob.slice(at + 1);
                    await assert.rejects(
                        openSealed(provider, keyOf, changed, 'ctx'),
                        anyFailure,
                        `position ${at}`
                    );
                }
                await assert.rejects(
                    openSealed(provider, keyOf, blob.slice(0, -4), 'ctx'),
                    anyFailure
                );
                await assert.rejects(openSealed(provider, keyOf, `${blob}AAAA`, 'ctx'), anyFailure);
            });

            it('does not open on another row, under another key id, or without its key', async () => {
                const { current, keyOf } = await keys();
                const blob = await seal(provider, current, 2, 'secret', 'vault:secret:4');
                await assert.rejects(
                    openSealed(provider, keyOf, blob, 'vault:secret:5'),
                    failure('tampered')
                );
                await assert.rejects(openSealed(provider, keyOf, blob), failure('tampered'));
                // The same key behind another id: the id is authenticated, not a hint.
                await assert.rejects(
                    openSealed(
                        provider,
                        () => current,
                        blob.replace('S1.2.', 'S1.3.'),
                        'vault:secret:4'
                    ),
                    failure('tampered')
                );
                await assert.rejects(
                    openSealed(provider, () => null, blob, 'vault:secret:4'),
                    failure('malformed')
                );
            });

            it('is told from everything else by its prefix alone', () => {
                const serverBlob = Buffer.from(random(60)).toString('base64');
                const cases: [string, number | null][] = [
                    ['S1.0.AAAA', 0],
                    ['S1.4294967295.AAAA', 4294967295],
                    ['S1.4294967296.AAAA', null],
                    ['S1.01.AAAA', null],
                    ['S1.-1.AAAA', null],
                    ['S1.1e3.AAAA', null],
                    ['S1..AAAA', null],
                    ['S1.1', null],
                    ['S1.1.AAAA.BBBB', null],
                    ['S2.1.AAAA', null],
                    ['s1.1.AAAA', null],
                    ['K1.AAAA', null],
                    [serverBlob, null],
                    ['', null],
                    ['plain text. With dots. Twice.', null]
                ];
                for (const [blob, kid] of cases) assert.equal(sealedKid(blob), kid, blob);
            });

            it('answers garbage with a refusal, never with anything else', async () => {
                const { current, keyOf } = await keys();
                const valid = await seal(provider, current, 2, 'x');
                for (let round = 0; round < 400; round += 1) {
                    const noise = Buffer.from(random(upTo(80))).toString(
                        round % 2 ? 'base64url' : 'latin1'
                    );
                    const candidates = [
                        noise,
                        `S1.2.${noise}`,
                        `S1.${noise}.${noise}`,
                        valid.slice(0, upTo(valid.length))
                    ];
                    for (const blob of candidates) {
                        await openSealed(provider, keyOf, blob).then(
                            (text) => assert.equal(blob, valid, `opened as ${text}`),
                            (error: unknown) =>
                                assert.ok(error instanceof CryptoFailure, String(error))
                        );
                    }
                }
            });
        });

        describe('a wrapped key', () => {
            it('unwraps under its key and its slot only', async () => {
                const [kek, other, raw] = [
                    await provider.importAesKey(random(32)),
                    await provider.importAesKey(random(32)),
                    random(32)
                ];
                const wrapped = await wrapKey(provider, kek, raw, 'ck:user:7');
                assert.ok(isWrappedKey(wrapped));
                assert.equal(sealedKid(wrapped), null);

                const key = await unwrapKey(provider, kek, wrapped, 'ck:user:7');
                const blob = await seal(provider, await provider.importAesKey(raw), 1, 'same key');
                assert.equal(await openSealed(provider, () => key, blob), 'same key');

                await assert.rejects(
                    unwrapKey(provider, other, wrapped, 'ck:user:7'),
                    failure('tampered')
                );
                await assert.rejects(
                    unwrapKey(provider, kek, wrapped, 'ck:user:8'),
                    failure('tampered')
                );
                await assert.rejects(
                    unwrapKey(provider, kek, 'S1.1.AAAA', 'ck:user:7'),
                    failure('malformed')
                );
                await assert.rejects(
                    unwrapKey(provider, kek, 'K1.AAAA', 'ck:user:7'),
                    failure('malformed')
                );
                await assert.rejects(
                    wrapKey(provider, kek, random(31), 'ck:user:7'),
                    failure('malformed')
                );
                const short = await provider.aesGcmEncrypt(kek, random(12), random(31));
                await assert.rejects(
                    provider.aesGcmUnwrapKey(kek, random(12), short),
                    failure('malformed')
                );
            });

            it('holds a key nobody has seen, usable at once', async () => {
                const kek = await provider.importAesKey(random(32));
                const { key, wrapped } = await newWrappedKey(provider, kek, 'ck:user:7');
                const blob = await seal(provider, key, 1, 'fresh');
                const again = await unwrapKey(provider, kek, wrapped, 'ck:user:7');
                assert.equal(await openSealed(provider, () => again, blob), 'fresh');
            });
        });

        describe('what a password gives', () => {
            it('one key per purpose, none telling another', async () => {
                const master = random(32);
                const [auth, session] = [
                    await deriveAuthKey(provider, master),
                    await deriveSessionKey(provider, master)
                ];
                assert.equal(auth.length, 32);
                assert.equal(session.length, 32);
                assert.ok(!equalBytes(auth, session));
                assert.ok(!equalBytes(auth, master));
                assert.equal(toHex(await deriveAuthKey(provider, master)), toHex(auth));
            });

            it('costs what the server derives under today, and OWASP’s lighter setting', () => {
                assert.deepEqual(ARGON2_STANDARD, {
                    memoryKiB: 65_536,
                    iterations: 3,
                    parallelism: 1,
                    hashLength: 32
                });
                assert.deepEqual(ARGON2_LIGHT, {
                    memoryKiB: 47_104,
                    iterations: 1,
                    parallelism: 1,
                    hashLength: 32
                });
            });
        });
    });
}

describe('bytes', () => {
    it('base64url and hex read back what they wrote, and nothing else', () => {
        for (let round = 0; round < 200; round += 1) {
            const bytes = random(upTo(100));
            assert.equal(toHex(fromBase64Url(toBase64Url(bytes))!), toHex(bytes));
            assert.equal(toBase64Url(bytes), Buffer.from(bytes).toString('base64url'));
            assert.equal(toHex(fromHex(toHex(bytes))!), toHex(bytes));
        }
        // `AB` and `AA` decode to the same byte: only the canonical one is read.
        for (const bad of ['A', 'AA=', 'AA+A', 'AA/A', 'AA A', 'é', 'AB']) {
            assert.equal(fromBase64Url(bad), null, bad);
        }
        for (const bad of ['a', 'zz', '0x00', ' 00']) assert.equal(fromHex(bad), null, bad);
        assert.equal(toHex(concat(utf8('a'), new Uint8Array(0), utf8('bc'))), '616263');
    });
});

describe('the two providers are one', () => {
    const [web, pure] = PROVIDERS;

    it('each opens what the other sealed', async () => {
        const raw = random(32);
        const [webKey, pureKey] = [await web.importAesKey(raw), await pure.importAesKey(raw)];
        const fromWeb = await seal(web, webKey, 4, 'du navigateur', 'ctx');
        const fromPure = await seal(pure, pureKey, 4, 'du repli', 'ctx');
        assert.equal(await openSealed(pure, () => pureKey, fromWeb, 'ctx'), 'du navigateur');
        assert.equal(await openSealed(web, () => webKey, fromPure, 'ctx'), 'du repli');

        const kek = random(32);
        const wrapped = await wrapKey(web, await web.importAesKey(kek), raw, 'ck:user:1');
        const unwrapped = await unwrapKey(pure, await pure.importAesKey(kek), wrapped, 'ck:user:1');
        assert.equal(await openSealed(pure, () => unwrapped, fromWeb, 'ctx'), 'du navigateur');
    });

    it('each derives the keys the other derives, and agrees on a shared secret', async () => {
        const master = random(32);
        assert.equal(
            toHex(await deriveAuthKey(web, master)),
            toHex(await deriveAuthKey(pure, master))
        );
        assert.equal(
            toHex(await deriveSessionKey(web, master)),
            toHex(await deriveSessionKey(pure, master))
        );
        const [ours, theirs] = [await web.x25519KeyPair(), await pure.x25519KeyPair()];
        assert.equal(
            toHex(await web.x25519Shared(ours.privateKey, theirs.publicKey)),
            toHex(await pure.x25519Shared(theirs.privateKey, ours.publicKey))
        );
    });
});

describe('the provider a host gets', () => {
    const host = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
    const withCrypto = async (value: unknown, run: () => Promise<void>): Promise<void> => {
        Object.defineProperty(globalThis, 'crypto', { configurable: true, value });
        try {
            await run();
        } finally {
            Object.defineProperty(globalThis, 'crypto', host);
        }
    };
    const real = nodeCrypto.webcrypto;
    const getRandomValues = real.getRandomValues.bind(real);

    it('is WebCrypto where the page may use it', async () => {
        assert.equal((await pickProvider()).kind, 'webcrypto');
    });

    it('is pure JavaScript on a page served over http, with every known answer', async () => {
        await withCrypto({ getRandomValues }, async () => {
            const provider = await pickProvider();
            assert.equal(provider.kind, 'pure');
            assert.deepEqual(
                (await selfTest(provider)).filter((result) => !result.ok),
                []
            );
        });
    });

    it('borrows X25519 alone from pure JavaScript when WebCrypto lacks the curve', async () => {
        const named = (algorithm: unknown): unknown =>
            typeof algorithm === 'string' ? algorithm : (algorithm as { name?: string }).name;
        const subtle = new Proxy(real.subtle, {
            get(target, property) {
                const member = Reflect.get(target, property) as unknown;
                if (typeof member !== 'function') return member;
                return (...args: unknown[]) => {
                    const algorithm = property === 'importKey' ? args[2] : args[0];
                    if (named(algorithm) === 'X25519') {
                        return Promise.reject(
                            new DOMException('Unrecognized name.', 'NotSupportedError')
                        );
                    }
                    return (member as (...a: unknown[]) => unknown).apply(target, args);
                };
            }
        });
        await withCrypto({ getRandomValues, subtle }, async () => {
            const provider = await pickProvider();
            assert.equal(provider.kind, 'webcrypto');
            assert.deepEqual(
                (await selfTest(provider)).filter((result) => !result.ok),
                []
            );
        });
    });

    it('is nothing at all without a source of randomness', async () => {
        await withCrypto(undefined, async () => {
            await assert.rejects(pickProvider(), failure('unsupported'));
        });
    });
});
