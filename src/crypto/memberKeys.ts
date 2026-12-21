import { concat, fromBase64Url, toBase64Url, utf8, type Bytes } from './bytes';
import { identityKeyFromBase64Url } from './identity';
import {
    AES_KEY_BYTES,
    assertLength,
    CryptoFailure,
    GCM_IV_BYTES,
    GCM_TAG_BYTES,
    X25519_BYTES,
    type AesKey,
    type CryptoProvider,
    type X25519KeyPair
} from './provider';

/**
 * The key of one feature in a shared workspace, handed from member to member
 * so that the server stores only what it cannot open.
 *
 * The key is random, one per workspace, feature and generation (`kid`). Each
 * member who may open the feature holds a copy sealed for its identity
 * (`identity.ts`):
 *
 *     M1.<ephemeral public key | nonce | sealed key | tag>
 *
 * The seal is authenticated. Its key comes from two exchanges with the
 * recipient's public key: one with a key drawn for this seal, one with the
 * sender's identity. A copy that opens was sealed by whoever holds the private
 * half of the sender key it was opened with: the server holds none, and cannot
 * seal a key of its choosing in a member's name.
 *
 * What the seal does not settle is whose that sender key is: the server hands
 * the public keys out, and only fingerprints compared outside DevEye tell a
 * substituted one.
 */
const SEALED = 'M1';
const SEALED_BYTES = X25519_BYTES + GCM_IV_BYTES + AES_KEY_BYTES + GCM_TAG_BYTES;
const LABEL = 'deveye/member-key/v1';
const FEATURE = /^[a-z][a-zA-Z0-9-]*$/;
const MAX_ID = 0xffff_ffff;

/** Where a feature key lives. A copy moved to another slot does not open. */
export interface MemberKeySlot {
    workspaceId: number;
    feature: string;
    /** The key's generation, unique within the workspace: what its cells carry. */
    kid: number;
}

/** The caller, with its identity open. Whoever opened the pair wipes its private key. */
export interface MemberSelf extends X25519KeyPair {
    userId: number;
}

/** A member a copy is sealed for, as the server names it: its public key in base64url. */
export interface MemberRecipient {
    userId: number;
    publicKey: string;
}

/** A copy as the server keeps it for its holder, with the public key of whoever sealed it. */
export interface MemberKeyCopy {
    kid: number;
    sealed: string;
    senderKey: string;
}

/** A copy sealed for one member: what the server stores under that member's name. */
export interface SealedMemberKey {
    userId: number;
    sealed: string;
}

function assertId(value: number, what: string): void {
    if (!Number.isInteger(value) || value < 1 || value > MAX_ID) {
        throw new CryptoFailure('malformed', `${what} is an integer from 1 to ${MAX_ID}`);
    }
}

/** What a copy is authenticated with: its slot, and the member it is for. */
function contextOf(slot: MemberKeySlot, recipientId: number): Bytes {
    assertId(slot.workspaceId, 'A workspace id');
    assertId(slot.kid, 'A key id');
    assertId(recipientId, 'A user id');
    if (!FEATURE.test(slot.feature)) {
        throw new CryptoFailure('malformed', `Not a feature id: ${slot.feature}`);
    }
    return utf8(`${LABEL}\n${slot.workspaceId}\n${slot.feature}\n${slot.kid}\n${recipientId}`);
}

/** The key of one seal, from both exchanges and the three public keys they ran between. */
async function sealingKey(
    provider: CryptoProvider,
    exchanged: { ephemeral: Bytes; identity: Bytes },
    keys: { ephemeral: Bytes; sender: Bytes; recipient: Bytes },
    context: Bytes
): Promise<AesKey> {
    const ikm = concat(exchanged.ephemeral, exchanged.identity);
    try {
        return await provider.hkdfAesKey(
            ikm,
            utf8(LABEL),
            concat(keys.ephemeral, keys.sender, keys.recipient, context)
        );
    } finally {
        ikm.fill(0);
        exchanged.ephemeral.fill(0);
        exchanged.identity.fill(0);
    }
}

/**
 * Seals the 32 bytes of a feature key for one member. `sender` is the caller's
 * own identity; the copy opens only with the recipient's private key, the
 * sender's public key and the same slot.
 */
