import { z } from 'zod';
import {
    accountIdentitySchema,
    accountKeyPinsSchema,
    memberIdentitySchema,
    newIdentitySchema,
    sealedKeyPinsSchema
} from '../domain/identity';

/**
 * The caller's own identity, `null` when the account has none, and the list of
 * keys it remembers for other accounts.
 */
export const identityMine = {
    command: 'identity.mine' as const,
    input: z.object({}),
    output: z.object({
        /** The owner the wraps are bound to. */
        userId: z.number().int().positive(),
        identity: accountIdentitySchema.nullable(),
        pins: accountKeyPinsSchema
    })
};

/**
 * Store the identity a device just drew, for an account with password
 * encryption on that has none: one activated before identities existed, or
 * whose identity was lost with a forgotten password. Takes an unlocked
 * session. `conflict` when the account already has one (another tab drew it:
 * re-read), or has no password encryption.
 */
export const identityCreate = {
    command: 'identity.create' as const,
    input: newIdentitySchema,
    output: z.object({ identity: accountIdentitySchema })
};

/**
 * The public keys of the members of the active workspace who have an
 * identity. The device computes each fingerprint itself, on these bytes.
 */
export const identityMembers = {
    command: 'identity.members' as const,
    input: z.object({}),
    output: z.object({ members: z.array(memberIdentitySchema) })
};

/**
 * Replace the caller's identity by one its device just drew, when the stored
 * one no longer opens there. Every copy of a feature key sealed for the old
 * one is dropped, and the list of remembered keys with it: the members who
 * hold those keys see a changed key, and hand them over again once they have
 * checked with the caller. Takes an unlocked session. `conflict` when the
 * account has no identity (`identity.create`), or no password encryption.
 */
export const identityReplace = {
    command: 'identity.replace' as const,
    input: newIdentitySchema,
    output: z.object({ identity: accountIdentitySchema })
};

/**
 * Store the list of keys the caller's device remembers, sealed. Takes an
 * unlocked session and an identity. `revision` is the one the device read:
 * `conflict` when another device stored a list since (re-read, merge, retry).
 */
export const identityPinsSet = {
    command: 'identity.pinsSet' as const,
    input: z.object({
        sealed: sealedKeyPinsSchema,
        revision: z.number().int().nonnegative()
    }),
    output: z.object({ revision: z.number().int().positive() })
};

export const identityCommands = [
    identityMine,
    identityCreate,
    identityReplace,
    identityPinsSet,
    identityMembers
] as const;
