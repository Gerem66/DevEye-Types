import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    cellCipher,
    CryptoFailure,
    grantPendingKeys,
    newMemberKey,
    openMemberKey,
    openMemberKeyBytes,
    openMemberKeys,
    renewMemberKey,
    resealStaleCells,
    sealMemberKey,
    shareMemberKey,
    toBase64Url,
    webCryptoProvider,
    type AesKey,
    type CryptoProvider,
    type MemberKeySlot,
    type MemberSelf,
    type StaleCellPage
} from './index';
import { pureProvider } from './pure';

const PROVIDERS: readonly CryptoProvider[] = [webCryptoProvider(), pureProvider()];
const SLOT: MemberKeySlot = { workspaceId: 7, feature: 'password', kid: 2 };

const failure = (reason: CryptoFailure['reason']) => (error: unknown) =>
    error instanceof CryptoFailure && error.reason === reason;

async function member(provider: CryptoProvider, userId: number): Promise<MemberSelf> {
    return { userId, ...(await provider.x25519KeyPair()) };
}

const named = (who: MemberSelf) => ({ userId: who.userId, publicKey: toBase64Url(who.publicKey) });

/** Two keys are the same when one opens what the other sealed. */
async function sameKey(provider: CryptoProvider, a: AesKey, b: AesKey): Promise<boolean> {
    const sealed = await cellCipher(provider, 'password', {
        current: 2,
        keys: new Map([[2, a]])
    }).seal('an entry', 'entry');
    const opened = await cellCipher(provider, 'password', {
        current: 2,
        keys: new Map([[2, b]])
    }).tryOpen(sealed, 'entry');
    return opened === 'an entry';
}