export async function sealMemberKey(
    provider: CryptoProvider,
    slot: MemberKeySlot,
    sender: X25519KeyPair,
    recipient: { userId: number; publicKey: Bytes },
    raw: Bytes
): Promise<string> {
    assertLength(raw, AES_KEY_BYTES, 'A feature key');
    assertLength(recipient.publicKey, X25519_BYTES, 'An identity public key');
    const context = contextOf(slot, recipient.userId);
    const ephemeral = await provider.x25519KeyPair();
    try {
        const key = await sealingKey(
            provider,
            {
                ephemeral: await provider.x25519Shared(ephemeral.privateKey, recipient.publicKey),
                identity: await provider.x25519Shared(sender.privateKey, recipient.publicKey)
            },
            {
                ephemeral: ephemeral.publicKey,
                sender: sender.publicKey,
                recipient: recipient.publicKey
            },
            context
        );
        const iv = provider.randomBytes(GCM_IV_BYTES);
        const body = await provider.aesGcmEncrypt(key, iv, raw, context);
        return `${SEALED}.${toBase64Url(concat(ephemeral.publicKey, iv, body))}`;
    } finally {
        ephemeral.privateKey.fill(0);
    }
}

/** The key that opens a copy, and what is left of the blob once its ephemeral key is read. */
async function opening(
    provider: CryptoProvider,
    slot: MemberKeySlot,
    recipient: MemberSelf,
    senderKey: Bytes,
    blob: string
): Promise<{ key: AesKey; iv: Bytes; body: Bytes; context: Bytes }> {
    const parts = blob.split('.');
    const raw = parts.length === 2 && parts[0] === SEALED ? fromBase64Url(parts[1]) : null;
    if (!raw || raw.length !== SEALED_BYTES) {
        throw new CryptoFailure('malformed', 'Not a sealed member key');
    }
    assertLength(senderKey, X25519_BYTES, 'An identity public key');
    const context = contextOf(slot, recipient.userId);
    const ephemeral = raw.slice(0, X25519_BYTES);
    const key = await sealingKey(
        provider,
        {
            ephemeral: await provider.x25519Shared(recipient.privateKey, ephemeral),
            identity: await provider.x25519Shared(recipient.privateKey, senderKey)
        },
        { ephemeral, sender: senderKey, recipient: recipient.publicKey },
        context
    );
    return {
        key,
        iv: raw.slice(X25519_BYTES, X25519_BYTES + GCM_IV_BYTES),
        body: raw.slice(X25519_BYTES + GCM_IV_BYTES),
        context
    };
}

/**
 * Opens a copy into a key ready to use: under WebCrypto its bytes never reach
 * a script. Throws {@link CryptoFailure}: `malformed` for what is not a copy,
 * `tampered` when the slot, the recipient, the sender key or the bytes are not
 * those it was sealed with.
 */
export async function openMemberKey(
    provider: CryptoProvider,
    slot: MemberKeySlot,
    recipient: MemberSelf,
    senderKey: Bytes,
    blob: string
): Promise<AesKey> {
    const { key, iv, body, context } = await opening(provider, slot, recipient, senderKey, blob);
    return provider.aesGcmUnwrapKey(key, iv, body, context);
}

/**
 * The bytes of a copy, for the one case where the key must leave its seal:
 * sealing it for another member. The caller wipes them.
 */
export async function openMemberKeyBytes(
    provider: CryptoProvider,
    slot: MemberKeySlot,
    recipient: MemberSelf,
    senderKey: Bytes,
    blob: string
): Promise<Bytes> {
    const { key, iv, body, context } = await opening(provider, slot, recipient, senderKey, blob);
    const raw = await provider.aesGcmDecrypt(key, iv, body, context);
    assertLength(raw, AES_KEY_BYTES, 'A feature key');
    return raw;
}

/** A copy for each recipient whose public key is one. The others are left out: they keep waiting. */
async function sealForAll(
    provider: CryptoProvider,
    slot: MemberKeySlot,
    self: MemberSelf,
    recipients: readonly MemberRecipient[],
    raw: Bytes
): Promise<SealedMemberKey[]> {
    const copies: SealedMemberKey[] = [];
    for (const recipient of recipients) {
        const publicKey = identityKeyFromBase64Url(recipient.publicKey);
        if (!publicKey) continue;
        copies.push({
            userId: recipient.userId,
            sealed: await sealMemberKey(
                provider,
                slot,
                self,
                { userId: recipient.userId, publicKey },
                raw
            )
        });
    }
    return copies;
}

/**
 * Draws the key of a feature and seals it for the caller, who hands it on from
 * there ({@link shareMemberKey}). The key comes back ready to use; its bytes
 * are wiped before this returns.
 */
