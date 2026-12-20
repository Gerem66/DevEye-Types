import { z } from 'zod';
import { passwordProofSchema } from '../domain/auth';
import {
    clientKeyIdSchema,
    recoveryCopySchema,
    surrenderedKeySchema,
    wrappedKeySchema
} from '../domain/clientKeys';
import { identityRecoveryCopySchema, newIdentitySchema } from '../domain/identity';
import {
    kdfSaltSchema,
    recoveryMaterialSchema,
    secrecyStatusSchema,
    sessionKeySchema
} from '../domain/secrecy';

/** A password being verified: whatever the account already has. Bounded so Argon2 never eats a megabyte. */
const existingPassword = z.string().min(1).max(512);

/** Current state of password-based encryption for the caller. */
export const secrecyStatus = {
    command: 'secrecy.status' as const,
    input: z.object({}),
    output: z.object({ status: secrecyStatusSchema })
};

/**
 * Unlock the DEK for this session. Required before reading/writing encrypted
 * data while the feature is enabled.
 *
 * The device sends the session key it derived from the password, per
 * `status.kdf`: the password itself does not travel. `{ password }` is taken
 * only from an account whose `status.kdf.scheme` is still `legacy`, once: the
 * server then re-wraps under the session scheme. Either form on an account of
 * the other scheme is refused with `conflict`: re-read the status and retry.
 */
export const secrecyUnlock = {
    command: 'secrecy.unlock' as const,
    input: z.union([
        z.strictObject({ sessionKey: sessionKeySchema }),
        z.strictObject({ password: existingPassword })
    ]),
    output: z.object({ status: secrecyStatusSchema })
};

/**
 * Enable password-based encryption: the DEK is re-wrapped under `sessionKey`,
 * the session key the device derived from the password with `kdfSalt`, the
 * salt it drew. `proof` proves that password is the account's.
 *
 * The device draws a client key at the same time, under the key that same
 * salt gives it: the server cannot open it. The key it held until then starts
 * retiring. `kid` must be the next one (`conflict` otherwise). It draws the
 * account's identity too, wrapped under that same key.
 *
 * `recovery`: the device drew a recovery code, shows it once, and hands only
 * what the server needs of it; `clientKey.recoveryWrapped` and
 * `identity.recoveryWrapped` then come with it.
 */
export const secrecyEnable = {
    command: 'secrecy.enable' as const,
    input: z.object({
        proof: passwordProofSchema,
        kdfSalt: kdfSaltSchema,
        sessionKey: sessionKeySchema,
        clientKey: z.object({
            kid: clientKeyIdSchema,
            wrapped: wrappedKeySchema,
            recoveryWrapped: wrappedKeySchema.optional()
        }),
        identity: newIdentitySchema,
        recovery: recoveryMaterialSchema.optional()
    }),
    output: z.object({ status: secrecyStatusSchema })
};

/**
 * Disable the feature: the DEK goes back under the server key, and so do the
 * client keys. `sessionKey` proves the password, as for `secrecy.unlock`.
 * `clientKeys` hands over every wrapped key of the account, which the server
 * holds from then on (`conflict` when one is missing, or when the account is
 * still `legacy`: unlock, re-read and retry). The recovery code is forgotten,
 * and so is the account's identity: its private key is not the server's to hold.
 */
export const secrecyDisable = {
    command: 'secrecy.disable' as const,
    input: z.object({
        sessionKey: sessionKeySchema,
        clientKeys: z.array(surrenderedKeySchema).max(64)
    }),
    output: z.object({ status: secrecyStatusSchema })
};

/**
 * Set how long the password stays validated after entry (the "sudo-like" grace
 * window), in seconds. `0` disables it: the password is then required for every
 * encrypted action. Bounded to a day to keep the window meaningful.
 */
export const secrecySetReauth = {
    command: 'secrecy.setReauth' as const,
    input: z.object({ seconds: z.number().int().min(0).max(86400) }),
    output: z.object({ status: secrecyStatusSchema })
};

/**
 * Hold (or release) the cached DEK while an action popup is open. `active:
 * true` is a heartbeat: the server honours the hold for a short lease only, so
 * if the popup vanishes for any reason the DEK reverts to a normal countdown.
 * `active: false` releases the hold and restarts a fresh grace window.
 */
export const secrecyHold = {
    command: 'secrecy.hold' as const,
    input: z.object({ active: z.boolean() }),
    output: z.object({ status: secrecyStatusSchema })
};

/**
 * Slide the grace window forward by one full interval, as if an encrypted action
 * had just happened — used by the topbar timer widget to let the user manually
 * postpone the password flush. No-op when locked or when the feature is off.
 */
export const secrecyTouch = {
    command: 'secrecy.touch' as const,
    input: z.object({}),
    output: z.object({ status: secrecyStatusSchema })
};

/**
 * Immediately flush the cached DEK for this session, re-locking the vault so the
 * next encrypted action re-prompts — the manual counterpart to {@link secrecyTouch},
 * letting the user force a re-lock ahead of the grace window. No-op when already
 * locked or when the feature is off.
 */
export const secrecyLock = {
    command: 'secrecy.lock' as const,
    input: z.object({}),
    output: z.object({ status: secrecyStatusSchema })
};

/**
 * Replace the recovery code. `sessionKey` proves the password, as for
 * `secrecy.unlock`. The device drew the new code; `clientKeys` carries the copy
 * of every wrapped key under it, and `identity` that of the account's identity
 * when it has one (`conflict` when one is missing, or when the account is
 * still `legacy`: unlock, re-read and retry). The previous code stops working
 * at once.
 */
export const secrecyRegenerateRecovery = {
    command: 'secrecy.regenerateRecovery' as const,
    input: z.object({
        sessionKey: sessionKeySchema,
        recovery: recoveryMaterialSchema,
        clientKeys: z.array(recoveryCopySchema).max(64),
        identity: identityRecoveryCopySchema.optional()
    }),
    output: z.object({ status: secrecyStatusSchema })
};

export const secrecyCommands = [
    secrecyStatus,
    secrecyUnlock,
    secrecyEnable,
    secrecyDisable,
    secrecySetReauth,
    secrecyHold,
    secrecyTouch,
    secrecyLock,
    secrecyRegenerateRecovery
] as const;
