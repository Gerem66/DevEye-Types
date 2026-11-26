import { z } from 'zod';

/** An auth key: 32 bytes, base64url. What a device derives from the password and proves it with. */
export const authKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/**
 * The proof of the account password, asked again for a gesture a stolen
 * session must not make alone. `authKey` is the form: the password stays on
 * the device. `password` is taken only from an account still on the password
 * scheme (it has not signed in since devices derive that key), which the
 * server moves to the key scheme while it holds it. A proof in the form the
 * account does not take is refused `conflict` with `details: { authScheme }`,
 * before any attempt is counted: the device retries once in the other form.
 */
export const passwordProofSchema = z.union([
    z.strictObject({ authKey: authKeySchema }),
    z.strictObject({ password: z.string().min(1).max(512) })
]);

export type PasswordProof = z.infer<typeof passwordProofSchema>;
