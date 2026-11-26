import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { argon2id as nobleArgon2id } from '@noble/hashes/argon2.js';

import {
    authKey,
    CryptoFailure,
    importHeldKey,
    newClientKey,
    newRecoveryCode,
    newSalt,
    normalizeRecoveryCode,
    openClientKey,
    openSealed,
    passwordCopyFromRecovery,
    recoveryCopyOf,
    rewrapClientKey,
    rewrapRecoveryCopy,
    seal,
    secretKeys,
    surrenderClientKey,
    toBase64Url,
    webCryptoProvider,
    type AesKey,
    type Argon2id,
    type CryptoProvider,
    type KdfSpec
} from './index';
import { pureProvider } from './pure';

/** Argon2id in pure JavaScript: a third implementation, next to the server's and the browser's. */
const argon2id: Argon2id = async (secret, salt, params) =>
    new Uint8Array(
        nobleArgon2id(secret, salt, {
            m: params.memoryKiB,
            t: params.iterations,
            p: params.parallelism,
            dkLen: params.hashLength
        })
    );

/** Small costs: these tests are about what the keys do, not about how long they take to derive. */
const kdf = (provider: CryptoProvider): KdfSpec => ({
    salt: newSalt(provider),
    memoryKiB: 64,
    iterations: 1,
    parallelism: 1
});

const failure = (reason: CryptoFailure['reason']) => (error: unknown) =>
    error instanceof CryptoFailure && error.reason === reason;

/** A key is the one expected when it opens what that one sealed. */
async function sameKey(provider: CryptoProvider, expected: AesKey, actual: AesKey): Promise<void> {
    const blob = await seal(provider, expected, 1, 'same');
    assert.equal(await openSealed(provider, () => actual, blob), 'same');
}

describe('what a secret gives', () => {
    it('the session key the server derives from the same password, under the real costs', async () => {
        const keys = await secretKeys(
            webCryptoProvider(),
            argon2id,
            'correct horse battery staple',
            {
                salt: toBase64Url(
                    new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
                ),
                memoryKiB: 65_536,
                iterations: 3,
                parallelism: 1
            }
        );
        assert.equal(keys.sessionKey, 'zkxByWiEe9FcGqiFZqaI6tDDj-IhxLzuI7tWwPRsaYo');
    });

    it('the auth key the server derives from the same password, and never the session key', async () => {
        const spec = {
            salt: toBase64Url(
                new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
            ),
            memoryKiB: 65_536,
            iterations: 3,
            parallelism: 1
        };
        const key = await authKey(
            webCryptoProvider(),
            argon2id,
            'correct horse battery staple',
            spec
        );
        assert.equal(key, 'oOK_H-0SV7R-7ZwpAzLfZUHeX1smnOqtH-05L55FN4w');
        assert.equal(
            await authKey(pureProvider(), argon2id, 'correct horse battery staple', spec),
            key
        );
        await assert.rejects(
            authKey(webCryptoProvider(), argon2id, 'secret', {
                ...spec,
                salt: 'pas du base64url !'
            }),
            failure('malformed')
        );
    });

    it('the same two keys from either provider, and others from another secret or salt', async () => {
        const [web, pure] = [webCryptoProvider(), pureProvider()];
        const spec = kdf(web);
        const [a, b] = [
            await secretKeys(web, argon2id, 'secret', spec),
            await secretKeys(pure, argon2id, 'secret', spec)
        ];
        assert.equal(a.sessionKey, b.sessionKey);

        const ref = { userId: 1, kid: 1 };
        const made = await newClientKey(web, ref, a.kek);
        await sameKey(
            pure,
            await openClientKey(pure, ref, b.kek, made.wrapped),
            await openClientKey(pure, ref, b.kek, made.wrapped)
        );

        assert.notEqual((await secretKeys(web, argon2id, 'Secret', spec)).sessionKey, a.sessionKey);
        assert.notEqual(
            (await secretKeys(web, argon2id, 'secret', kdf(web))).sessionKey,
            a.sessionKey
        );
        await assert.rejects(
            secretKeys(web, argon2id, 'secret', { ...spec, salt: 'pas du base64url !' }),
            failure('malformed')
        );
    });
});

describe('a recovery code', () => {
    it('reads off paper, never comes out twice, and is stretched however it was typed', () => {
        const provider = webCryptoProvider();
        const codes = new Set<string>();
        for (let round = 0; round < 500; round += 1) {
            const code = newRecoveryCode(provider);
            assert.match(code, /^([A-HJ-NP-Z2-9]{4}-){3}[A-HJ-NP-Z2-9]{4}$/);
            codes.add(code);
        }
        assert.equal(codes.size, 500);
        assert.equal(normalizeRecoveryCode(' k7h2-9qxm 4zpt-rw8n\n'), 'K7H29QXM4ZPTRW8N');
    });
});

