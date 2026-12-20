import { z } from 'zod';
import { authKeySchema, passwordProofSchema } from '../domain/auth';
import { recoveryCopySchema, restoredKeySchema, rewrappedKeySchema } from '../domain/clientKeys';
import {
    identityRecoveryCopySchema,
    restoredIdentitySchema,
    rewrappedIdentitySchema
} from '../domain/identity';
import { homeLayoutSchema } from '../domain/home';
import { remoteInstanceSchema } from '../domain/remoteInstance';
import {
    kdfSaltSchema,
    recoveryMaterialSchema,
    secrecyKdfSchema,
    sessionKeySchema
} from '../domain/secrecy';
import { usernameSchema, userSchema } from '../domain/user';
import { workspaceSchema } from '../domain/workspace';
import { workspacePermissionsSchema } from '../domain/workspaceRole';
import { themeStateSchema } from '../features/user';

/**
 * Contenu commun à `/login`, `/refresh` et `/me` : le compte, ses espaces, et
 * le thème et la disposition d'accueil de l'espace actif seul. Les thèmes des
 * autres espaces ne sont pas embarqués : `bgImages` peut porter plusieurs data
 * URLs, et les livrer tous multiplierait la charge utile par le nombre
 * d'espaces.
 */
export const sessionBundleSchema = z.object({
    user: userSchema,
    workspaces: z.array(workspaceSchema),
    /** Les instances distantes du compte, dans l'ordre du menu. Leurs espaces se lisent là-bas. */
    remoteInstances: z.array(remoteInstanceSchema),
    /** Espace chargé à l'ouverture : le favori s'il est encore accessible, sinon le personnel. */
    activeWorkspaceId: z.number().int().positive(),
    theme: themeStateSchema.nullable(),
    homeLayout: homeLayoutSchema.nullable(),
    /** Droits de l'appelant dans l'espace actif, pour que l'UI masque le reste. */
    permissions: workspacePermissionsSchema,
    /**
     * Ce serveur accepte-t-il les signalements (`FEEDBACK_ENABLED`) ? Porté par
     * le bundle plutôt que par une requête à part : le client doit le savoir
     * avant son premier rendu, pour ne pas faire clignoter le bouton.
     */
    feedbackEnabled: z.boolean(),
    /** The marketing site (`SITE_URL`), for the legal links. `null`: none. */
    siteUrl: z.string().url().nullable(),
    /** Where this server's source code is offered (`SOURCE_URL`), as the AGPL requires. `null`: none. */
    sourceUrl: z.string().url().nullable(),
    /**
     * Admin only: the process booted with `MAINTENANCE=true` and no admin has
     * closed the reminder. Shown once the site maintenance is lifted. Read at
     * load, not live.
     */
    maintenanceEnvNotice: z.boolean()
});

export type SessionBundle = z.infer<typeof sessionBundleSchema>;

/**
 * `GET /api/auth/params`: how a device of this instance turns a password into
 * its auth key (Argon2id under `kdf`, then HKDF). The same for every account,
 * so that nothing is read about an account before it has proven itself.
 */
export const authParamsResponseSchema = z.object({
    kdf: z.object({
        /** The instance's salt, base64url. Not a secret. */
        salt: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
        memoryKiB: z.number().int().positive(),
        iterations: z.number().int().positive(),
        parallelism: z.number().int().positive()
    }),
    /**
     * True while an account of this instance has not signed in since devices
     * derive that key: the server holds a hash of its password only, and it
     * signs in with the password one last time. A device whose key is
     * refused then retries once with the password. False: no password is
     * ever sent.
     */
    passwordFallback: z.boolean()
});

export type AuthParamsResponse = z.infer<typeof authParamsResponseSchema>;

const loginIdentity = {
    /** The account name, or its email address (a name never holds an "@"). */
    username: z.string().min(1).max(320),
    /** A federated page's trusted-browser token for this account; a same-origin page holds a cookie instead. */
    trustToken: z.string().max(256).optional()
};

/**
 * `authKey` is the form. `password` is the retry of a refused key while
 * `passwordFallback` holds: it opens only an account that never signed in by
 * key, which the server moves to the key scheme while it has the password.
 * Both refusals read the same.
 */
export const loginRequestSchema = z.union([
    z.strictObject({ ...loginIdentity, authKey: authKeySchema }),
    z.strictObject({ ...loginIdentity, password: z.string().min(1).max(512) })
]);

export type LoginRequest = z.infer<typeof loginRequestSchema>;

/**
 * The tokens of a federated session: one opened by the page of ANOTHER DevEye
 * instance, whose origin this server lists in `FEDERATION_ORIGINS`. Such a page
 * cannot hold this server's cookies, so it carries the tokens itself: the access
 * token as `Authorization: Bearer`, the refresh token in the body of `/refresh`.
 */
export const sessionTokensSchema = z.object({
    access: z.string(),
    refresh: z.string(),
    /** Lifetime of `access`, so the page can renew it before it lapses. */
    accessTtlSeconds: z.number().int().positive()
});

export type SessionTokens = z.infer<typeof sessionTokensSchema>;

