import type { FeatureServer } from './server';

/**
 * The browser tier: cells your CLIENT seals and opens, with a key the server
 * does not use. Your handlers store and return them as they came. In a personal
 * workspace whose owner turned password-based encryption on, the server cannot
 * open them at all; anywhere else it keeps a copy of the key (a shared
 * workspace, an account without password encryption), and the code path stays
 * the same.
 *
 * Declare every column that holds such cells in {@link FeatureServer.clientTier}.
 * The host then does, from that declaration alone, what the server can no
 * longer do for you: it converts the cells left under the tier they came from,
 * has a device re-seal those under a key being retired, opens them in the
 * holder's data export when it holds the key, and hands them to the holder's
 * browser for the export's companion file when it does not. The export is
 * yours for a table you write yourself (`'custom'` in `accountExport.tables`):
 * its cells go to neither.
 *
 * What is too large or too scattered for declared columns (a scene, files)
 * goes under a key of its own, kept as one declared cell: `newItemKey` and
 * `openItemKey` of `@deveye/types/crypto`.
 */
export interface FeatureClientCell {
    table: string;
    column: string;
    /** The label your client passes to `cipher.seal` and `cipher.open` for this column. */
    label: string;
    /** The columns that identify a row on their own, in order. */
    key: readonly [string, ...string[]];
    /** The column holding the workspace a row lives in. Default `workspace_id`. */
    workspace?: string;
    /**
     * The tier these cells were stored under before this column moved to the
     * browser tier (what you called `ctx.cipher(...)` with): the host converts
     * the cells still under it. Leave it out for a column born in the browser
     * tier.
     */
    from?: 'server' | 'session';
    /** Only the rows this condition selects, when the table mixes tiers. A literal of your module, without `?`. */
    where?: string;
}

export interface FeatureClientTier {
    cells: readonly FeatureClientCell[];
}

/** The browser tier of the workspace a command runs in, as far as the server sees it. */
export interface SdkClientTier {
    /**
     * Call it on every cell a command receives, before storing it. Throws
     * `validation` for what is not a cell of the browser tier, and `conflict`
     * for a cell sealed under a key that is no longer the current one, or
     * that the account's recovery code does not cover yet: the device
     * re-reads its keys and seals again, which `withClientKey` does for a
     * command sent from inside it.
     */
    assertFresh(blob: string): Promise<void>;
    /**
     * The key this workspace seals new cells under: its number, `null` until a
     * device has drawn it, and whether the server keeps a copy of it. Not
     * `held` is as far as the server can tell that a cell is out of its own
     * reach: a personal workspace whose account turned password-based
     * encryption on, a shared one whose feature is sealed end to end.
     *
     * For a key of your own kept as a cell (`newItemKey`), store `kid` beside
     * it. The host re-seals the cell under a later key, not what the item key
     * sealed: a member who left, or the server while it held the key, has seen
     * that item key. Comparing the two numbers tells you when to draw a new
     * one.
     */
    current(): Promise<{ kid: number | null; held: boolean }>;
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LABEL = /^[a-z][a-zA-Z0-9-]*$/;

/**
 * What is wrong with your browser-tier cells, or `null`. Checked at boot: every
 * name ends up in SQL, and a table must be one of yours, as
 * `accountExport.tables` lists them.
 */
export function clientCellsProblem(
    server: Pick<FeatureServer, 'clientTier' | 'accountExport'>
): string | null {
    const owned = new Set(Object.keys(server.accountExport?.tables ?? {}));
    const seen = new Set<string>();
    for (const cell of server.clientTier?.cells ?? []) {
        const names = [cell.table, cell.column, ...cell.key, cell.workspace ?? 'workspace_id'];
        const bad = names.find((name) => !IDENTIFIER.test(name));
        if (bad !== undefined) return `clientTier: « ${bad} » is not an identifier`;
        if (!LABEL.test(cell.label)) return `clientTier: label « ${cell.label} »`;
        if (!owned.has(cell.table)) {
            return `clientTier: ${cell.table} is not in accountExport.tables`;
        }
        if (cell.where !== undefined && (cell.where.trim() === '' || /[?;]/.test(cell.where))) {
            return `clientTier: ${cell.table}.${cell.column}: where holds a ? or a ;`;
        }
        const name = `${cell.table}.${cell.column}`;
        if (seen.has(name)) return `clientTier: ${name} declared twice`;
        seen.add(name);
    }
    return null;
}
