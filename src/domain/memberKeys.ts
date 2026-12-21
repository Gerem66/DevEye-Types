import { z } from 'zod';
import { clientKeyIdSchema, clientKeyStateSchema } from './clientKeys';
import { identityPublicKeySchema } from './identity';

/**
 * Member keys: the key of one feature in a shared workspace, once that feature
 * is sealed end to end there. A member's device draws it and seals a copy for
 * each member who may open the feature (`@deveye/types/crypto`,
 * `memberKeys.ts`); the server stores the copies and can open none. Until
 * then, the feature is sealed under the workspace's own client key, which the
 * server holds.
 */

/** A feature key sealed for one member: `M1.` and 92 bytes (ephemeral public key, nonce, 32 key bytes, tag), base64url. */
export const sealedMemberKeySchema = z.string().regex(/^M1\.[A-Za-z0-9_-]{123}$/);

const userIdSchema = z.number().int().positive();

/** One of the caller's own copies. */
export const memberKeyCopySchema = z.object({
    kid: clientKeyIdSchema,
    state: clientKeyStateSchema,
    sealed: sealedMemberKeySchema,
    /** The identity public key of the member who sealed it, as it was then: what the copy opens with. */
    senderKey: identityPublicKeySchema,
    /** That member; `null` once the account is gone. */
    sealedBy: userIdSchema.nullable()
});
export type MemberKeyCopy = z.infer<typeof memberKeyCopySchema>;

/** A copy sealed for one member, as a device sends it. */
export const memberKeyGrantSchema = z.object({
    userId: userIdSchema,
    sealed: sealedMemberKeySchema
});

/**
 * Where a member who may open the feature stands. `holder`: has a copy of the
 * current key. `waiting`: has an identity, and no copy yet. `blocked`: has no
 * identity, so nothing can be sealed for it (no password encryption, or a
 * device that has not drawn its pair yet).
 */
export const memberKeyStandingSchema = z.enum(['holder', 'waiting', 'blocked']);
export type MemberKeyStanding = z.infer<typeof memberKeyStandingSchema>;

/**
 * The device at work on a key: drawing its next generation, or sealing cells
 * under the current one. It holds a lease, renewed at each step; a tab that
 * closes lets it run out, and another holder's device takes over.
 */
export const memberKeyLeaseSchema = z.object({
    userId: userIdSchema,
    /** Seconds. */
    until: z.number().int()
});
export type MemberKeyLease = z.infer<typeof memberKeyLeaseSchema>;

/** A member who held the key of a feature and may no longer open it. */
export const memberKeyDepartureSchema = z.object({
    /** `null` once the account is gone. */
    userId: userIdSchema.nullable(),
    username: z.string().nullable(),
    /** Seconds. */
    at: z.number().int()
});
export type MemberKeyDeparture = z.infer<typeof memberKeyDepartureSchema>;

/** A feature sealed end to end in a workspace, as one of its members sees it. */
export const sealedFeatureSchema = z.object({
    feature: z.string(),
    /** The key new cells are sealed under. */
    current: clientKeyIdSchema,
    /** The caller's copies, oldest first; empty while it waits. */
    copies: z.array(memberKeyCopySchema),
    /** The members who hold the current key. */
    holders: z.array(userIdSchema),
    /** When the caller started waiting, in seconds; `null` once it holds the current key. */
    since: z.number().int().nullable(),
    /** The cells of this feature not under the current key yet. */
    stale: z.number().int().nonnegative(),
    /** Among them, those under a key the server holds: it could still read them. */
    escrowed: z.number().int().nonnegative(),
    /**
     * Since when the key is due for renewal, in seconds: a member who held it
     * may no longer open the feature.
     */
    renewalDue: z.number().int().nullable(),
    /** The device at work on this key, if any. */
    renewing: memberKeyLeaseSchema.nullable(),
    /**
     * The caller's device is one that renews the key and seals cells under
     * it: the caller holds the current key and may write to the feature.
     */
    canRenew: z.boolean(),
    /**
     * The feature is going back under the workspace's own key, which the
     * server holds: new cells are sealed under that one, and `current` only
     * reads what a holder's device has not moved there yet.
     */
    unsealing: z.boolean()
});
export type SealedFeature = z.infer<typeof sealedFeatureSchema>;
