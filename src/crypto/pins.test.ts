import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    admitKeys,
    CryptoFailure,
    fromBase64Url,
    keyStanding,
    openPins,
    pinKey,
    pinsKey,
    sealPins,
    toBase64Url,
    utf8,
    webCryptoProvider,
    type CryptoProvider,
    type KeyPins
} from './index';
import { pureProvider } from './pure';

const PROVIDERS: readonly CryptoProvider[] = [webCryptoProvider(), pureProvider()];
const USER = 12;

const failure = (reason: CryptoFailure['reason']) => (error: unknown) =>
    error instanceof CryptoFailure && error.reason === reason;

const publicKeyOf = async (provider: CryptoProvider): Promise<string> =>
    toBase64Url((await provider.x25519KeyPair()).publicKey);

for (const provider of PROVIDERS) {
    describe(`the keys an account remembers, with the ${provider.kind} provider`, () => {
        it('reads back what it sealed, under a key any device of the account draws again', async () => {
            const { privateKey } = await provider.x25519KeyPair();
            const pins: KeyPins = new Map([
                [40, { publicKey: await publicKeyOf(provider), verified: true }],
                [7, { publicKey: await publicKeyOf(provider), verified: false }]
            ]);
            const sealed = await sealPins(
                provider,
                USER,
                await pinsKey(provider, privateKey),
                pins
            );
            assert.match(sealed, /^P1\.[A-Za-z0-9_-]+$/);
            const read = await openPins(
                provider,
                USER,
                await pinsKey(provider, privateKey),
                sealed
            );
            assert.deepEqual([...read], [...pins].reverse());
        });

        it('does not open for another account, under another identity, or once altered', async () => {
            const { privateKey } = await provider.x25519KeyPair();
            const key = await pinsKey(provider, privateKey);
            const sealed = await sealPins(provider, USER, key, new Map());
            await assert.rejects(openPins(provider, USER + 1, key, sealed), failure('tampered'));
            const other = await pinsKey(provider, (await provider.x25519KeyPair()).privateKey);
            await assert.rejects(openPins(provider, USER, other, sealed), failure('tampered'));
            const bytes = fromBase64Url(sealed.slice(3));
            assert.ok(bytes);
            bytes[bytes.length - 1] ^= 1;
            await assert.rejects(
                openPins(provider, USER, key, `P1.${toBase64Url(bytes)}`),
                failure('tampered')
            );
            await assert.rejects(openPins(provider, USER, key, 'P1.AAAA'), failure('malformed'));
            await assert.rejects(
                openPins(provider, USER, key, sealed.replace('P1', 'P2')),
                failure('malformed')
            );
        });

        it('refuses a sealed list that does not hold remembered keys', async () => {
            const { privateKey } = await provider.x25519KeyPair();
            const key = await pinsKey(provider, privateKey);
            const forged = async (value: unknown): Promise<string> => {
                const iv = provider.randomBytes(12);
                const body = await provider.aesGcmEncrypt(
                    key,
                    iv,
                    utf8(JSON.stringify(value)),
                    utf8(`deveye/identity-pins/v1\n${USER}`)
                );
                const raw = new Uint8Array(iv.length + body.length);
                raw.set(iv);
                raw.set(body, iv.length);
                return `P1.${toBase64Url(raw)}`;
            };
            const good = await publicKeyOf(provider);
            for (const value of [
                { v: 2, pins: [] },
                { v: 1, pins: [[0, good, 1]] },
                { v: 1, pins: [[3, 'short', 0]] },
                { v: 1, pins: [[3, good, 2]] },
                { v: 1, pins: [[3, good]] },
                'pins'
            ]) {
                await assert.rejects(
                    openPins(provider, USER, key, await forged(value)),
                    failure('malformed')
                );
            }
        });
    });
}

describe('what a device does with the keys it is shown', () => {
    const KEY_A = toBase64Url(new Uint8Array(32).fill(1));
    const KEY_B = toBase64Url(new Uint8Array(32).fill(2));

    it('tells a remembered key from a new one and from a changed one', () => {
        const pins = pinKey(pinKey(new Map(), 3, KEY_A, false), 4, KEY_B, true);
        assert.equal(keyStanding(pins, 3, KEY_A), 'known');
        assert.equal(keyStanding(pins, 4, KEY_B), 'verified');
        assert.equal(keyStanding(pins, 3, KEY_B), 'changed');
        assert.equal(keyStanding(pins, 5, KEY_A), 'unknown');
    });

    it('remembers a key seen for the first time, and holds back a member whose key changed', () => {
        const before = pinKey(new Map(), 3, KEY_A, true);
        const members = [
            { userId: 3, publicKey: KEY_B },
            { userId: 4, publicKey: KEY_B },
            { userId: 5, publicKey: 'not a key' }
        ];
        const { pins, admitted, held, added } = admitKeys(before, members);
        assert.deepEqual(admitted, [members[1]]);
        assert.deepEqual(held, [members[0]]);
        assert.equal(added, 1);
        assert.deepEqual(pins.get(3), { publicKey: KEY_A, verified: true });
        assert.deepEqual(pins.get(4), { publicKey: KEY_B, verified: false });
        assert.equal(pins.has(5), false);
        assert.equal(before.has(4), false);

        const again = admitKeys(pins, members);
        assert.equal(again.added, 0);
        assert.deepEqual(again.admitted, [members[1]]);
    });

    it('admits a changed key once its owner was checked with', () => {
        const pins = pinKey(pinKey(new Map(), 3, KEY_A, true), 3, KEY_B, true);
        const member = { userId: 3, publicKey: KEY_B };
        assert.deepEqual(admitKeys(pins, [member]).admitted, [member]);
        assert.equal(keyStanding(pins, 3, KEY_B), 'verified');
    });
});
