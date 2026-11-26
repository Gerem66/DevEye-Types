import { CryptoFailure, type AesKey, type CryptoProvider } from './provider';
import { openSealed, seal } from './seal';

/**
 * The cells of the browser tier, as a feature reads and writes them. A cell is
 * bound to the feature that owns it and to what it holds there (`label`): one
 * moved to another feature, or to another column of the same one, does not
 * open. Nothing binds it to its row.
 *
 * The same code seals in a browser and on a server that holds the key.
 */

/** The keys of a tier: the one to seal under, and every one still needed to read. */
export interface CellKeys {
    current: number;
    keys: ReadonlyMap<number, AesKey>;
}

export interface CellCipher {
    /** The id of the key {@link CellCipher.seal} writes under. */
    readonly kid: number;
    seal(plain: string, label: string): Promise<string>;
    /** Throws {@link CryptoFailure} on a cell these keys do not open. */
    open(blob: string, label: string): Promise<string>;
    /** `null` for a cell these keys do not open, or for what is not a cell. */
    tryOpen(blob: string, label: string): Promise<string | null>;
}

const NAME = /^[a-z][a-zA-Z0-9-]*$/;

/** What a cell is authenticated with, beside its key id: `<feature>/<label>`. */
export function cellContext(feature: string, label: string): string {
    if (!NAME.test(feature) || !NAME.test(label)) {
        throw new CryptoFailure('malformed', `Not a cell name: ${feature}/${label}`);
    }
    return `${feature}/${label}`;
}

/** The cipher of one feature over the keys of a tier. */
export function cellCipher(provider: CryptoProvider, feature: string, keys: CellKeys): CellCipher {
    const current = keys.keys.get(keys.current);
    if (!current) {
        throw new CryptoFailure('malformed', `No data key ${keys.current} on this device`);
    }
    const open = (blob: string, label: string): Promise<string> =>
        openSealed(
            provider,
            (kid) => keys.keys.get(kid) ?? null,
            blob,
            cellContext(feature, label)
        );
    return {
        kid: keys.current,
        seal: (plain, label) =>
            seal(provider, current, keys.current, plain, cellContext(feature, label)),
        open,
        async tryOpen(blob, label) {
            try {
                return await open(blob, label);
            } catch (e) {
                if (e instanceof CryptoFailure && e.reason !== 'unsupported') return null;
                throw e;
            }
        }
    };
}
