import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    cellCipher,
    cellContext,
    CryptoFailure,
    sealedKid,
    webCryptoProvider,
    type AesKey,
    type CryptoProvider
} from './index';
import { pureProvider } from './pure';

const providers: [string, CryptoProvider][] = [
    ['webcrypto', webCryptoProvider()],
    ['pure', pureProvider()]
];

const key = (provider: CryptoProvider): Promise<AesKey> =>
    provider.importAesKey(provider.randomBytes(32));

const malformed = (e: unknown): boolean => e instanceof CryptoFailure && e.reason === 'malformed';

for (const [name, provider] of providers) {
    describe(`cells of the browser tier (${name})`, () => {
        it('seals under the current key and opens with any key still held', async () => {
            const [old, current] = [await key(provider), await key(provider)];
            const before = cellCipher(provider, 'password', {
                current: 1,
                keys: new Map([[1, old]])
            });
            const now = cellCipher(provider, 'password', {
                current: 2,
                keys: new Map([
                    [1, old],
                    [2, current]
                ])
            });
            const legacy = await before.seal('an entry', 'entry');
            const fresh = await now.seal('an entry', 'entry');

            assert.deepEqual([sealedKid(legacy), sealedKid(fresh), now.kid], [1, 2, 2]);
            assert.equal(await now.open(legacy, 'entry'), 'an entry');
            assert.equal(await now.open(fresh, 'entry'), 'an entry');
            // A device that only holds the older key does not open what the newer one sealed.
            assert.equal(await before.tryOpen(fresh, 'entry'), null);
        });

        it('binds a cell to its feature and to its label', async () => {
            const keys = { current: 1, keys: new Map([[1, await key(provider)]]) };
            const vault = cellCipher(provider, 'password', keys);
            const sealed = await vault.seal('secret', 'entry');

            assert.equal(await vault.tryOpen(sealed, 'note'), null);
            assert.equal(await cellCipher(provider, 'pdf', keys).tryOpen(sealed, 'entry'), null);
            await assert.rejects(vault.open(sealed, 'note'), CryptoFailure);
        });

        it('answers null for what is not a cell, and throws on open', async () => {
            const cipher = cellCipher(provider, 'password', {
                current: 1,
                keys: new Map([[1, await key(provider)]])
            });
            for (const blob of ['', 'plain text', 'S1.1', 'K1.abcd', 'S1.9.AAAA']) {
                assert.equal(await cipher.tryOpen(blob, 'entry'), null, blob);
            }
            await assert.rejects(cipher.open('plain text', 'entry'), malformed);
        });

        it('refuses to be built without the key it should seal under', async () => {
            assert.throws(
                () => cellCipher(provider, 'password', { current: 3, keys: new Map() }),
                malformed
            );
        });
    });
}

describe('cellContext', () => {
    it('joins a feature and a label, and refuses what could be read as another pair', () => {
        assert.equal(cellContext('x-osint', 'entry'), 'x-osint/entry');
        for (const [feature, label] of [
            ['password/entry', 'x'],
            ['password', 'entry/x'],
            ['', 'entry'],
            ['password', ''],
            ['Password', 'entry']
        ]) {
            assert.throws(() => cellContext(feature, label), malformed, `${feature} ${label}`);
        }
    });
});