for (const provider of [webCryptoProvider(), pureProvider()]) {
    describe(`a client key, with the ${provider.kind} provider`, () => {
        const ref = { userId: 12, kid: 3 };
        const secrets = async () => ({
            password: await secretKeys(provider, argon2id, 'mot de passe', kdf(provider)),
            next: await secretKeys(provider, argon2id, 'nouveau mot de passe', kdf(provider)),
            recovery: await secretKeys(
                provider,
                argon2id,
                normalizeRecoveryCode('K7H2-9QXM-4ZPT-RW8N'),
                kdf(provider)
            ),
            nextRecovery: await secretKeys(
                provider,
                argon2id,
                normalizeRecoveryCode(newRecoveryCode(provider)),
                kdf(provider)
            )
        });

        it('opens under the password it was wrapped for, in its own slot only', async () => {
            const { password, next } = await secrets();
            const { key, wrapped, recoveryWrapped } = await newClientKey(
                provider,
                ref,
                password.kek
            );
            assert.equal(recoveryWrapped, undefined);
            await sameKey(provider, key, await openClientKey(provider, ref, password.kek, wrapped));

            await assert.rejects(
                openClientKey(provider, ref, next.kek, wrapped),
                failure('tampered')
            );
            await assert.rejects(
                openClientKey(provider, { ...ref, kid: 4 }, password.kek, wrapped),
                failure('tampered')
            );
            await assert.rejects(
                openClientKey(provider, { ...ref, userId: 13 }, password.kek, wrapped),
                failure('tampered')
            );
        });

        it('follows a password change', async () => {
            const { password, next } = await secrets();
            const { key, wrapped } = await newClientKey(provider, ref, password.kek);
            const moved = await rewrapClientKey(provider, ref, password.kek, next.kek, wrapped);
            await sameKey(provider, key, await openClientKey(provider, ref, next.kek, moved));
            await assert.rejects(
                openClientKey(provider, ref, password.kek, moved),
                failure('tampered')
            );
            await assert.rejects(
                rewrapClientKey(provider, ref, next.kek, password.kek, wrapped),
                failure('tampered')
            );
        });

        it('comes back from the recovery code when the password is lost', async () => {
            const { password, next, recovery, nextRecovery } = await secrets();
            const { key, wrapped, recoveryWrapped } = await newClientKey(
                provider,
                ref,
                password.kek,
                recovery.kek
            );
            assert.ok(recoveryWrapped);

            const restored = await passwordCopyFromRecovery(
                provider,
                ref,
                recovery.kek,
                next.kek,
                recoveryWrapped
            );
            await sameKey(provider, key, await openClientKey(provider, ref, next.kek, restored));
            // The code that served is replaced: its copy moves under the new one.
            const renewed = await rewrapRecoveryCopy(
                provider,
                ref,
                recovery.kek,
                nextRecovery.kek,
                recoveryWrapped
            );
            const again = await passwordCopyFromRecovery(
                provider,
                ref,
                nextRecovery.kek,
                next.kek,
                renewed
            );
            await sameKey(provider, key, await openClientKey(provider, ref, next.kek, again));

            await assert.rejects(
                passwordCopyFromRecovery(
                    provider,
                    ref,
                    nextRecovery.kek,
                    next.kek,
                    recoveryWrapped
                ),
                failure('tampered')
            );
            // The two copies are not interchangeable, even under the right key.
            await assert.rejects(
                openClientKey(provider, ref, recovery.kek, recoveryWrapped),
                failure('tampered')
            );
            await assert.rejects(
                passwordCopyFromRecovery(provider, ref, password.kek, next.kek, wrapped),
                failure('tampered')
            );
        });

        it('gets its recovery copy later, from a code drawn after it', async () => {
            const { password, next, recovery } = await secrets();
            const { key, wrapped } = await newClientKey(provider, ref, password.kek);
            const copy = await recoveryCopyOf(provider, ref, password.kek, recovery.kek, wrapped);
            const restored = await passwordCopyFromRecovery(
                provider,
                ref,
                recovery.kek,
                next.kek,
                copy
            );
            await sameKey(provider, key, await openClientKey(provider, ref, next.kek, restored));
        });

        it('is handed to the server when password encryption is given up, and comes back the same', async () => {
            const { password, next } = await secrets();
            const { key, wrapped } = await newClientKey(provider, ref, password.kek);
            const held = await surrenderClientKey(provider, ref, password.kek, wrapped);
            assert.match(held, /^[A-Za-z0-9_-]{43}$/);
            await sameKey(provider, key, await importHeldKey(provider, held));

            await assert.rejects(
                surrenderClientKey(provider, ref, next.kek, wrapped),
                failure('tampered')
            );
            await assert.rejects(importHeldKey(provider, 'AAAA'), failure('malformed'));
            await assert.rejects(
                importHeldKey(provider, 'pas du base64url !'),
                failure('malformed')
            );
        });
    });
}
