import { z } from 'zod';

/**
 * Client keys: what the browser tier is sealed under. A device draws them and
 * keeps them in memory; the server never uses them.
 *
 * With password encryption on, the server stores each key wrapped under a key
 * the device derives from the password (`K1.…`, see `@deveye/types/crypto`),
 * and cannot open it. Without it, and in a shared workspace, the server keeps
 * a copy and hands the key over: the code path is the same on the device, the
 * promise is not.
 */

/** A key wrapped by a device: `K1.` and 60 bytes (nonce, 32 key bytes, tag), base64url. */
export const wrappedKeySchema = z.string().regex(/^K1\.[A-Za-z0-9_-]{80}$/);

/** A key the server keeps a copy of, as it travels: 32 bytes, base64url. */
export const heldKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const clientKeyIdSchema = z.number().int().min(1).max(0xffff_ffff);

/**
 * `current`: what new data is sealed under. `retiring`: still needed to read
 * what it sealed, until a device has re-sealed it under the current one.
 */
export const clientKeyStateSchema = z.enum(['current', 'retiring']);

/** One of the caller's own client keys. Exactly one of `wrapped` and `held` is set. */
export const clientKeySchema = z.object({
    kid: clientKeyIdSchema,
    state: clientKeyStateSchema,
    wrapped: wrappedKeySchema.nullable(),
    held: heldKeySchema.nullable(),
    /** A second wrap exists under the recovery code: this key survives a forgotten password. */
    recoveryCopy: z.boolean()
});
export type ClientKey = z.infer<typeof clientKeySchema>;

/** A key of a shared workspace: always held by the server. */
export const workspaceClientKeySchema = z.object({
    kid: clientKeyIdSchema,
    state: clientKeyStateSchema,
    held: heldKeySchema
});
export type WorkspaceClientKey = z.infer<typeof workspaceClientKeySchema>;

/**
 * A cell sealed by the browser tier, `S1.<kid>.<nonce | ciphertext | tag>`: the
 * shape only. Whether its key is the current one is the server's to say
 * (`ctx.clientTier.assertFresh`), and whether it opens, the device's.
 */
export const sealedCellSchema = z.string().regex(/^S1\.(0|[1-9][0-9]{0,9})\.[A-Za-z0-9_-]{38,}$/);

/**
 * A cell the server cannot open, for the companion file of a data export:
 * `path` is where the server's archive left the cell empty, `key` the row
 * within that file.
 */
export const exportedCellSchema = z.object({
    path: z.string(),
    key: z.record(z.string(), z.union([z.string(), z.number()])),
    column: z.string(),
    /** The opened cell holds JSON: write it as a value. */
    json: z.boolean(),
    feature: z.string(),
    label: z.string(),
    sealed: sealedCellSchema
});

/**
 * What a `conflict` refusal carries in its details when a cell came sealed
 * under a key the server takes no cell under: one that is no longer the
 * current one, or one the account's recovery code does not cover yet. The
 * device re-reads its keys and seals again, once (`withClientKey` in a
 * module's client).
 */
export const STALE_KEY_DETAILS = { staleKey: true } as const;

/** Whether a refused command failed for that reason alone. */
export function isStaleKeyRefusal(error: unknown): boolean {
    const refusal = error as { code?: unknown; details?: unknown } | null;
    return (
        typeof refusal === 'object' &&
        refusal !== null &&
        refusal.code === 'conflict' &&
        (refusal.details as { staleKey?: unknown } | null | undefined)?.staleKey === true
    );
}

/** A cell by where it lives. Opaque to the device, which hands it back as it came. */
export const clientCellRefSchema = z.string().min(1).max(600);

/** A key under a new password's wrapping key: what a password change sends for each wrapped key. */
export const rewrappedKeySchema = z.object({ kid: clientKeyIdSchema, wrapped: wrappedKeySchema });

/** A key's copy under a recovery code: what a new code sends for each wrapped key. */
export const recoveryCopySchema = z.object({
    kid: clientKeyIdSchema,
    recoveryWrapped: wrappedKeySchema
});

/** Both wraps of a key: what a reset by recovery code sends for each key that had a copy. */
export const restoredKeySchema = z.object({
    kid: clientKeyIdSchema,
    wrapped: wrappedKeySchema,
    recoveryWrapped: wrappedKeySchema
});

/** A key handed over to the server: what giving up password encryption sends for each wrapped key. */
export const surrenderedKeySchema = z.object({ kid: clientKeyIdSchema, key: heldKeySchema });
