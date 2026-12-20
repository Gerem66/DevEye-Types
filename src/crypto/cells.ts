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

/** A cell the server wants sealed under the current key. Exactly one of `plain` and `sealed` is set. */
export interface StaleCell {
    /** Opaque: handed back as it came. */
    ref: string;
    feature: string;
    label: string;
    /** Opened by the server, one last time, from the tier the cell came from. */
    plain: string | null;
    /** Sealed under a key being retired: the device opens it. */
    sealed: string | null;
}

export interface StaleCellPage {
    ticket: string;
    cells: readonly StaleCell[];
    next: string | null;
}

/** A send stays well under a frame, whatever the page that came. */
const SEND_CELLS = 200;
const SEND_CHARS = 1_500_000;

/**
 * Brings under the current key what the server lists as not being there: reads
 * page after page, seals each cell with the cipher of its feature, and writes
 * them back under the page's ticket. A cell this device does not open is left
 * as it is. Returns how many cells were sent.
 */
export async function resealStaleCells(
    cipherOf: (feature: string) => CellCipher,
    read: (after: string | undefined) => Promise<StaleCellPage>,
    write: (ticket: string, cells: { ref: string; sealed: string }[]) => Promise<unknown>
): Promise<number> {
    let sent = 0;
    let after: string | undefined;
    do {
        const page = await read(after);
        let batch: { ref: string; sealed: string }[] = [];
        let chars = 0;
        const flush = async (): Promise<void> => {
            if (batch.length === 0) return;
            await write(page.ticket, batch);
            sent += batch.length;
            batch = [];
            chars = 0;
        };
        for (const cell of page.cells) {
            const cipher = cipherOf(cell.feature);
            const plain =
                cell.plain ?? (cell.sealed ? await cipher.tryOpen(cell.sealed, cell.label) : null);
            if (plain === null) continue;
            const sealed = await cipher.seal(plain, cell.label);
            if (batch.length >= SEND_CELLS || chars + sealed.length > SEND_CHARS) await flush();
            batch.push({ ref: cell.ref, sealed });
            chars += sealed.length;
        }
        await flush();
        after = page.next ?? undefined;
    } while (after !== undefined);
    return sent;
}
