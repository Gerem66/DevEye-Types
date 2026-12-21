import { z } from 'zod';
import {
    clientCellRefSchema,
    clientKeyIdSchema,
    exportedCellSchema,
    sealedCellSchema
} from '../domain/clientKeys';
import { identityPublicKeySchema, memberIdentitySchema } from '../domain/identity';
import {
    memberKeyCopySchema,
    memberKeyDepartureSchema,
    memberKeyGrantSchema,
    memberKeyLeaseSchema,
    memberKeyStandingSchema,
    sealedFeatureSchema,
    sealedMemberKeySchema
} from '../domain/memberKeys';
import { featureIdSchema } from '../domain/workspaceRole';

const idSchema = z.number().int().positive();
const cursorSchema = z.string().min(1).max(600);
/** Where `memberKeys.export` resumes: a feature of a workspace, around the cursor of its cells. */
const exportCursorSchema = z.string().min(1).max(1000);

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
                /** Those members: who the key is due for renewal after. */
                departed: z.array(memberKeyDepartureSchema),
                /** The last renewal, and the members it followed the departure of. */
                renewed: z
                    .object({
                        /** Seconds. */
                        at: z.number().int(),
                        departed: z.array(memberKeyDepartureSchema)
                    })
                    .nullable(),
                /** The device at work on this key, if any. */
                renewing: memberKeyLeaseSchema.nullable(),
                /** The cells not under the current key yet. */
                stale: z.number().int().nonnegative(),
                /** Among them, those under a key the server holds. */
                escrowed: z.number().int().nonnegative(),
                /**
                 * Since when the feature is going back under the workspace's
                 * own key, in seconds (`memberKeys.disable`); `null` otherwise.
                 */
                unsealing: z.number().int().nullable(),
                /**
                 * Set only when no member holds the key: the accounts that
                 * held it last and may no longer open the feature. Their copy
                 * is kept, so giving them access back brings the key back.
                 */
                stranded: z.array(z.object({ userId: idSchema, username: z.string().nullable() }))
            })
            .nullable(),
        members: z.array(z.object({ userId: idSchema, standing: memberKeyStandingSchema })),
        /** The caller may seal this feature: it manages the workspace, writes to the feature and has an identity. */
        canEnable: z.boolean(),
        /** The caller's device renews the key and seals cells under it: it holds the current key and writes to the feature. */
        canRenew: z.boolean(),
        /** The caller may take the feature back under the workspace's own key: it manages the workspace, writes to the feature and holds the key. */
        canDisable: z.boolean(),
        /** No member holds the key, and the caller may give it up: it manages the workspace and writes to the feature. */
        canForget: z.boolean(),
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
 * What the caller's device owes its shared workspaces as soon as it is
 * unlocked: the keys it holds while members wait for them, to hand over, and
 * the features whose key it should renew or whose cells it should seal under
 * the current key (`memberKeys.rotateBegin`).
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
        ),
        renewals: z.array(
            z.object({
                workspaceId: idSchema,
                feature: z.string(),
                /** The cells not under the current key: a pass that left as many behind is not worth another. */
                stale: z.number().int().nonnegative(),
                /** Seconds; `null` when only cells are left to seal. */
                renewalDue: z.number().int().nullable(),
                /** The device already at it: nothing to do before its lease runs out. */
                renewing: memberKeyLeaseSchema.nullable()
            })
        ),
        /**
         * Every member who may open a feature the caller holds the key of,
         * with its identity: what the device remembers of each, so that a key
         * that changes later shows.
         */
        members: z.array(memberIdentitySchema)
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
 * Take the lease on the key of a sealed feature of the active workspace, and
 * learn what this device should do under it. Takes an unlocked session, write
 * access to the feature and a copy of its current key.
 *
 * - `key`: a member who held the key may no longer open the feature. Draw the
 *   next generation, seal it for the caller and for `recipients`, and store it
 *   (`memberKeys.rotatePut`).
 * - `cells`: cells are not under the current key, or the feature is going back
 *   under the workspace's own key. Seal them under the key that holds now
 *   (`memberKeys.stale`, `memberKeys.reseal`), then `memberKeys.rotateFinish`.
 * - `busy`: another device holds the lease until `until`; nothing to do before.
 * - `idle`: nothing is due, and no lease was taken.
 *
 * The lease runs five minutes and is renewed by each step. Once it has run
 * out, any holder who may write takes over where the other stopped.
 */
