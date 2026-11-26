import { z } from 'zod';
import {
    clientKeyIdSchema,
    clientKeySchema,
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
        keys: z.array(clientKeySchema)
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
    output: z.object({ keys: z.array(workspaceClientKeySchema) })
};

export const clientKeysCommands = [clientKeysMine, clientKeysCreate, clientKeysWorkspace] as const;
