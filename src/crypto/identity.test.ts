import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    CryptoFailure,
    deviceKeyFingerprint,
    fromBase64Url,
    identityFingerprint,
    identityKeyFromBase64Url,
    newIdentity,
    openIdentity,
    rewrapIdentity,
    toBase64Url,
    webCryptoProvider,
    wrapKey,
    type AesKey,
    type CryptoProvider
} from './index';
import { pureProvider } from './pure';

const PROVIDERS: readonly CryptoProvider[] = [webCryptoProvider(), pureProvider()];
const USER = 12;

const failure = (reason: CryptoFailure['reason']) => (error: unknown) =>
    error instanceof CryptoFailure && error.reason === reason;

const kekOf = (provider: CryptoProvider): Promise<AesKey> =>
    provider.importAesKey(provider.randomBytes(32));

/** What a second device of the account reads from what the first one stored. */
async function fingerprintOf(
    provider: CryptoProvider,
    kek: AesKey,
    stored: { publicKey: string; wrapped: string }
): Promise<string> {
    const pair = await openIdentity(provider, USER, { kek, copy: 'password' }, stored);
    return identityFingerprint(provider, pair.publicKey);
}

for (const provider of PROVIDERS) {
    describe(`an account's identity, with the ${provider.kind} provider`, () => {
        it('opens under the password key to the pair whose public key was announced', async () => {
            const kek = await kekOf(provider);
            const made = await newIdentity(provider, USER, kek);
            assert.match(made.wrapped, /^I1\.[A-Za-z0-9_-]{80}$/);
            assert.equal(made.recoveryWrapped, undefined);
            const pair = await openIdentity(provider, USER, { kek, copy: 'password' }, made);
            assert.equal(toBase64Url(pair.publicKey), made.publicKey);
            assert.deepEqual(await provider.x25519PublicKey(pair.privateKey), pair.publicKey);
        });

        it('does not open under another key, for another account, or from the other slot', async () => {
            const kek = await kekOf(provider);
            const recoveryKek = await kekOf(provider);
            const made = await newIdentity(provider, USER, kek, recoveryKek);
            assert.ok(made.recoveryWrapped);
            const password = { kek, copy: 'password' } as const;
            await assert.rejects(
                openIdentity(provider, USER, { kek: recoveryKek, copy: 'password' }, made),
                failure('tampered')
            );
            await assert.rejects(
                openIdentity(provider, USER + 1, password, made),
                failure('tampered')
            );
            await assert.rejects(
                openIdentity(provider, USER, password, { ...made, wrapped: made.recoveryWrapped }),
                failure('tampered')
            );
            await assert.rejects(
                openIdentity(provider, USER, { kek, copy: 'recovery' }, made),
                failure('tampered')
            );
        });

        it('refuses a public key that is not that of the wrapped private key', async () => {
            const kek = await kekOf(provider);
            const made = await newIdentity(provider, USER, kek);
            const other = await newIdentity(provider, USER, kek);
            await assert.rejects(
                openIdentity(
                    provider,
                    USER,
                    { kek, copy: 'password' },
                    { publicKey: other.publicKey, wrapped: made.wrapped }
                ),
                failure('tampered')
            );
        });

        it('reads a wrapped identity only: not a wrapped client key, not a cut blob', async () => {
            const kek = await kekOf(provider);
            const made = await newIdentity(provider, USER, kek);
            const password = { kek, copy: 'password' } as const;
            const asClientKey = await wrapKey(
                provider,
                kek,
                provider.randomBytes(32),
                'ck:user:12'
            );
            for (const wrapped of [
                asClientKey,
                made.wrapped.slice(0, -4),
                `${made.wrapped}.x`,
                ''
            ]) {
                await assert.rejects(
                    openIdentity(provider, USER, password, { ...made, wrapped }),
                    failure('malformed')
                );
            }
        });

        it('keeps its fingerprint through a password change', async () => {
            const kek = await kekOf(provider);
            const next = await kekOf(provider);
            const made = await newIdentity(provider, USER, kek);
            const wrapped = await rewrapIdentity(
                provider,
                USER,
                { kek, copy: 'password' },
                { kek: next, copy: 'password' },
                made.wrapped
            );
            assert.notEqual(wrapped, made.wrapped);
            assert.equal(
                await fingerprintOf(provider, next, { ...made, wrapped }),
                await fingerprintOf(provider, kek, made)
            );
            await assert.rejects(
                fingerprintOf(provider, kek, { ...made, wrapped }),
                failure('tampered')
            );
        });

        it('comes back from its recovery copy, under a new password and a new code', async () => {
            const kek = await kekOf(provider);
            const code = await kekOf(provider);
            const made = await newIdentity(provider, USER, kek);
            // A code drawn after the pair: its copy is made from the wrap under the password.
            const copy = await rewrapIdentity(
                provider,
                USER,
                { kek, copy: 'password' },
                { kek: code, copy: 'recovery' },
                made.wrapped
            );
            const nextKek = await kekOf(provider);
            const nextCode = await kekOf(provider);
            const wrapped = await rewrapIdentity(
                provider,
                USER,
                { kek: code, copy: 'recovery' },
                { kek: nextKek, copy: 'password' },
                copy
            );
            const nextCopy = await rewrapIdentity(
                provider,
                USER,
                { kek: code, copy: 'recovery' },
                { kek: nextCode, copy: 'recovery' },
                copy
            );
            assert.equal(
                await fingerprintOf(provider, nextKek, { ...made, wrapped }),
                await fingerprintOf(provider, kek, made)
            );
            const again = await openIdentity(
                provider,
                USER,
                { kek: nextCode, copy: 'recovery' },
                { ...made, wrapped: nextCopy }
            );
            assert.equal(toBase64Url(again.publicKey), made.publicKey);
            await assert.rejects(
                rewrapIdentity(
                    provider,
                    USER,
                    { kek: nextCode, copy: 'recovery' },
                    { kek: nextKek, copy: 'password' },
                    copy
                ),
                failure('tampered')
            );
        });
    });
}

describe('the fingerprint of an identity key', () => {
    const VECTORS: readonly (readonly [string, string])[] = [
        ['EyxEK-AQ-9V-cmAzKKp25x_MwVA6riGTJ9FNnJmT9HI', '248B-2LWR-4BMA-6UEM-RJ3L'],
        ['AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '3TJW-KUUD-UZU3-PAFD-ESGT']
    ];

    for (const provider of PROVIDERS) {
        it(`is the same on every device, with the ${provider.kind} provider`, async () => {
            for (const [base64url, fingerprint] of VECTORS) {
                const key = identityKeyFromBase64Url(base64url);
                assert.ok(key);
                assert.equal(await identityFingerprint(provider, key), fingerprint);
            }
        });
    }

    it('is not the fingerprint the same bytes would have as a device key', async () => {
        const provider = webCryptoProvider();
        const key = fromBase64Url(VECTORS[0][0]);
        assert.ok(key);
        assert.notEqual(
            await identityFingerprint(provider, key),
            await deviceKeyFingerprint(provider, key)
        );
    });

    it('is computed over 32 bytes in canonical base64url, and nothing else', async () => {
        assert.equal(identityKeyFromBase64Url('pas une clé'), null);
        assert.equal(identityKeyFromBase64Url('A'.repeat(42)), null);
        assert.equal(identityKeyFromBase64Url(`${'A'.repeat(42)}B`), null);
        assert.equal(identityKeyFromBase64Url(`${'A'.repeat(43)}=`), null);
        await assert.rejects(
            identityFingerprint(webCryptoProvider(), new Uint8Array(31)),
            RangeError
        );
    });
});
