import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    deviceKeyFingerprint,
    deviceKeyFromBase64,
    webCryptoProvider,
    type CryptoProvider
} from './index';
import { pureProvider } from './pure';

const PROVIDERS: readonly CryptoProvider[] = [webCryptoProvider(), pureProvider()];

/**
 * The agent prints the same fingerprints for the same keys: these vectors are
 * also in `agent/src/device_key.rs`, and both sides must change together.
 */
const VECTORS: readonly (readonly [string, string])[] = [
    ['EyxEK+AQ+9V+cmAzKKp25x/MwVA6riGTJ9FNnJmT9HI=', 'P3KT-HT88-UHH3-WK24-Q3YP'],
    ['hSDwCYkwp1R0i33ctD73Wg2/Og0mOBr066SpjqqbTmo=', '4SLQ-RSZN-3PF7-VH66-QN7G'],
    ['AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', 'WEQ4-72YN-LEQ4-87SE-8SE5']
];

describe('a device key', () => {
    for (const provider of PROVIDERS) {
        it(`has the fingerprint the agent prints, with the ${provider.kind} provider`, async () => {
            for (const [base64, fingerprint] of VECTORS) {
                const key = deviceKeyFromBase64(base64);
                assert.ok(key);
                assert.equal(await deviceKeyFingerprint(provider, key), fingerprint);
            }
        });
    }

    it('reads off a terminal: five groups of four, no 0, O, 1 or I', async () => {
        const key = deviceKeyFromBase64(VECTORS[0][0]);
        assert.ok(key);
        assert.match(
            await deviceKeyFingerprint(webCryptoProvider(), key),
            /^([A-HJ-NP-Z2-9]{4}-){4}[A-HJ-NP-Z2-9]{4}$/
        );
    });

    it('changes whole when one bit of the key does', async () => {
        const key = deviceKeyFromBase64(VECTORS[0][0]);
        assert.ok(key);
        const other = Uint8Array.from(key);
        other[31] ^= 1;
        assert.notEqual(
            await deviceKeyFingerprint(webCryptoProvider(), other),
            await deviceKeyFingerprint(webCryptoProvider(), key)
        );
    });

    it('is 32 bytes in canonical base64, and nothing else', async () => {
        assert.equal(deviceKeyFromBase64('pas une clé'), null);
        assert.equal(deviceKeyFromBase64(`${'A'.repeat(43)}`), null);
        // The last symbol carries spare bits: only one spelling of them is a key.
        assert.equal(deviceKeyFromBase64(`${'A'.repeat(42)}B=`), null);
        await assert.rejects(
            deviceKeyFingerprint(webCryptoProvider(), new Uint8Array(31)),
            RangeError
        );
    });
});
