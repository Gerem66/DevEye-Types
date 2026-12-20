import { z } from 'zod';
import { accountIdentitySchema, memberIdentitySchema, newIdentitySchema } from '../domain/identity';

/** The caller's own identity, `null` when the account has none. */
export const identityMine = {
    command: 'identity.mine' as const,
    input: z.object({}),
    output: z.object({
        /** The owner the wraps are bound to. */
        userId: z.number().int().positive(),
        identity: accountIdentitySchema.nullable()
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

export const identityCommands = [identityMine, identityCreate, identityMembers] as const;