/**
 * A password being chosen: the one account policy, at sign-up and at change.
 * Applied on the device: the server receives a key and cannot measure the
 * password it comes from.
 */
export const passwordSchema = z.string().min(8).max(512);

export const changePasswordRequestSchema = z.object({
    /** The proof of the current password. */
    current: passwordProofSchema,
    /** The auth key of the new password. The same as the current one is a `validation`. */
    newAuthKey: authKeySchema,
    /**
     * For an account with password encryption on: the session key of the
     * current password, which opens the data key, and what re-wraps it: the
     * salt the device drew for the new password, the session key that salt
     * gives, and every wrapped client key under the new password, with the
     * account's identity when it has one. A missing client key or identity is
     * a `conflict`: re-read and retry.
     */
    sessionKey: sessionKeySchema.optional(),
    kdfSalt: kdfSaltSchema.optional(),
    newSessionKey: sessionKeySchema.optional(),
    clientKeys: z.array(rewrappedKeySchema).max(64).optional(),
    identity: rewrappedIdentitySchema.optional()
});

export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

export const changePasswordResponseSchema = z.object({
    changed: z.literal(true),
    /** The renewed tokens of a federated session. */
    tokens: sessionTokensSchema.optional()
});

export type ChangePasswordResponse = z.infer<typeof changePasswordResponseSchema>;

/**
 * What may stand between a correct password and a session, in this order: a
 * code mailed to a browser the account does not know, the authenticator app,
 * a code texted to that browser.
 */
export const loginStepSchema = z.enum(['email', 'totp', 'sms']);

export type LoginStep = z.infer<typeof loginStepSchema>;

/** A login waiting for the code of `step`. */
export const loginPendingSchema = z.object({
    status: z.literal('pending'),
    step: loginStepSchema,
    /** Where the code went, masked (`g•••@gmail.com`, `•• •• •• 12 34`). */
    to: z.string().optional(),
    /** The challenge, for a federated origin (no cookie holds it there). */
    challenge: z.string().optional()
});

export type LoginPending = z.infer<typeof loginPendingSchema>;

/**
 * The auth flow returns the authenticated user and its workspaces in one shot.
 * Tokens are delivered as HttpOnly cookies, never in the JSON body, except to a
 * federated origin (`tokens`, see {@link sessionTokensSchema}).
 *
 * A login may first reply `pending`: each code posted to `/login/verify` moves
 * to the next step, until the session opens (`signedIn`).
 */
export const loginResponseSchema = z.discriminatedUnion('status', [
    sessionBundleSchema.extend({
        status: z.literal('signedIn'),
        tokens: sessionTokensSchema.optional(),
        /** A federated page's new trusted-browser token, when it asked to be trusted. */
        trustToken: z.string().optional()
    }),
    loginPendingSchema
]);

export type LoginResponse = z.infer<typeof loginResponseSchema>;

/** `POST /api/auth/login/verify`: the code of the current step. */
export const loginVerifyRequestSchema = z.object({
    /** Six digits, or a recovery code on the `totp` step. */
    code: z.string().min(6).max(24),
    /** Trust this browser: its next logins skip the mailed and texted codes. */
    trust: z.boolean().optional(),
    /** The challenge handed by `/login`, from a federated origin. */
    challenge: z.string().max(2048).optional()
});

export type LoginVerifyRequest = z.infer<typeof loginVerifyRequestSchema>;

/** `POST /api/auth/login/resend` and `/login/cancel`: only a federated origin names its challenge. */
export const loginChallengeRequestSchema = z.object({ challenge: z.string().max(2048).optional() });

export type LoginChallengeRequest = z.infer<typeof loginChallengeRequestSchema>;

/** Body of `/refresh` and `/logout` from a federated origin; a same-origin page sends none. */
export const refreshRequestSchema = z.object({ refreshToken: z.string().max(2048) });

export type RefreshRequest = z.infer<typeof refreshRequestSchema>;

export const refreshResponseSchema = sessionBundleSchema.extend({
    tokens: sessionTokensSchema.optional()
});

export type RefreshResponse = z.infer<typeof refreshResponseSchema>;

/**
 * `POST /api/auth/ws-ticket`: what a federated page opens the socket with
 * (`/ws?ticket=`), a browser being unable to set a header on a WebSocket.
 * Seconds-lived and single-use.
 */
export const wsTicketResponseSchema = z.object({ ticket: z.string() });

export type WsTicketResponse = z.infer<typeof wsTicketResponseSchema>;

export const meResponseSchema = sessionBundleSchema;

export type MeResponse = z.infer<typeof meResponseSchema>;

/**
 * Self-service sign-up, in three steps: ask (`/signup`), open the mailed link
 * (`/signup/verify`), choose a password (`/signup/complete`). No account exists
 * before the last one.
 */
export const signupAvailabilitySchema = z.object({
    /** Can an account be self-created here: the server allows it, or no account exists yet. */
    open: z.boolean(),
    /**
     * The marketing site of this DevEye (`SITE_URL`), where its legal pages
     * live. `null` on a self-hosted instance without one: no terms to accept.
     */
    siteUrl: z.string().url().nullable()
});

