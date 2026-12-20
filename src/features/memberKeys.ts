import { z } from 'zod';
import { clientCellRefSchema, clientKeyIdSchema, sealedCellSchema } from '../domain/clientKeys';
import { identityPublicKeySchema, memberIdentitySchema } from '../domain/identity';
import {
    memberKeyGrantSchema,
    memberKeyStandingSchema,
    sealedFeatureSchema,
    sealedMemberKeySchema
} from '../domain/memberKeys';
import { featureIdSchema } from '../domain/workspaceRole';

const idSchema = z.number().int().positive();
const cursorSchema = z.string().min(1).max(600);

/**
 * The features of the active workspace that are sealed end to end, among those
 * the caller may open, with its own copies of their keys. Empty in a personal
 * workspace, which is under its account's keys.
 */
export const memberKeysMine = {
    command: 'memberKeys.mine' as const,
    input: z.object({}),
    output: z.object({
        /** The member the copies are sealed for. */
        userId: idSchema,
        /** Whether the account has an identity key pair: without one, no copy can be sealed for it. */
        identity: z.boolean(),
        features: z.array(sealedFeatureSchema)
    })
};

/**
 * How one feature stands in the active workspace, for its settings: whether it
 * is sealed end to end, and where each member who may open it stands. Needs
 * read access to the feature.
 */
export const memberKeysStatus = {
    command: 'memberKeys.status' as const,
    input: z.object({ feature: featureIdSchema }),
    output: z.object({
        sealed: z
            .object({
                kid: clientKeyIdSchema,
                enabledBy: idSchema.nullable(),
                /** Seconds. */
                enabledAt: z.number().int(),
                /**
                 * Since when the key is due for renewal, in seconds: a member
                 * who held it may no longer open the feature.
                 */
                renewalDue: z.number().int().nullable(),
                /** The cells not under the current key yet. */
                stale: z.number().int().nonnegative()
            })
            .nullable(),
        members: z.array(z.object({ userId: idSchema, standing: memberKeyStandingSchema })),
        /** The caller may seal this feature: it manages the workspace, writes to the feature and has an identity. */
        canEnable: z.boolean(),
        /** The id the first key takes: what `memberKeys.enable` expects. */
        nextKid: clientKeyIdSchema
    })
};

/**
 * Seal a feature end to end in the active shared workspace: store the key the
 * caller's device just drew, sealed for the caller, who hands it on to the
 * other members (`memberKeys.grant`). From then on the server refuses a cell of
 * this feature sealed under any other key, and a member without password
 * encryption no longer opens it. Takes an unlocked session, the right to
 * manage the workspace and write access to the feature. `conflict` when `kid`
 * is not the next one, or the feature is sealed already: re-read.
 */
export const memberKeysEnable = {
    command: 'memberKeys.enable' as const,
    input: z.object({
        feature: featureIdSchema,
        kid: clientKeyIdSchema,
        sealed: sealedMemberKeySchema
    }),
    output: z.object({ kid: clientKeyIdSchema })
};

/**
 * The keys the caller holds while members wait for them, across its shared
 * workspaces: what its device hands over as soon as it is unlocked.
 */
export const memberKeysPending = {
    command: 'memberKeys.pending' as const,
    input: z.object({}),
    output: z.object({
        userId: idSchema,
        pending: z.array(
            z.object({
                workspaceId: idSchema,
                feature: z.string(),
                kid: clientKeyIdSchema,
                /** The caller's own copy: what it opens to seal the key again. */
                copy: z.object({
                    sealed: sealedMemberKeySchema,
                    senderKey: identityPublicKeySchema
                }),
                waiting: z.array(memberIdentitySchema)
            })
        )
    })
};

/**
 * Store copies of a key of the active workspace for members who wait for it.
 * The caller must hold that key, and it must be the current one (`conflict`
 * otherwise: re-read). A member who has a copy already, or may no longer open
 * the feature, is skipped.
 */
export const memberKeysGrant = {
    command: 'memberKeys.grant' as const,
    input: z.object({
        feature: featureIdSchema,
        kid: clientKeyIdSchema,
        copies: z.array(memberKeyGrantSchema).min(1).max(500)
    }),
    output: z.object({ granted: z.number().int().nonnegative() })
};

/**
 * A page of the cells of a sealed feature that are not under its current key,
 * for a holder's device to seal there: as `clientKeys.stale`, for the active
 * shared workspace. Needs write access to the feature and a copy of its key.
 */
export const memberKeysStale = {
    command: 'memberKeys.stale' as const,
    input: z.object({ feature: featureIdSchema, after: cursorSchema.optional() }),
    output: z.object({
        ticket: z.string(),
        cells: z.array(
            z.object({
                ref: clientCellRefSchema,
                feature: z.string(),
                label: z.string(),
                plain: z.string().nullable(),
                sealed: sealedCellSchema.nullable()
            })
        ),
        next: cursorSchema.nullable()
    })
};

/** The cells of a `memberKeys.stale` page, sealed under the current key. */
export const memberKeysReseal = {
    command: 'memberKeys.reseal' as const,
    input: z.object({
        feature: featureIdSchema,
        ticket: z.string().min(1).max(64),
        cells: z
            .array(z.object({ ref: clientCellRefSchema, sealed: sealedCellSchema }))
            .min(1)
            .max(500)
    }),
    output: z.object({ written: z.number().int().nonnegative() })
};

export const memberKeysCommands = [
    memberKeysMine,
    memberKeysStatus,
    memberKeysEnable,
    memberKeysPending,
    memberKeysGrant,
    memberKeysStale,
    memberKeysReseal
] as const;
