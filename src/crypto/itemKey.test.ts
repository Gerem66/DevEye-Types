import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    cellCipher,
    CryptoFailure,
    isItemSealed,
    ITEM_SEAL_BYTES,
    itemBytes,
    itemText,
    newItemKey,
    openItemKey,
    utf8,
    webCryptoProvider,
    type CellCipher,
    type CryptoProvider
} from './index';
import { pureProvider } from './pure';

const providers: [string, CryptoProvider][] = [
    ['webcrypto', webCryptoProvider()],
    ['pure', pureProvider()]
];

const tierOf = async (provider: CryptoProvider, kid = 1): Promise<CellCipher> =>
    cellCipher(provider, 'whiteboard', {
        current: kid,
        keys: new Map([[kid, await provider.importAesKey(provider.randomBytes(32))]])
    });

const failure =
    (reason: CryptoFailure['reason']) =>
    (e: unknown): boolean =>
        e instanceof CryptoFailure && e.reason === reason;

for (const [name, provider] of providers) {
    describe(`item keys (${name})`, () => {
        it('seals text and bytes under the key of the item, and opens them from its cell', async () => {
            const tier = await tierOf(provider);
            const made = await newItemKey(provider, tier, 'boardKey');
            const text = await made.cipher.seal('{"type":"rectangle"}', 'element');
            const bytes = await made.cipher.sealBytes(utf8('an image'), 'file', 'f1');

            assert.equal(isItemSealed(text), true);
            assert.equal(bytes.length, utf8('an image').length + ITEM_SEAL_BYTES);

            const again = await openItemKey(provider, tier, 'boardKey', made.cell);
            assert.equal(await again.open(text, 'element'), '{"type":"rectangle"}');
            assert.deepEqual(await again.openBytes(bytes, 'file', 'f1'), utf8('an image'));
            assert.equal(await again.open(await again.seal('', 'title'), 'title'), '');
        });

        it('carries sealed bytes as text, and reads them back', async () => {
            const { cipher } = await newItemKey(provider, await tierOf(provider), 'boardKey');
            const sealed = await cipher.sealBytes(Uint8Array.of(0, 255, 1, 254), 'element', 'e1');
            const text = itemText(sealed);

            assert.equal(isItemSealed(text), true);
            assert.deepEqual(itemBytes(text), sealed);
            assert.deepEqual(
                await cipher.openBytes(itemBytes(text) ?? new Uint8Array(), 'element', 'e1'),
                Uint8Array.of(0, 255, 1, 254)
            );
            assert.deepEqual(
                itemBytes(await cipher.seal('a stroke', 'element'))?.length,
                utf8('a stroke').length + ITEM_SEAL_BYTES
            );
            for (const blob of ['', 'a stroke', 'I1.', `S1.1.${text.slice(3)}`, `${text}=`]) {
                assert.equal(itemBytes(blob), null, blob);
            }
        });

        it('binds a part to its label and to what it is bound to', async () => {
            const { cipher } = await newItemKey(provider, await tierOf(provider), 'boardKey');
            const title = await cipher.seal('Budget', 'title');
            const image = await cipher.sealBytes(utf8('an image'), 'file', 'f1');

            assert.equal(await cipher.tryOpen(title, 'preview'), null);
            assert.equal(await cipher.tryOpen(title, 'title', 'f1'), null);
            await assert.rejects(cipher.open(title, 'preview'), failure('tampered'));
            await assert.rejects(cipher.openBytes(image, 'file', 'f2'), failure('tampered'));
            await assert.rejects(cipher.openBytes(image, 'file'), failure('tampered'));
        });

        it('does not open the parts of another item', async () => {
            const tier = await tierOf(provider);
            const [one, other] = [
                await newItemKey(provider, tier, 'boardKey'),
                await newItemKey(provider, tier, 'boardKey')
            ];
            const sealed = await one.cipher.seal('a stroke', 'element');

            assert.notEqual(one.cell, other.cell);
            assert.equal(await other.cipher.tryOpen(sealed, 'element'), null);
        });

        it('follows its cell under another key of the tier', async () => {
            const [before, after] = [await tierOf(provider, 1), await tierOf(provider, 2)];
            const made = await newItemKey(provider, before, 'boardKey');
            const sealed = await made.cipher.seal('a stroke', 'element');
            const moved = await after.seal(await before.open(made.cell, 'boardKey'), 'boardKey');

            const cipher = await openItemKey(provider, after, 'boardKey', moved);
            assert.equal(await cipher.open(sealed, 'element'), 'a stroke');
            await assert.rejects(
                openItemKey(provider, after, 'boardKey', made.cell),
                CryptoFailure
            );
        });

        it('refuses a cell that holds something else than a key, or under another label', async () => {
            const tier = await tierOf(provider);
            const made = await newItemKey(provider, tier, 'boardKey');

            await assert.rejects(
                openItemKey(provider, tier, 'boardKey', await tier.seal('a note', 'boardKey')),
                failure('malformed')
            );
            await assert.rejects(openItemKey(provider, tier, 'other', made.cell), CryptoFailure);
        });

        it('answers null for what is not sealed under an item key, and throws on open', async () => {
            const { cipher } = await newItemKey(provider, await tierOf(provider), 'boardKey');
            const sealed = await cipher.seal('a stroke', 'element');
            const cut = sealed.slice(0, 30);
            const altered = `${sealed.slice(0, -2)}${sealed.endsWith('AA') ? 'BB' : 'AA'}`;

            for (const blob of ['', 'a stroke', 'I1.', cut, `S1.1.${sealed.slice(3)}`, altered]) {
                assert.equal(await cipher.tryOpen(blob, 'element'), null, blob);
            }
            await assert.rejects(cipher.open('a stroke', 'element'), failure('malformed'));
            await assert.rejects(cipher.open(altered, 'element'), failure('tampered'));
            await assert.rejects(
                cipher.openBytes(new Uint8Array(ITEM_SEAL_BYTES - 1), 'file'),
                failure('malformed')
            );
            await assert.rejects(cipher.seal('a stroke', 'Not a label'), failure('malformed'));
        });
    });
}

describe('isItemSealed', () => {
    it('reads the shape only', () => {
        const payload = 'A'.repeat(38);
        assert.equal(isItemSealed(`I1.${payload}`), true);
        for (const blob of [
            '',
            payload,
            `I1.${payload.slice(1)}`,
            `I2.${payload}`,
            `I1.${payload}=`,
            `I1.1.${payload}`,
            `S1.1.${payload}`,
            `I1.${payload}\n`
        ]) {
            assert.equal(isItemSealed(blob), false, JSON.stringify(blob));
        }
    });
});