export const memberKeysRotateBegin = {
    command: 'memberKeys.rotateBegin' as const,
    input: z.object({ feature: featureIdSchema }),
    output: z.discriminatedUnion('step', [
        z.object({ step: z.literal('idle') }),
        z.object({ step: z.literal('busy'), lease: memberKeyLeaseSchema }),
        z.object({
            step: z.literal('key'),
            /** The id the new key takes: what `memberKeys.rotatePut` expects. */
            kid: clientKeyIdSchema,
            /** The other members who may open the feature and have an identity. */
            recipients: z.array(memberIdentitySchema),
            lease: memberKeyLeaseSchema
        }),
        z.object({ step: z.literal('cells'), lease: memberKeyLeaseSchema })
    ])
};

/**
 * Store the next generation of a feature key, drawn under the caller's lease:
 * it becomes the one cells are sealed under, the previous one only reads what
 * waits to be sealed again, and the key is no longer due for renewal. `copies`
 * must hold the caller's own; a copy for a member who may not open the feature
 * is skipped. `conflict` when `kid` is not the next one, or the lease is not
 * the caller's: start again from `memberKeys.rotateBegin`.
 */
export const memberKeysRotatePut = {
    command: 'memberKeys.rotatePut' as const,
    input: z.object({
        feature: featureIdSchema,
        kid: clientKeyIdSchema,
        copies: z.array(memberKeyGrantSchema).min(1).max(500)
    }),
    output: z.object({ kid: clientKeyIdSchema, holders: z.number().int().positive() })
};

/**
 * End the caller's lease. Every previous key no cell is left under is dropped,
 * with its copies. `done` is false while cells remain that this device could
 * not open: another holder's device will. Where the feature is going back
 * under the workspace's own key, this is what completes it, once no cell is
 * left under a key of the members: their keys are dropped, and every member
 * opens the feature again.
 */
export const memberKeysRotateFinish = {
    command: 'memberKeys.rotateFinish' as const,
    input: z.object({ feature: featureIdSchema }),
    output: z.object({ done: z.boolean(), stale: z.number().int().nonnegative() })
};

/**
 * A page of the cells of a sealed feature that are not under its current key,
 * for a holder's device to seal there: as `clientKeys.stale`, for the active
 * shared workspace. Needs the lease on the key (`memberKeys.rotateBegin`).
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

/**
 * Take a sealed feature of the active workspace back under the workspace's
 * own key, which the server holds. From then on cells are sealed under that
 * key, and a holder's device moves there what the members' key still seals
 * (`memberKeys.rotateBegin`, as for a renewal); the feature stays closed to
 * the members who do not hold the key until that is done. Takes an unlocked
 * session, the right to manage the workspace, write access to the feature and
 * a copy of its current key.
 */
export const memberKeysDisable = {
    command: 'memberKeys.disable' as const,
    input: z.object({ feature: featureIdSchema }),
    /** Since when, in seconds. */
    output: z.object({ unsealing: z.number().int() })
};

/**
 * Give up the key of a sealed feature that no member holds any more: its
 * holders lost their identity, or left. The feature goes back under the
 * workspace's own key, empty of what the lost key sealed: those cells stay
 * where they are and will not open again (`cipher.isLost` on the device).
 * Takes the right to manage the workspace and write access to the feature.
 * `conflict` while a member still holds the key.
 */
export const memberKeysForget = {
    command: 'memberKeys.forget' as const,
    input: z.object({ feature: featureIdSchema }),
    /** How many cells are left sealed under the keys given up. */
    output: z.object({ lost: z.number().int().nonnegative() })
};

/**
 * The cells the server cannot open in the shared workspaces the caller owns,
 * for the companion file of their data export: what a feature sealed end to
 * end keeps under its members' key. One feature of one workspace per page,
 * with the caller's own copies of its keys, every generation still in use:
 * the device opens them with its identity, then the cells. A feature whose
 * key the caller does not hold comes with no copy, and its cells stay closed.
 */
export const memberKeysExport = {
    command: 'memberKeys.export' as const,
    input: z.object({ after: exportCursorSchema.optional() }),
    output: z.object({
        /** Where the cells of this page live; `null` when there is none. */
        sealed: z
            .object({
                workspaceId: idSchema,
                feature: z.string(),
                copies: z.array(memberKeyCopySchema)
            })
            .nullable(),
        cells: z.array(exportedCellSchema),
        next: exportCursorSchema.nullable()
    })
};

export const memberKeysCommands = [
    memberKeysMine,
    memberKeysStatus,
    memberKeysEnable,
    memberKeysDisable,
    memberKeysForget,
    memberKeysPending,
    memberKeysGrant,
    memberKeysRotateBegin,
    memberKeysRotatePut,
    memberKeysRotateFinish,
    memberKeysStale,
    memberKeysReseal,
    memberKeysExport
] as const;
