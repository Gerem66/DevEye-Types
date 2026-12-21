import { z } from 'zod';
import {
    clientCellRefSchema,
    clientKeyIdSchema,
    clientKeySchema,
    sealedCellSchema,
    workspaceClientKeySchema,
    wrappedKeySchema
} from '../domain/clientKeys';

/**
 * The caller's own client keys, oldest first. An account without password
 * encryption gets its first key here, drawn and held by the server.
 */
export const clientKeysMine = {
    command: 'clientKeys.mine' as const,
    input: z.object({}),
    output: z.object({
        /** The owner the wraps are bound to. */
        userId: z.number().int().positive(),
        keys: z.array(clientKeySchema),
        /**
         * The ids of the keys that were lost with a forgotten password: what
         * they sealed will not open again.
         */
        lost: z.array(clientKeyIdSchema)
    })
};

/**
 * Store a key the device just drew, wrapped. Only for an account with password
 * encryption on: the server refuses to hold a key it was meant not to know.
 * `kid` must be the next one (`conflict` otherwise: re-read and retry), and the
 * key before it starts retiring. `recoveryWrapped` is required when the account
 * has a recovery code the device knows.
 */
export const clientKeysCreate = {
    command: 'clientKeys.create' as const,
    input: z.object({
        kid: clientKeyIdSchema,
        wrapped: wrappedKeySchema,
        recoveryWrapped: wrappedKeySchema.optional()
    }),
    output: z.object({ keys: z.array(clientKeySchema) })
};

/** The client keys of the active shared workspace, which the server draws and holds for its members. */
export const clientKeysWorkspace = {
    command: 'clientKeys.workspace' as const,
    input: z.object({}),
    output: z.object({
        keys: z.array(workspaceClientKeySchema),
        /**
         * The ids of the feature keys this workspace gave up once no member
         * held them any more: what they sealed will not open again.
         */
        lost: z.array(clientKeyIdSchema)
    })
};

const cursorSchema = z.string().min(1).max(600);

/**
 * How much of the caller's personal workspace is not under the current key of
 * its browser tier: cells left under the server tier they came from (`legacy`),
 * and cells sealed under a key being retired (`stale`). Counts rows, opens
 * nothing.
 */
export const clientKeysPending = {
    command: 'clientKeys.pending' as const,
    input: z.object({}),
    output: z.object({
        legacy: z.number().int().nonnegative(),
        stale: z.number().int().nonnegative()
    })
};

/**
 * A page of those cells, for the device to seal under the current key. A
 * legacy cell comes opened (`plain`): the server reads it one last time, which
 * takes an unlocked session. A stale one comes as it is (`sealed`), for the
 * device to open with the retiring key. `ticket` is what `clientKeys.reseal`
 * takes for the cells of this page, and no other.
 */
export const clientKeysStale = {
    command: 'clientKeys.stale' as const,
    input: z.object({ after: cursorSchema.optional() }),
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

/**
 * The cells of a `clientKeys.stale` page, sealed under the current key. A cell
 * someone wrote in the meantime is left as it is, and not counted.
 */
export const clientKeysReseal = {
    command: 'clientKeys.reseal' as const,
    input: z.object({
        ticket: z.string().min(1).max(64),
        cells: z
            .array(z.object({ ref: clientCellRefSchema, sealed: sealedCellSchema }))
            .min(1)
            .max(500)
    }),
    output: z.object({ written: z.number().int().nonnegative() })
};

/**
 * Forget a retiring key nothing is sealed under any more. `conflict` while a
 * cell still is: re-seal first.
 */
export const clientKeysDrop = {
    command: 'clientKeys.drop' as const,
    input: z.object({ kid: clientKeyIdSchema }),
    output: z.object({ keys: z.array(clientKeySchema) })
};

/**
 * The cells of the caller's personal workspace the server cannot open, for the
 * companion file of their data export: `path` is where the server's archive
 * left the cell empty, `key` the row within that file.
 */
export const clientKeysExport = {
    command: 'clientKeys.export' as const,
    input: z.object({ after: cursorSchema.optional() }),
    output: z.object({
        cells: z.array(
            z.object({
                path: z.string(),
                key: z.record(z.string(), z.union([z.string(), z.number()])),
                column: z.string(),
                /** The opened cell holds JSON: write it as a value. */
                json: z.boolean(),
                feature: z.string(),
                label: z.string(),
                sealed: sealedCellSchema
            })
        ),
        next: cursorSchema.nullable()
    })
};

export const clientKeysCommands = [
    clientKeysMine,
    clientKeysCreate,
    clientKeysWorkspace,
    clientKeysPending,
    clientKeysStale,
    clientKeysReseal,
    clientKeysDrop,
    clientKeysExport
] as const;