export type SignupAvailability = z.infer<typeof signupAvailabilitySchema>;

export const signupStartRequestSchema = z.object({
    username: usernameSchema,
    email: z.string().email().max(320),
    /** Opaque hint carried to the first session (`signupPlan`), for whoever sent the visitor. */
    plan: z
        .string()
        .regex(/^[a-z0-9_-]{1,64}$/)
        .optional(),
    /** The terms of use and privacy policy were accepted. Required when the server has a `siteUrl`. */
    termsAccepted: z.boolean()
});

export type SignupStartRequest = z.infer<typeof signupStartRequestSchema>;

export const signupStartResponseSchema = z.object({
    /** Lets the asking tab follow the request (`X-Signup-Watch`). It is NOT the mailed token. */
    watchToken: z.string()
});

export type SignupStartResponse = z.infer<typeof signupStartResponseSchema>;

export const signupStatusSchema = z.object({
    /** `opened`: the mailed link was followed. An unknown watch token reads `pending`. */
    state: z.enum(['pending', 'opened', 'done', 'expired'])
});

export type SignupStatus = z.infer<typeof signupStatusSchema>;

export const signupVerifyRequestSchema = z.object({ token: z.string().min(1).max(128) });

export type SignupVerifyRequest = z.infer<typeof signupVerifyRequestSchema>;

export const signupVerifyResponseSchema = z.object({ username: z.string(), email: z.string() });

export type SignupVerifyResponse = z.infer<typeof signupVerifyResponseSchema>;

export const signupCompleteRequestSchema = z.object({
    token: z.string().min(1).max(128),
    authKey: authKeySchema
});

export type SignupCompleteRequest = z.infer<typeof signupCompleteRequestSchema>;

export const signupCompleteResponseSchema = sessionBundleSchema.extend({
    /** The `plan` hint given at the first step, delivered once. */
    signupPlan: z.string().nullable()
});

export type SignupCompleteResponse = z.infer<typeof signupCompleteResponseSchema>;

/**
 * Forgotten password, in three steps: ask with the account's email
 * (`/password-reset`), open the mailed link (`/password-reset/verify`), choose
 * a new password (`/password-reset/complete`). The first step answers the same
 * whether the address has an account or not. No session is opened at the end:
 * the person signs in again, second factors included.
 */
export const passwordResetStartRequestSchema = z.object({ email: z.string().email().max(320) });

export type PasswordResetStartRequest = z.infer<typeof passwordResetStartRequestSchema>;

export const passwordResetVerifyRequestSchema = z.object({ token: z.string().min(1).max(128) });

export type PasswordResetVerifyRequest = z.infer<typeof passwordResetVerifyRequestSchema>;

export const passwordResetVerifyResponseSchema = z.object({
    username: z.string(),
    /**
     * The account's data is encrypted under its password: the recovery code
     * chosen at activation must come with the new password, or that data
     * would be lost.
     */
    recoveryRequired: z.boolean(),
    /**
     * How the device stretches that recovery code, and the client keys that
     * have a copy under it, for it to re-wrap them under the new password.
     * `legacy`: a code the server drew, which only it can stretch; the page
     * sends the code itself, and no client key survives. `null` when none is
     * required.
     */
    recovery: secrecyKdfSchema.nullable(),
    /** The owner the wraps are bound to. */
    userId: z.number().int().positive(),
    clientKeys: z.array(recoveryCopySchema),
    /** The copy of the account's identity under that code, `null` when it has none. */
    identity: identityRecoveryCopySchema.nullable()
});

export type PasswordResetVerifyResponse = z.infer<typeof passwordResetVerifyResponseSchema>;

export const passwordResetCompleteRequestSchema = z.object({
    token: z.string().min(1).max(128),
    /** The auth key of the new password. */
    authKey: authKeySchema,
    /**
     * When `recoveryRequired`: the proof of the recovery code. Its session key
     * as the device derived it (`recovery.scheme === 'session'`), or the code
     * itself for a `legacy` one.
     */
    recoverySessionKey: sessionKeySchema.optional(),
    recoveryCode: z.string().max(64).optional(),
    /** When `recoveryRequired`: the salt the device drew for the new password, and the session key it gives. */
    kdfSalt: kdfSaltSchema.optional(),
    sessionKey: sessionKeySchema.optional(),
    /** The new recovery code the device drew to replace the one that just served. */
    newRecovery: recoveryMaterialSchema.optional(),
    /** Every client key that had a recovery copy, under the new password and the new code. */
    clientKeys: z.array(restoredKeySchema).max(64).optional(),
    /** The account's identity, when it had a recovery copy: the same. */
    identity: restoredIdentitySchema.optional()
});

export type PasswordResetCompleteRequest = z.infer<typeof passwordResetCompleteRequestSchema>;

export const passwordResetCompleteResponseSchema = z.object({ username: z.string() });

export type PasswordResetCompleteResponse = z.infer<typeof passwordResetCompleteResponseSchema>;
