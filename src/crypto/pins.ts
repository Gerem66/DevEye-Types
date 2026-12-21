import { concat, fromBase64Url, fromUtf8, toBase64Url, utf8, type Bytes } from './bytes';
import { identityKeyFromBase64Url } from './identity';
import {
    assertLength,
    CryptoFailure,
    GCM_IV_BYTES,
    GCM_TAG_BYTES,
    X25519_BYTES,
    type AesKey,
    type CryptoProvider
} from './provider';

/**
 * What an account remembers of the identity keys of the accounts it shares
 * workspaces with (`identity.ts`): the key it saw for each, and whether its
 * owner compared the fingerprint outside DevEye.
 *
 * An account's device seals feature keys for other members without asking
 * (`memberKeys.ts`). A member whose key is no longer the remembered one gets
 * nothing that way: its key changed because it lost its password, or because
 * someone took the account over, and only its owner can tell which.
 *
 * The list is kept by the server, sealed under a key drawn from the account's
 * own identity, so every device of the account reads the same one:
 *
 *     P1.<nonce | sealed JSON | tag>
 *
 * A key seen for the first time is trusted: the server hands the public keys
 * out, and could show an account nobody saw yet. Comparing fingerprints is
 * what settles it.
 */
const SEALED = 'P1';
const LABEL = 'deveye/identity-pins/v1';
const MAX_ID = 0xffff_ffff;

/** The key an account remembers for another one. */
export interface KeyPin {
    /** The identity public key, base64url. */
    publicKey: string;
    /** The account's owner compared its fingerprint with the other's, outside DevEye. */
    verified: boolean;
}

/** The remembered keys, by account. */
export type KeyPins = ReadonlyMap<number, KeyPin>;

/**
 * Where a key an account is shown stands against what it remembers.
 * `unknown`: no key was remembered for that account. `known`: the remembered
 * one. `verified`: the remembered one, and its fingerprint was compared.
 * `changed`: not the remembered one.
 */
export type KeyStanding = 'unknown' | 'known' | 'verified' | 'changed';

export function keyStanding(pins: KeyPins, userId: number, publicKey: string): KeyStanding {
    const pin = pins.get(userId);
    if (!pin) return 'unknown';
    if (pin.publicKey !== publicKey) return 'changed';
    return pin.verified ? 'verified' : 'known';
}

/** A member as the server names it: its public key in base64url. */
interface NamedKey {
    userId: number;
    publicKey: string;
}

/**
 * Sorts the members a device is about to seal for. `admitted`: their key is
 * the remembered one, or the first seen for them, which `pins` now holds.
 * `held`: their key changed, and nothing is sealed for them until the account's
 * owner says so ({@link pinKey}). `added` counts the keys remembered here: the
 * list is worth storing when it is not zero.
 */
export function admitKeys<T extends NamedKey>(
    pins: KeyPins,
    members: readonly T[]
): { pins: KeyPins; admitted: T[]; held: T[]; added: number } {
    const next = new Map(pins);
    const admitted: T[] = [];
    const held: T[] = [];
    let added = 0;
    for (const member of members) {
        const standing = keyStanding(next, member.userId, member.publicKey);
        if (standing === 'changed') {
            held.push(member);
            continue;
        }
        if (standing === 'unknown') {
            if (!identityKeyFromBase64Url(member.publicKey)) continue;
            next.set(member.userId, { publicKey: member.publicKey, verified: false });
            added += 1;
        }
        admitted.push(member);
    }
    return { pins: next, admitted, held, added };
}

/** The list with this key remembered for that account, in place of any other. */
export function pinKey(
    pins: KeyPins,
    userId: number,
    publicKey: string,
    verified: boolean
): KeyPins {
    const next = new Map(pins);
    next.set(userId, { publicKey, verified });
    return next;
}

/**
 * The key an account's list is sealed under, drawn from the private half of
 * its identity: the list lives and dies with that identity. The caller wipes
 * the private key.
 */
export async function pinsKey(provider: CryptoProvider, privateKey: Bytes): Promise<AesKey> {
    assertLength(privateKey, X25519_BYTES, 'An identity private key');
    return provider.hkdfAesKey(privateKey, utf8(LABEL), utf8('key'));
}

const aad = (userId: number): Bytes => utf8(`${LABEL}\n${userId}`);

/** Seals the list for the account `userId`. Sealed for one account, it does not open as another's. */
export async function sealPins(
    provider: CryptoProvider,
    userId: number,
    key: AesKey,
    pins: KeyPins
): Promise<string> {
    const rows = [...pins]
        .sort(([a], [b]) => a - b)
        .map(([id, pin]) => [id, pin.publicKey, pin.verified ? 1 : 0]);
    const iv = provider.randomBytes(GCM_IV_BYTES);
    const body = await provider.aesGcmEncrypt(
        key,
        iv,
        utf8(JSON.stringify({ v: 1, pins: rows })),
        aad(userId)
    );
    return `${SEALED}.${toBase64Url(concat(iv, body))}`;
}

function readPins(plain: string): Map<number, KeyPin> {
    let parsed: unknown;
    try {
        parsed = JSON.parse(plain);
    } catch {
        parsed = null;
    }
    const rows = (parsed as { v?: unknown; pins?: unknown } | null)?.pins;
    if ((parsed as { v?: unknown } | null)?.v !== 1 || !Array.isArray(rows)) {
        throw new CryptoFailure('malformed', 'Not a list of remembered keys');
    }
    const pins = new Map<number, KeyPin>();
    for (const row of rows as unknown[]) {
        if (!Array.isArray(row) || row.length !== 3) {
            throw new CryptoFailure('malformed', 'Not a remembered key');
        }
        const [userId, publicKey, verified] = row as unknown[];
        if (
            typeof userId !== 'number' ||
            !Number.isInteger(userId) ||
            userId < 1 ||
            userId > MAX_ID ||
            typeof publicKey !== 'string' ||
            !identityKeyFromBase64Url(publicKey) ||
            (verified !== 0 && verified !== 1)
        ) {
            throw new CryptoFailure('malformed', 'Not a remembered key');
        }
        pins.set(userId, { publicKey, verified: verified === 1 });
    }
    return pins;
}

/**
 * Opens an account's list. Throws {@link CryptoFailure}: `malformed` for what
 * is not one, `tampered` when the key, the account or the bytes are not those
 * it was sealed with.
 */
export async function openPins(
    provider: CryptoProvider,
    userId: number,
    key: AesKey,
    blob: string
): Promise<Map<number, KeyPin>> {
    const parts = blob.split('.');
    const raw = parts.length === 2 && parts[0] === SEALED ? fromBase64Url(parts[1]) : null;
    if (!raw || raw.length < GCM_IV_BYTES + GCM_TAG_BYTES) {
        throw new CryptoFailure('malformed', 'Not a sealed list of remembered keys');
    }
    const plain = await provider.aesGcmDecrypt(
        key,
        raw.slice(0, GCM_IV_BYTES),
        raw.slice(GCM_IV_BYTES),
        aad(userId)
    );
    return readPins(fromUtf8(plain));
}
