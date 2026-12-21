import { z } from 'zod';

/**
 * An account's identity: an X25519 pair its own device draws, for other
 * accounts to seal things for it (`@deveye/types/crypto`, `identity.ts`). Only
 * an account with password encryption on has one: the private key is wrapped
 * under a key the device derives from the password, and the server, which
 * stores the wrap, cannot open it.
 */

/** An identity public key: 32 bytes, base64url. */
export const identityPublicKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** An identity private key wrapped by a device: `I1.` and 60 bytes (nonce, 32 key bytes, tag), base64url. */
export const wrappedIdentitySchema = z.string().regex(/^I1\.[A-Za-z0-9_-]{80}$/);

/** The caller's own identity, as its device receives it. */
export const accountIdentitySchema = z.object({
    publicKey: identityPublicKeySchema,
    wrapped: wrappedIdentitySchema,
    /** A second wrap exists under the recovery code: this identity survives a forgotten password. */
    recoveryCopy: z.boolean()
});
export type AccountIdentity = z.infer<typeof accountIdentitySchema>;

/** An identity a device just drew: what activating password encryption, or `identity.create`, sends. */
export const newIdentitySchema = z.object({
    publicKey: identityPublicKeySchema,
    wrapped: wrappedIdentitySchema,
    recoveryWrapped: wrappedIdentitySchema.optional()
});

/** The identity under a new password's wrapping key: what a password change sends. */
export const rewrappedIdentitySchema = z.object({ wrapped: wrappedIdentitySchema });

/** The identity's copy under a recovery code: what a new code sends. */
export const identityRecoveryCopySchema = z.object({ recoveryWrapped: wrappedIdentitySchema });

/** Both wraps: what a reset by recovery code sends for an identity that had a copy. */
export const restoredIdentitySchema = z.object({
    wrapped: wrappedIdentitySchema,
    recoveryWrapped: wrappedIdentitySchema
});

/**
 * The identity keys an account remembers for the accounts it shares workspaces
 * with, sealed by its device: `P1.` and nonce, sealed JSON, tag, base64url
 * (`@deveye/types/crypto`, `pins.ts`). The server stores it and cannot open it.
 */
export const sealedKeyPinsSchema = z
    .string()
    .max(400_000)
    .regex(/^P1\.[A-Za-z0-9_-]{38,}$/);

/** The caller's list of remembered keys, and the revision a device names to replace it. */
export const accountKeyPinsSchema = z.object({
    /** `null` until a device stored one. */
    sealed: sealedKeyPinsSchema.nullable(),
    revision: z.number().int().nonnegative()
});
export type AccountKeyPins = z.infer<typeof accountKeyPinsSchema>;

/** The public key of a member of a workspace. */
export const memberIdentitySchema = z.object({
    userId: z.number().int().positive(),
    publicKey: identityPublicKeySchema
});
export type MemberIdentity = z.infer<typeof memberIdentitySchema>;
