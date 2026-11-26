import { z } from 'zod';

/**
 * Password-based encryption ("chiffrement par mot de passe").
 *
 * Uses envelope encryption: every user owns a random per-user Data Encryption
 * Key (DEK) that encrypts all their feature data. The DEK is stored *wrapped*:
 *  - mode `server`   → wrapped by the server key (feature disabled).
 *  - mode `password` → wrapped by the session key, which the user's device
 *    derives from the password (Argon2id, then HKDF): the server cannot read
 *    the data until a device hands that key over for the session.
 *
 * Toggling the feature or changing the password only re-wraps the DEK; the
 * encrypted content is never rewritten.
 */

/**
 * How an account's session key is derived, as its own device needs to know it.
 * `session`: the device runs Argon2id over the password with this salt and
 * these costs, then HKDF, and unlocks with the result; the password stays on
 * the device. `legacy`: the wrap dates from before that, and only the server
 * can derive its key: the unlock sends the password once more, and the server
 * re-wraps under the session scheme while it holds it.
 */
export const secrecyKdfSchema = z.discriminatedUnion('scheme', [
    z.object({ scheme: z.literal('legacy') }),
    z.object({
        scheme: z.literal('session'),
        /** The Argon2id salt, base64url. Not a secret. */
        salt: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
        memoryKiB: z.number().int().positive(),
        iterations: z.number().int().positive(),
        parallelism: z.number().int().positive()
    })
]);
export type SecrecyKdf = z.infer<typeof secrecyKdfSchema>;

/** A session key: 32 bytes, base64url. What a device derives from a secret and hands the server. */
export const sessionKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** A salt a device drew for a secret about to be set: 16 bytes, base64url. */
export const kdfSaltSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);

/**
 * A recovery code as the server needs it: the salt the device stretched it
 * with, and the session key that came out. The code itself stays on the device.
 */
export const recoveryMaterialSchema = z.object({
    salt: kdfSaltSchema,
    sessionKey: sessionKeySchema
});
export type RecoveryMaterial = z.infer<typeof recoveryMaterialSchema>;

export const secrecyStatusSchema = z.object({
    /** True when the DEK is wrapped by the user's password (feature ON). */
    enabled: z.boolean(),
    /** True when the current session has unlocked the DEK in memory. */
    unlocked: z.boolean(),
    /** True when a recovery code can also unwrap the DEK (safety net). */
    recoveryEnabled: z.boolean(),
    /** What a device needs to derive the key that unlocks. `null` while the feature is off. */
    kdf: secrecyKdfSchema.nullable(),
    /**
     * The same for the recovery code, `null` without one. `legacy`: the code
     * was drawn by the server, before devices drew their own: only the server
     * can stretch it, and no client key has a copy under it.
     */
    recovery: secrecyKdfSchema.nullable(),
    /**
     * How long (in seconds) the password stays validated after being entered:
     * within this sliding window encrypted actions don't re-prompt. `0` means the
     * password is required for every action. `null` means the server default.
     */
    reAuthInterval: z.number().int().min(0).nullable(),
    /**
     * Epoch ms at which the grace window expires (cached DEK flushed unless
     * activity slides it forward). `null` when there is no countdown: session
     * locked, feature off, or "validate on every action" mode.
     */
    unlockedUntil: z.number().int().nullable()
});

export type SecrecyStatus = z.infer<typeof secrecyStatusSchema>;

/**
 * Pushed to every open socket of a session whenever the server caches or wipes
 * its unlocked DEK (unlock, lock, grace expiry, disconnect of a sibling tab), so
 * the client never shows a vault the server already forgot. Sliding the grace
 * window is not pushed.
 */
export const SECRECY_STATE_EVENT = 'secrecy.state' as const;
export const secrecyStatePushSchema = secrecyStatusSchema.pick({
    unlocked: true,
    unlockedUntil: true
});
export type SecrecyStatePush = z.infer<typeof secrecyStatePushSchema>;

/** How the DEK is wrapped at rest. Mirrors the `wrap_mode` SQL column. */
export const secrecyWrapModeSchema = z.enum(['server', 'password']);
export type SecrecyWrapMode = z.infer<typeof secrecyWrapModeSchema>;

/**
 * Server-only row of `user_secret_keys`. Holds the wrapped DEK and the KDF
 * material; never leaves the server. Salts are stored as raw bytes
 * (`VARBINARY`); the MySQL driver surfaces them as `Buffer`, kept loose here so
 * this shared package stays free of Node typings.
 */
export interface UserSecretKeyRow {
    user_id: number;
    dek_wrapped: string;
    /**
     * Second, distinct DEK, always wrapped by the server key — the "open" tier
     * for data that must stay readable without the password. Created lazily on
     * the first open write, so `null` until then. Unaffected by `wrap_mode`.
     */
    open_dek_wrapped: string | null;
    wrap_mode: SecrecyWrapMode;
    kdf_salt: Uint8Array | null;
    recovery_wrapped: string | null;
    recovery_salt: Uint8Array | null;
    /** Argon2id profile the password wrap was derived under; rows re-wrap to the current one on unlock. */
    version: number;
    /** Argon2id profile of the recovery wrap; upgraded when the code is next used or renewed. */
    recovery_version: number;
    created: number;
    updated: number;
}