for (const provider of PROVIDERS) {
    describe(`a member key, with the ${provider.kind} provider`, () => {
        it('opens for its recipient to the bytes that were sealed', async () => {
            const [owner, guest] = [await member(provider, 1), await member(provider, 2)];
            const raw = provider.randomBytes(32);
            const sealed = await sealMemberKey(provider, SLOT, owner, guest, raw);
            assert.match(sealed, /^M1\.[A-Za-z0-9_-]{123}$/);
            assert.deepEqual(
                await openMemberKeyBytes(provider, SLOT, guest, owner.publicKey, sealed),
                raw
            );
            assert.notEqual(await sealMemberKey(provider, SLOT, owner, guest, raw), sealed);
        });

        it('opens for nobody else', async () => {
            const [owner, guest, other] = [
                await member(provider, 1),
                await member(provider, 2),
                await member(provider, 3)
            ];
            const sealed = await sealMemberKey(
                provider,
                SLOT,
                owner,
                guest,
                provider.randomBytes(32)
            );
            await assert.rejects(
                openMemberKey(provider, SLOT, other, owner.publicKey, sealed),
                failure('tampered')
            );
            // The sender does not open its own seal either: only the recipient's private key does.
            await assert.rejects(
                openMemberKey(provider, SLOT, owner, owner.publicKey, sealed),
                failure('tampered')
            );
            // Another account's id over the recipient's own pair.
            await assert.rejects(
                openMemberKey(provider, SLOT, { ...guest, userId: 3 }, owner.publicKey, sealed),
                failure('tampered')
            );
        });

        it('is bound to its workspace, its feature and its generation', async () => {
            const [owner, guest] = [await member(provider, 1), await member(provider, 2)];
            const sealed = await sealMemberKey(
                provider,
                SLOT,
                owner,
                guest,
                provider.randomBytes(32)
            );
            for (const moved of [
                { ...SLOT, workspaceId: 8 },
                { ...SLOT, feature: 'notes' },
                { ...SLOT, kid: 3 }
            ]) {
                await assert.rejects(
                    openMemberKey(provider, moved, guest, owner.publicKey, sealed),
                    failure('tampered')
                );
            }
        });

        it('does not open as sealed by another sender', async () => {
            const [owner, guest, other] = [
                await member(provider, 1),
                await member(provider, 2),
                await member(provider, 3)
            ];
            const sealed = await sealMemberKey(
                provider,
                SLOT,
                owner,
                guest,
                provider.randomBytes(32)
            );
            await assert.rejects(
                openMemberKey(provider, SLOT, guest, other.publicKey, sealed),
                failure('tampered')
            );
            // Whoever holds no member's private key seals nothing in a member's name:
            // a seal made with a pair of its own opens only as coming from that pair.
            const forged = await sealMemberKey(
                provider,
                SLOT,
                other,
                guest,
                provider.randomBytes(32)
            );
            await assert.rejects(
                openMemberKey(provider, SLOT, guest, owner.publicKey, forged),
                failure('tampered')
            );
        });

        it('refuses what is not a copy, or has been altered', async () => {
            const [owner, guest] = [await member(provider, 1), await member(provider, 2)];
            const sealed = await sealMemberKey(
                provider,
                SLOT,
                owner,
                guest,
                provider.randomBytes(32)
            );
            for (const blob of ['', 'M1.', 'K1.abc', sealed.slice(0, -4), `${sealed}AAAA`]) {
                await assert.rejects(
                    openMemberKey(provider, SLOT, guest, owner.publicKey, blob),
                    failure('malformed')
                );
            }
            // Not the last character: its low bits are padding, and a blob that sets them is not base64url at all.
            const at = sealed.length - 6;
            const flipped =
                sealed.slice(0, at) + (sealed[at] === 'A' ? 'B' : 'A') + sealed.slice(at + 1);
            await assert.rejects(
                openMemberKey(provider, SLOT, guest, owner.publicKey, flipped),
                failure('tampered')
            );
            await assert.rejects(
                sealMemberKey(provider, SLOT, owner, guest, provider.randomBytes(16)),
                failure('malformed')
            );
            await assert.rejects(
                sealMemberKey(
                    provider,
                    { ...SLOT, feature: 'Not a feature' },
                    owner,
                    guest,
                    provider.randomBytes(32)
                ),
                failure('malformed')
            );
        });

        it('is drawn with a copy for the caller alone', async () => {
            const owner = await member(provider, 1);
            const made = await newMemberKey(provider, SLOT, owner);
            const keys = await openMemberKeys(provider, SLOT, owner, [
                { kid: SLOT.kid, sealed: made.sealed, senderKey: toBase64Url(owner.publicKey) }
            ]);
            const key = keys.get(SLOT.kid);
            assert.ok(key);
            assert.equal(await sameKey(provider, made.key, key), true);
        });

        it('passes from a holder to a member who waits, and on from there', async () => {
            const [owner, guest, late] = [
                await member(provider, 1),
                await member(provider, 2),
                await member(provider, 3)
            ];
            const made = await newMemberKey(provider, SLOT, owner);
            const own = { sealed: made.sealed, senderKey: toBase64Url(owner.publicKey) };
            const toGuest = await shareMemberKey(provider, SLOT, owner, own, [
                named(guest),
                { userId: 9, publicKey: 'not a key' }
            ]);
            assert.deepEqual(
                toGuest.map((c) => c.userId),
                [2]
            );
            const guestCopy = { sealed: toGuest[0].sealed, senderKey: own.senderKey };
            const [handed] = await shareMemberKey(provider, SLOT, guest, guestCopy, [named(late)]);
            assert.equal(handed.userId, 3);
            const key = await openMemberKey(provider, SLOT, late, guest.publicKey, handed.sealed);
            assert.equal(await sameKey(provider, made.key, key), true);
            // Not the owner's seal: the copy names the member who handed it over.
            await assert.rejects(
                openMemberKey(provider, SLOT, late, owner.publicKey, handed.sealed),
                failure('tampered')
            );
        });

        it('leaves out a copy that does not open instead of failing the others', async () => {
            const owner = await member(provider, 1);
            const senderKey = toBase64Url(owner.publicKey);
            const made = await newMemberKey(provider, SLOT, owner);
            const older = await newMemberKey(provider, { ...SLOT, kid: 1 }, owner);
            const keys = await openMemberKeys(provider, SLOT, owner, [
                { kid: 1, sealed: older.sealed, senderKey },
                // Sealed for generation 2, filed under 3.
                { kid: 3, sealed: made.sealed, senderKey },
                { kid: 2, sealed: made.sealed, senderKey },
                { kid: 4, sealed: made.sealed, senderKey: 'not a key' }
            ]);
            assert.deepEqual([...keys.keys()].sort(), [1, 2]);
        });

        it('hands every pending key over, skipping one whose own copy does not open', async () => {
            const [owner, guest, late] = [
                await member(provider, 1),
                await member(provider, 2),
                await member(provider, 3)
            ];
            const senderKey = toBase64Url(owner.publicKey);
            const vault = await newMemberKey(provider, SLOT, owner);
            const notes = await newMemberKey(
                provider,
                { ...SLOT, feature: 'notes', kid: 3 },
                owner
            );
            const stored: { slot: MemberKeySlot; userIds: number[] }[] = [];
            const granted = await grantPendingKeys(
                provider,
                owner,
                [
                    {
                        ...SLOT,
                        copy: { sealed: vault.sealed, senderKey },
                        waiting: [named(guest), named(late)]
                    },
                    {
                        ...SLOT,
                        workspaceId: 8,
                        copy: { sealed: vault.sealed, senderKey },
                        waiting: [named(guest)]
                    },
                    {
                        ...SLOT,
                        feature: 'notes',
                        kid: 3,
                        copy: { sealed: notes.sealed, senderKey },
                        waiting: []
                    }
                ],
                (slot, copies) => {
                    stored.push({ slot, userIds: copies.map((c) => c.userId) });
                    return Promise.resolve();
                }
            );
            assert.equal(granted, 2);
            assert.deepEqual(stored, [{ slot: SLOT, userIds: [2, 3] }]);
        });

        it('is renewed as a key of its own, sealed for the caller and whoever may still open the feature', async () => {
            const [owner, guest, gone] = [
                await member(provider, 1),
                await member(provider, 2),
                await member(provider, 3)
            ];
            const senderKey = toBase64Url(owner.publicKey);
            const before = await newMemberKey(provider, SLOT, owner);
            const next = { ...SLOT, kid: 3 };
            const copies = await renewMemberKey(provider, next, owner, [
                named(guest),
                // The caller is sealed for once, even when the server lists it.
                named(owner),
                { userId: 9, publicKey: 'not a key' }
            ]);
            assert.deepEqual(
                copies.map((c) => c.userId),
                [1, 2]
            );
            const own = await openMemberKey(
                provider,
                next,
                owner,
                owner.publicKey,
                copies[0].sealed
            );
            const handed = await openMemberKey(
                provider,
                next,
                guest,
                owner.publicKey,
                copies[1].sealed
            );
            assert.equal(await sameKey(provider, own, handed), true);
            assert.equal(await sameKey(provider, own, before.key), false);
            // What the member who left still holds opens no copy of the new key.
            const kept = await openMemberKeys(provider, SLOT, gone, [
                { kid: 3, sealed: copies[1].sealed, senderKey }
            ]);
            assert.equal(kept.size, 0);
        });
    });
}