export async function newMemberKey(
    provider: CryptoProvider,
    slot: MemberKeySlot,
    self: MemberSelf
): Promise<{ key: AesKey; sealed: string }> {
    const raw = provider.randomBytes(AES_KEY_BYTES);
    try {
        const sealed = await sealMemberKey(provider, slot, self, self, raw);
        return { key: await provider.importAesKey(raw), sealed };
    } finally {
        raw.fill(0);
    }
}

/**
 * Draws the next generation of a feature key, once a member who held the
 * current one may no longer open the feature, and seals it for the caller and
 * for each recipient: the members who may still open it. Nothing of the
 * previous key goes into the new one. The caller's own copy comes first; a
 * recipient whose public key is not one is left out, and waits.
 */
export async function renewMemberKey(
    provider: CryptoProvider,
    slot: MemberKeySlot,
    self: MemberSelf,
    recipients: readonly MemberRecipient[]
): Promise<SealedMemberKey[]> {
    const raw = provider.randomBytes(AES_KEY_BYTES);
    try {
        const others = recipients.filter((recipient) => recipient.userId !== self.userId);
        return [
            { userId: self.userId, sealed: await sealMemberKey(provider, slot, self, self, raw) },
            ...(await sealForAll(provider, slot, self, others, raw))
        ];
    } finally {
        raw.fill(0);
    }
}

/**
 * Seals for each recipient the key the caller holds a copy of. The key passes
 * through this function's memory, and nowhere else.
 */
export async function shareMemberKey(
    provider: CryptoProvider,
    slot: MemberKeySlot,
    self: MemberSelf,
    copy: Pick<MemberKeyCopy, 'sealed' | 'senderKey'>,
    recipients: readonly MemberRecipient[]
): Promise<SealedMemberKey[]> {
    const senderKey = identityKeyFromBase64Url(copy.senderKey);
    if (!senderKey) throw new CryptoFailure('malformed', 'Not an identity public key');
    const raw = await openMemberKeyBytes(provider, slot, self, senderKey, copy.sealed);
    try {
        return await sealForAll(provider, slot, self, recipients, raw);
    } finally {
        raw.fill(0);
    }
}

/**
 * The caller's copies of the keys of one feature, opened, by key id. A copy
 * that does not open is left out: check that the key you need is there.
 */
export async function openMemberKeys(
    provider: CryptoProvider,
    where: Pick<MemberKeySlot, 'workspaceId' | 'feature'>,
    self: MemberSelf,
    copies: readonly MemberKeyCopy[]
): Promise<Map<number, AesKey>> {
    const keys = new Map<number, AesKey>();
    for (const copy of copies) {
        const senderKey = identityKeyFromBase64Url(copy.senderKey);
        if (!senderKey) continue;
        try {
            keys.set(
                copy.kid,
                await openMemberKey(
                    provider,
                    { ...where, kid: copy.kid },
                    self,
                    senderKey,
                    copy.sealed
                )
            );
        } catch (e) {
            if (!(e instanceof CryptoFailure) || e.reason === 'unsupported') throw e;
        }
    }
    return keys;
}

/** A key the caller holds while members wait for it. */
export interface PendingMemberKey extends MemberKeySlot {
    copy: Pick<MemberKeyCopy, 'sealed' | 'senderKey'>;
    waiting: readonly MemberRecipient[];
}

/**
 * Hands the keys the caller holds to the members waiting for them: what a
 * device does as soon as its account is unlocked. `grant` stores the copies of
 * one key. A key whose own copy does not open is skipped. Returns how many
 * copies were handed over.
 */
export async function grantPendingKeys(
    provider: CryptoProvider,
    self: MemberSelf,
    pending: readonly PendingMemberKey[],
    grant: (slot: MemberKeySlot, copies: SealedMemberKey[]) => Promise<void>
): Promise<number> {
    let granted = 0;
    for (const entry of pending) {
        if (entry.waiting.length === 0) continue;
        const slot = { workspaceId: entry.workspaceId, feature: entry.feature, kid: entry.kid };
        let copies: SealedMemberKey[];
        try {
            copies = await shareMemberKey(provider, slot, self, entry.copy, entry.waiting);
        } catch (e) {
            if (!(e instanceof CryptoFailure) || e.reason === 'unsupported') throw e;
            continue;
        }
        if (copies.length === 0) continue;
        await grant(slot, copies);
        granted += copies.length;
    }
    return granted;
}