describe('re-sealing what the server lists as stale', () => {
    const provider = webCryptoProvider();

    it('seals each cell under the current key, page after page, and leaves what it cannot open', async () => {
        const [old, current, lost] = await Promise.all(
            [0, 1, 2].map(() => provider.importAesKey(provider.randomBytes(32)))
        );
        const before = cellCipher(provider, 'password', { current: 1, keys: new Map([[1, old]]) });
        const gone = cellCipher(provider, 'password', { current: 5, keys: new Map([[5, lost]]) });
        const now = cellCipher(provider, 'password', {
            current: 2,
            keys: new Map([
                [1, old],
                [2, current]
            ])
        });
        const cell = { feature: 'password', label: 'entry' };
        const pages: Record<string, StaleCellPage> = {
            first: {
                ticket: 't1',
                cells: [
                    { ...cell, ref: 'a', plain: null, sealed: await before.seal('one', 'entry') },
                    { ...cell, ref: 'b', plain: 'two', sealed: null },
                    { ...cell, ref: 'c', plain: null, sealed: await gone.seal('three', 'entry') }
                ],
                next: 'second'
            },
            second: {
                ticket: 't2',
                cells: [
                    { ...cell, ref: 'd', plain: null, sealed: await before.seal('four', 'entry') }
                ],
                next: null
            }
        };
        const written: { ticket: string; ref: string; plain: string }[] = [];
        const sent = await resealStaleCells(
            () => now,
            (after) => Promise.resolve(pages[after ?? 'first']),
            async (ticket, cells) => {
                for (const { ref, sealed } of cells) {
                    assert.match(sealed, /^S1\.2\./);
                    written.push({ ticket, ref, plain: await now.open(sealed, 'entry') });
                }
            }
        );
        assert.equal(sent, 3);
        assert.deepEqual(written, [
            { ticket: 't1', ref: 'a', plain: 'one' },
            { ticket: 't1', ref: 'b', plain: 'two' },
            { ticket: 't2', ref: 'd', plain: 'four' }
        ]);
    });
});
