import { randomUUID } from 'node:crypto';

import { sealedKid } from '../crypto/seal';
import {
    FeatureError,
    type MovableCell,
    type SdkCipher,
    type SdkQueryable,
    type SdkServerKeys
} from './server';

/**
 * Copying an item to another workspace, of this DevEye or of another one.
 *
 * You DESCRIBE your item as a tree of tables; the engine below does the rest,
 * once, for every feature: reading the rows, opening the encrypted cells,
 * writing them elsewhere under new ids and another key. A copy between two
 * DevEye instances is the same two halves with the user's browser in between:
 * `exportItemTree` runs on the source server, `importItemTree` on the
 * destination, and the two servers never talk to each other.
 *
 * What travels is PLAINTEXT, by design: the destination seals it under its own
 * key, which the source does not know. It only ever exists in the memory of the
 * two servers and of the browser that carries it.
 *
 * The one exception is an item of the browser tier (`tier.client`): its cells
 * leave the source as they are stored, sealed, since the server cannot open
 * them. The browser opens them on the way and seals them again for where the
 * copy lands, and the destination stores what it receives.
 */

/**
 * A column holding the keyed digest (`keys.ref`) of a value the row keeps
 * encrypted: what makes a name unique, or lets rows be grouped, without
 * decrypting anything. Declared once, it is computed by the engine wherever a
 * row changes place: a copy lands with digests of its own, a move recomputes
 * the ones bound to the workspace, and {@link rekeyTreeDigests} rewrites them
 * all. Your handlers compute the same value with {@link itemDigest}.
 */
export interface ItemTreeDigest {
    /** The column that holds the digest. */
    column: string;
    /** The `purpose` given to `keys.ref`: one per column. */
    purpose: string;
    /**
     * What the value is unique within: the workspace the item lives in, or the
     * item itself (its root id) for its child rows. A root-table digest is
     * always `'workspace'`.
     */
    within: 'workspace' | 'item';
    /** The sealed column the value is read from. */
    from: string;
    /**
     * The value to digest, out of the clear text of `from`, normalized the way
     * two spellings must collide. `null` leaves the column NULL. `row` is the
     * row the cell belongs to, for what a plain column adds to the value (the
     * store an identifier belongs to): read nothing sealed from it, a sealed
     * column is clear text in a copy and ciphertext everywhere else.
     */
    of(plain: string, row: Readonly<Record<string, unknown>>): string | null;
}

/** Where a digest is computed: see {@link ItemTreeDigest.within}. */
export interface ItemDigestPlace {
    workspaceId: number;
    itemId: string | number;
}

/** The handle the digest functions need: `ctx.keys` or `deps.keys` fits. */
export type ItemDigestKeys = Pick<SdkServerKeys, 'ref'>;

/** The digest of an already extracted value, as the engine computes it. */
export function itemDigest(
    keys: ItemDigestKeys,
    digest: Pick<ItemTreeDigest, 'purpose' | 'within'>,
    at: ItemDigestPlace,
    value: string
): string {
    return keys.ref(
        digest.purpose,
        digest.within === 'workspace' ? at.workspaceId : at.itemId,
        value
    );
}

/** One table of an item's tree, see {@link ItemTree}. */
export interface ItemTreeTable {
    table: string;
    /**
     * Primary key. Never copied: the destination gives the row a new one.
     * Absent on a pure link table (two references and nothing else), which
     * nothing points at and which holds no sealed column.
     */
    idColumn?: string;
    /** `'auto'` (default): AUTO_INCREMENT. `'uuid'`: the engine draws a fresh UUID. */
    idKind?: 'auto' | 'uuid';
    /** Column tying the row to the item. On the root table, the same as `idColumn`. */
    ownerColumn: string;
    /**
     * For a row hanging off the item INDIRECTLY: a SQL subquery selecting the
     * `ownerColumn` values that belong to it, taking the item's id as its only
     * `?`. Interpolated into the query, so a literal written in your module,
     * exactly like `table`. Never build it from input.
     */
    ownerScope?: string;
    /**
     * Columns of encrypted text: opened with the source key, sealed again with
     * the destination's.
     *
     * ⚠️ Held BY HAND: an encrypted column left out is copied as a blob no key
     * of the destination can open, and moved under the old key, where it becomes
     * unreadable. Nothing can detect it, one encrypted blob being
     * indistinguishable from another. Revisit it whenever you add one.
     */
    sealed?: readonly string[];
    /**
     * Sealed columns that hold a secret among other data: the copy carries
     * what this returns instead of the clear text (a mail account's servers,
     * without its password), and the copy arrives to be reconnected. A secret
     * held in a column of its own belongs in `omit`. A copy goes through the
     * browser of whoever makes it, who may only read the item: no password or
     * token ever travels.
     */
    redact?: Readonly<Record<string, (plain: string) => string>>;
    /**
     * Columns pointing at a row of a table of this tree (this one included),
     * by that table's name: rewritten to the ids the destination handed out. A
     * reference to anything OUTSIDE the tree belongs in `omit`.
     */
    refs?: Readonly<Record<string, string>>;
    /** Column holding the workspace id, rewritten to the destination's. */
    workspaceColumn?: string;
    /**
     * Column holding the account the row belongs to, rewritten to whoever makes
     * the copy: the original account may not exist where the copy lands. A user
     * reference that is only informative (an assignee) belongs in `omit`.
     */
    userColumn?: string;
    /**
     * Columns the copy leaves to their default: what means nothing elsewhere (a
     * source of the origin workspace, a folder, a sort order) and what the
     * destination must rebuild by itself (a sync state, a last error).
     */
    omit?: readonly string[];
    /**
     * Rows the destination rebuilds by itself (a cache of commits, a history of
     * checks): moved with the item, never copied.
     */
    cache?: boolean;
    /**
     * ROOT only: the column that orders your items within a workspace. The copy
     * lands at the end of the destination's list, whatever rank it had at home.
     * Needs `workspaceColumn`.
     */
    orderColumn?: string;
    /**
     * The column that makes a row unique within a workspace (the digest of an
     * item's name, encryption being non-deterministic), and the sentence shown
     * when the destination already holds one. On the root, or on a child table
     * whose rows are unique across the workspace (the listing of an app on a
     * store). Needs `workspaceColumn`.
     */
    unique?: { column: string; message: string };
    /**
     * ROOT only, for a feature whose items choose their tier: the column that
     * says which key seals the whole tree, and the value it holds for each tier
     * an item can be in. Without it every item is open.
     *
     * `client` is the browser tier: the columns you declared in
     * `FeatureServer.clientTier` then hold cells the server cannot open, and
     * every other sealed column stays under the open key. Their `where` must
     * select the rows this value marks.
     */
    tier?: {
        column: string;
        open: string | number;
        session?: string | number;
        client?: string | number;
    };
    /**
     * Columns holding a keyed digest of a sealed one, see {@link ItemTreeDigest}.
     * Never copied: the destination computes its own. Only for a tree the
     * server can always read: not with `tier`.
     */
    digests?: readonly ItemTreeDigest[];
}

/**
 * Which key seals an item: `'open'`, the workspace's, that the server can
 * always use, `'session'`, the one the caller's session unlocks (see
 * `StorageEncryption`), or `'client'`, the browser's (see `FeatureClientTier`).
 */
export type ItemTier = 'open' | 'session' | 'client';

/** Whether a column of a tree holds browser-tier cells: asked for an item of the `client` tier only. */
export type ItemTreeCells = (table: string, column: string) => boolean;

/**
 * An item as a tree of tables: the root first, then every table BEFORE the ones
 * that reference it. The single hand-held description of what an item is made
 * of, for the two gestures that need it: `copy` reads it whole, and `move`
 * derives its cells from it ({@link movableCellsOf}).
 */
export type ItemTree = readonly ItemTreeTable[];

/** The cells a `move` re-seals: every sealed column of the tree, caches included. */
export function movableCellsOf(tree: ItemTree): MovableCell[] {
    return tree.flatMap((t) =>
        (t.sealed ?? []).map((column) => ({
            table: t.table,
            // `itemTreeProblem` refuse une table scellée sans identifiant.
            idColumn: t.idColumn ?? '',
            ownerColumn: t.ownerColumn,
            column,
            ...(t.ownerScope ? { ownerScope: t.ownerScope } : {})
        }))
    );
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Why a tree cannot be used, or `null`. The host checks it at boot: every name
 * in it ends up interpolated into SQL, and a table listed before the one it
 * references would be written before the id it needs exists.
 */
export function itemTreeProblem(tree: ItemTree): string | null {
    const [root] = tree;
    if (!root) return 'the tree is empty';
    if (root.ownerColumn !== root.idColumn) {
        return `${root.table}: the root owns itself, ownerColumn must be idColumn`;
    }
    if (root.cache || root.ownerScope) {
        return `${root.table}: the root is neither a cache nor scoped`;
    }
    const seen = new Set<string>();
    for (const t of tree) {
        const names = [
            t.table,
            ...(t.idColumn ? [t.idColumn] : []),
            t.ownerColumn,
            ...(t.workspaceColumn ? [t.workspaceColumn] : []),
            ...(t.userColumn ? [t.userColumn] : []),
            ...(t.orderColumn ? [t.orderColumn] : []),
            ...(t.unique ? [t.unique.column] : []),
            ...(t.tier ? [t.tier.column] : []),
            ...(t.sealed ?? []),
            ...(t.omit ?? []),
            ...Object.keys(t.refs ?? {}),
            ...(t.digests ?? []).map((d) => d.column)
        ];
        const bad = names.find((n) => !IDENTIFIER.test(n));
        if (bad !== undefined) return `${t.table}: "${bad}" is not a plain SQL identifier`;
        if (seen.has(t.table)) return `${t.table}: listed twice`;
        const unsealed = Object.keys(t.redact ?? {}).find(
            (column) => !(t.sealed ?? []).includes(column)
        );
        if (unsealed !== undefined) {
            return `${t.table}.${unsealed}: only a sealed column is redacted`;
        }
        if (t.tier && t !== root) return `${t.table}: only the root chooses the tier`;
        if (t.tier && t.tier.session === undefined && t.tier.client === undefined) {
            return `${t.table}: a tier column names a session or a client value`;
        }
        if (t.orderColumn && (t !== root || !t.workspaceColumn)) {
            return `${t.table}: orderColumn is for a root that names its workspaceColumn`;
        }
        if (t.unique && !t.workspaceColumn) {
            return `${t.table}: unique is for a table that names its workspaceColumn`;
        }
        if (
            !t.idColumn &&
            (t === root ||
                (t.sealed ?? []).length > 0 ||
                Object.values(t.refs ?? {}).includes(t.table))
        ) {
            return `${t.table}: only a pure link table goes without idColumn`;
        }
        for (const digest of t.digests ?? []) {
            const at = `${t.table}.${digest.column}`;
            if (root.tier || !root.workspaceColumn) {
                return `${at}: digests need a root that names its workspaceColumn and has no tier`;
            }
            if (!t.idColumn) return `${at}: a table with digests needs an idColumn`;
            if (!(t.sealed ?? []).includes(digest.from)) {
                return `${at}: digested from ${digest.from}, which is not a sealed column`;
            }
            if (!t.cache && (t.omit ?? []).includes(digest.from)) {
                return `${at}: digested from ${digest.from}, which a copy does not carry`;
            }
            if (
                (t.sealed ?? []).includes(digest.column) ||
                (t.omit ?? []).includes(digest.column)
            ) {
                return `${at}: a digest column is neither sealed nor omitted`;
            }
            if (t === root && digest.within !== 'workspace') {
                return `${at}: a digest of the root is unique within the workspace`;
            }
            if (t.unique?.column === digest.column && digest.within !== 'workspace') {
                return `${at}: a unique digest is computed within the workspace`;
            }
        }
        for (const [column, target] of Object.entries(t.refs ?? {})) {
            if (target !== t.table && !seen.has(target)) {
                return `${t.table}.${column}: references ${target}, which must be listed before it`;
            }
        }
        if (t.ownerScope && t.refs?.[t.ownerColumn] === undefined && !t.cache) {
            return `${t.table}: a scoped table must declare what ${t.ownerColumn} references`;
        }
        seen.add(t.table);
    }
    return null;
}

/** A row as it travels: column name to a JSON-safe value. */
export type ItemTreeRow = Record<string, unknown>;

/** The rows of an item, per table name. Sealed cells are in the clear. */
export type ItemTreeRows = Record<string, ItemTreeRow[]>;

/** How a value that JSON cannot carry travels. */
const BINARY_TAG = '$deveye:base64';

function ownerFilter(t: ItemTreeTable): string {
    return t.ownerScope ? `${t.ownerColumn} IN (${t.ownerScope})` : `${t.ownerColumn} = ?`;
}

/** The writable columns of a table, as the database knows them: generated ones are not. */
async function writableColumns(q: SdkQueryable, table: string): Promise<Set<string>> {
    const rows = await q.query<{ Field: string; Extra: string }>(`SHOW COLUMNS FROM ${table}`);
    // `DEFAULT_GENERATED` n'est qu'une valeur par défaut calculée : la colonne s'écrit.
    return new Set(
        rows.filter((r) => !/(VIRTUAL|STORED) GENERATED/i.test(r.Extra ?? '')).map((r) => r.Field)
    );
}

/** MySQL wants `YYYY-MM-DD HH:MM:SS`, not the ISO form JSON would give a `Date`. */
function toWire(value: unknown): unknown {
    if (value instanceof Date) return value.toISOString().slice(0, 19).replace('T', ' ');
    if (typeof value === 'bigint') return value.toString();
    if (value instanceof Uint8Array) return { [BINARY_TAG]: Buffer.from(value).toString('base64') };
    return value;
}

function fromWire(value: unknown): unknown {
    if (value === null || typeof value !== 'object') return value;
    const binary = (value as Record<string, unknown>)[BINARY_TAG];
    if (typeof binary === 'string') return Buffer.from(binary, 'base64');
    // A JSON column, parsed by the driver on the way out.
    return JSON.stringify(value);
}

/** The tier of an item still in the database; `null` when it is gone. */
export async function itemTierOf(
    q: SdkQueryable,
    tree: ItemTree,
    itemId: string | number
): Promise<ItemTier | null> {
    const root = tree[0];
    const rows = await q.query<Record<string, unknown>>(
        `SELECT ${root.tier ? root.tier.column : root.idColumn} AS tier FROM ${root.table} WHERE ${root.idColumn} = ?`,
        [itemId]
    );
    if (rows.length === 0) return null;
    if (!root.tier) return 'open';
    const held = String(rows[0].tier);
    if (root.tier.client !== undefined && held === String(root.tier.client)) return 'client';
    if (root.tier.session !== undefined && held === String(root.tier.session)) return 'session';
    return 'open';
}

/**
 * Reads an item out of the database, sealed cells opened with `cipher`: the
 * one of the item's tier ({@link itemTierOf}), the open one for an item of the
 * `client` tier. `cells` names the columns of such an item that the browser
 * sealed: they are returned as they are stored.
 *
 * Throws before returning anything if one cell resists: a copy missing a cell
 * would look whole, and nobody would know what it lost.
 */
export async function exportItemTree(
    q: SdkQueryable,
    tree: ItemTree,
    itemId: string | number,
    cipher: SdkCipher,
    cells?: ItemTreeCells
): Promise<ItemTreeRows> {
    const out: ItemTreeRows = {};
    for (const t of tree) {
        if (t.cache) continue;
        const columns = await writableColumns(q, t.table);
        const skipped = new Set(t.omit ?? []);
        if (t.workspaceColumn) skipped.add(t.workspaceColumn);
        if (t.userColumn) skipped.add(t.userColumn);
        if (t.orderColumn) skipped.add(t.orderColumn);
        // The destination decides the tier: it may not have the session one.
        if (t.tier) skipped.add(t.tier.column);
        // A digest is bound to where the row lives: the destination computes its own.
        for (const digest of t.digests ?? []) skipped.add(digest.column);
        const sealed = new Set(t.sealed ?? []);
        const rows = await q.query<ItemTreeRow>(
            `SELECT * FROM ${t.table} WHERE ${ownerFilter(t)}${t.idColumn ? ` ORDER BY ${t.idColumn} ASC` : ''}`,
            [itemId]
        );
        out[t.table] = [];
        for (const row of rows) {
            const copy: ItemTreeRow = {};
            for (const [column, value] of Object.entries(row)) {
                if (!columns.has(column) || skipped.has(column)) continue;
                if (sealed.has(column) && typeof value === 'string' && value !== '') {
                    if (cells?.(t.table, column)) {
                        // Still under the tier it came from: no browser could open it on the way.
                        if (sealedKid(value) === null) {
                            throw new FeatureError(
                                'conflict',
                                'Cet élément n’est pas encore chiffré par votre navigateur : déverrouillez votre session, puis recommencez.'
                            );
                        }
                        copy[column] = value;
                        continue;
                    }
                    const plain = await cipher.tryDecrypt(value);
                    if (plain === null) {
                        throw new FeatureError(
                            'internal',
                            `Une ligne de ${t.table} est illisible : copie annulée, rien n’a été écrit.`
                        );
                    }
                    copy[column] = t.redact?.[column]?.(plain) ?? plain;
                } else copy[column] = toWire(value);
            }
            out[t.table].push(copy);
        }
    }
    return out;
}

/** How many rows a bundle holds, for a progress bar or a refusal. */
export function countItemTreeRows(rows: ItemTreeRows): number {
    return Object.values(rows).reduce((n, list) => n + list.length, 0);
}

/** Where a copy lands, and as whom. */
export interface ItemTreeDestination {
    workspaceId: number;
    /** Whoever makes the copy: the account every `userColumn` is rewritten to. */
    userId: number;
    /** The cipher of `tier` in that workspace; the open one for the `client` tier. */
    cipher: SdkCipher;
    /** Defaults to `'open'`. The root's tier column says so. */
    tier?: ItemTier;
    /**
     * For the `client` tier: the columns that arrive sealed by the browser,
     * and what refuses one that is not a cell under the current key of the
     * destination (`ctx.clientTier.assertFresh`). They are stored as they came.
     */
    cells?: { has: ItemTreeCells; assertFresh(blob: string): Promise<void> };
    /** Required as soon as the tree declares `digests`: they are computed here. */
    keys?: ItemDigestKeys;
}

/**
 * Writes an item into `into.workspaceId`, sealed cells under `into.cipher`, and
 * returns the id of its new root row. `q` MUST be transactional: a tree written
 * halfway is an item that opens on missing pieces.
 *
 * `rows` comes from a browser, possibly from another DevEye: it is validated
 * against the tree and against the database, never trusted. Table names are
 * taken from the tree alone, column names must exist in the table, and every
 * value is bound.
 */
export async function importItemTree(
    q: SdkQueryable,
    tree: ItemTree,
    rows: ItemTreeRows,
    into: ItemTreeDestination
): Promise<string> {
    const { workspaceId: toWorkspaceId, cipher, tier = 'open' } = into;
    const copied = tree.filter((t) => !t.cache);
    const known = new Set(copied.map((t) => t.table));
    for (const table of Object.keys(rows)) {
        if (!known.has(table)) {
            throw new FeatureError('validation', `Table inattendue dans la copie : ${table}.`);
        }
    }
    const root = copied[0];
    if (!root || (rows[root.table] ?? []).length !== 1) {
        throw new FeatureError('validation', 'La copie doit porter exactement un élément.');
    }

    /** Old id to new id, per table. */
    const ids = new Map<string, Map<string, string | number>>();
    /** A row pointing at its own table: set once every row of that table has its new id. */
    const selfRefs: { t: ItemTreeTable; newId: string | number; column: string; oldRef: string }[] =
        [];
    const rootOldId = String(rows[root.table][0][root.idColumn!]);

    if (!into.keys && copied.some((t) => (t.digests ?? []).length > 0)) {
        throw new Error('importItemTree: the tree declares digests, the destination needs `keys`');
    }

    for (const t of copied) {
        const columns = await writableColumns(q, t.table);
        const sealed = new Set(t.sealed ?? []);
        const refs = t.refs ?? {};
        const digested = new Set((t.digests ?? []).map((d) => d.column));
        const mine = new Map<string, string | number>();
        ids.set(t.table, mine);

        for (const row of rows[t.table] ?? []) {
            const values: ItemTreeRow = {};
            const pending: { column: string; oldRef: string }[] = [];
            for (const [column, raw] of Object.entries(row)) {
                if (column === t.idColumn) continue;
                if (
                    !columns.has(column) ||
                    column === t.workspaceColumn ||
                    column === t.userColumn ||
                    column === t.orderColumn ||
                    column === t.tier?.column ||
                    // Computed here: one that travelled was computed for another place.
                    digested.has(column) ||
                    (t.omit ?? []).includes(column)
                ) {
                    throw new FeatureError(
                        'validation',
                        `Colonne inattendue dans la copie : ${t.table}.${column}.`
                    );
                }
                const target = refs[column];
                if (target !== undefined && raw !== null) {
                    if (target === t.table) {
                        pending.push({ column, oldRef: String(raw) });
                        values[column] = null;
                        continue;
                    }
                    const mapped = ids.get(target)?.get(String(raw));
                    if (mapped === undefined) {
                        throw new FeatureError(
                            'validation',
                            `Référence orpheline dans la copie : ${t.table}.${column}.`
                        );
                    }
                    values[column] = mapped;
                } else if (sealed.has(column) && raw !== null && raw !== '') {
                    // Anything but text would land in an encrypted column unsealed.
                    if (typeof raw !== 'string') {
                        throw new FeatureError(
                            'validation',
                            `Valeur inattendue dans la copie : ${t.table}.${column}.`
                        );
                    }
                    if (into.cells?.has(t.table, column)) {
                        await into.cells.assertFresh(raw);
                        values[column] = raw;
                    } else values[column] = await cipher.encrypt(raw);
                } else values[column] = fromWire(raw);
            }
            if (t.workspaceColumn) values[t.workspaceColumn] = toWorkspaceId;
            if (t.userColumn) values[t.userColumn] = into.userId;
            for (const digest of t.digests ?? []) {
                const plain = row[digest.from];
                let value: string | null = null;
                try {
                    value =
                        typeof plain === 'string' && plain !== '' ? digest.of(plain, row) : null;
                } catch {
                    throw new FeatureError(
                        'validation',
                        `Valeur illisible dans la copie : ${t.table}.${digest.from}.`
                    );
                }
                values[digest.column] =
                    value === null
                        ? null
                        : itemDigest(
                              into.keys!,
                              digest,
                              {
                                  workspaceId: toWorkspaceId,
                                  // The root is written first, and its own digests do not need it.
                                  itemId: ids.get(root.table)?.get(rootOldId) ?? ''
                              },
                              value
                          );
            }
            if (t.unique && t.workspaceColumn) {
                const taken = await q.query<{ n: number }>(
                    `SELECT COUNT(*) AS n FROM ${t.table} WHERE ${t.workspaceColumn} = ? AND ${t.unique.column} = ?`,
                    [toWorkspaceId, values[t.unique.column] ?? null]
                );
                if (Number(taken[0]?.n ?? 0) > 0) {
                    throw new FeatureError('conflict', t.unique.message);
                }
            }
            if (t.orderColumn && t.workspaceColumn) {
                const last = await q.query<{ next: number }>(
                    `SELECT COALESCE(MAX(${t.orderColumn}) + 1, 0) AS next FROM ${t.table} WHERE ${t.workspaceColumn} = ?`,
                    [toWorkspaceId]
                );
                values[t.orderColumn] = Number(last[0]?.next ?? 0);
            }
            if (t.tier) {
                const held = t.tier[tier];
                if (held === undefined) {
                    throw new FeatureError(
                        'validation',
                        'Cet élément ne peut pas arriver sous ce niveau de chiffrement.'
                    );
                }
                values[t.tier.column] = held;
            }
            // Whatever the row said, it hangs off the COPY: left as it came, it
            // would attach itself to the original, or to a stranger's item.
            if (t !== root && refs[t.ownerColumn] === undefined) {
                values[t.ownerColumn] = ids.get(root.table)!.get(rootOldId);
            }
            if (t.idColumn && t.idKind === 'uuid') values[t.idColumn] = randomUUID();

            const names = Object.keys(values);
            const res = await q.execute(
                `INSERT INTO ${t.table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
                names.map((n) => values[n])
            );
            if (!t.idColumn) continue;
            const newId = t.idKind === 'uuid' ? (values[t.idColumn] as string) : res.insertId;
            mine.set(String(row[t.idColumn]), newId);
            for (const { column, oldRef } of pending) selfRefs.push({ t, newId, column, oldRef });
        }
    }

    for (const ref of selfRefs) {
        const mapped = ids.get(ref.t.table)?.get(ref.oldRef);
        if (mapped === undefined) {
            throw new FeatureError(
                'validation',
                `Référence orpheline dans la copie : ${ref.t.table}.${ref.column}.`
            );
        }
        await q.execute(
            `UPDATE ${ref.t.table} SET ${ref.column} = ? WHERE ${ref.t.idColumn!} = ?`,
            [mapped, ref.newId]
        );
    }

    return String(ids.get(root.table)!.get(rootOldId));
}

/** Where the digests of an item are recomputed, and with what. */
export interface ItemDigestTarget {
    /** The cipher that opens the item's cells as they are now. */
    cipher: SdkCipher;
    keys: ItemDigestKeys;
    /** The workspace the digests are computed for: the one the item lives in, or is moving to. */
    workspaceId: number;
}

/** What a digest pass did: rows rewritten, and rows whose source cell would not open. */
export interface ItemDigestPass {
    rewritten: number;
    unreadable: number;
}

/** The digest of a row that cannot hold the one its value calls for: unique, findable by nothing. */
function ownDigest(
    t: ItemTreeTable,
    digest: ItemTreeDigest,
    row: ItemTreeRow,
    at: ItemDigestPlace,
    keys: ItemDigestKeys,
    why: 'unreadable' | 'duplicate'
): string {
    return itemDigest(keys, digest, at, `\u0000${why}:${t.table}:${String(row[t.idColumn!])}`);
}

/** A unique key of the table refused the write (MySQL's `ER_DUP_ENTRY`). */
const isDuplicateKey = (error: unknown): boolean =>
    (error as { code?: unknown } | null)?.code === 'ER_DUP_ENTRY';

/**
 * What a row's digest must be, or `undefined` to leave it. A cell that does
 * not open gets a digest of the row itself: unique, findable by nothing, so
 * that no digest of another kind survives a pass.
 */
async function digestOfRow(
    t: ItemTreeTable,
    digest: ItemTreeDigest,
    row: ItemTreeRow,
    itemId: string | number,
    target: ItemDigestTarget
): Promise<{ value: string | null; unreadable: boolean }> {
    const at = { workspaceId: target.workspaceId, itemId };
    const sealed = row[digest.from];
    if (typeof sealed !== 'string' || sealed === '') return { value: null, unreadable: false };
    const plain = await target.cipher.tryDecrypt(sealed);
    let value: string | null | undefined;
    try {
        value = plain === null ? undefined : digest.of(plain, row);
    } catch {
        value = undefined;
    }
    if (value === undefined) {
        return {
            value: ownDigest(t, digest, row, at, target.keys, 'unreadable'),
            unreadable: true
        };
    }
    return {
        value: value === null ? null : itemDigest(target.keys, digest, at, value),
        unreadable: false
    };
}

/**
 * Recomputes the digests of ONE item for `target.workspaceId`, writing only
 * the rows whose digest differs: in a `move.apply`, after {@link resealCells}
 * (the cells are then under the destination's key), with the same
 * transactional `q`. A move changes the workspace and not the item: pass
 * `{ within: 'workspace' }` there, and the rows digested within the item (a
 * cache of thousands of commits) are not even read.
 */
export async function rekeyItemDigests(
    q: SdkQueryable,
    tree: ItemTree,
    itemId: string | number,
    target: ItemDigestTarget,
    only?: { within: ItemTreeDigest['within'] }
): Promise<ItemDigestPass> {
    const { rewritten, unreadable } = await rekeyRows(q, tree, itemId, target, { only });
    return { rewritten, unreadable };
}

/**
 * The pass behind {@link rekeyItemDigests}. `setAside` is for the pass that
 * takes rows as it finds them: a row whose digest a unique key refuses, because
 * an earlier row already holds it, gets a digest of its own instead of stopping
 * the pass. A move never asks for it: there, the refusal must cancel the move.
 */
async function rekeyRows(
    q: SdkQueryable,
    tree: ItemTree,
    itemId: string | number,
    target: ItemDigestTarget,
    how: { only?: { within: ItemTreeDigest['within'] }; setAside?: boolean }
): Promise<ItemDigestPass & { duplicates: number }> {
    const pass = { rewritten: 0, unreadable: 0, duplicates: 0 };
    const at = { workspaceId: target.workspaceId, itemId };
    for (const table of tree) {
        const digests = (table.digests ?? []).filter(
            (d) => !how.only || d.within === how.only.within
        );
        if (digests.length === 0) continue;
        const t = { ...table, digests };
        const rows = await q.query<ItemTreeRow>(
            `SELECT * FROM ${t.table} WHERE ${ownerFilter(t)} ORDER BY ${t.idColumn!} ASC`,
            [itemId]
        );
        const write = (digest: ItemTreeDigest, row: ItemTreeRow, value: string | null) =>
            q.execute(`UPDATE ${t.table} SET ${digest.column} = ? WHERE ${t.idColumn!} = ?`, [
                value,
                row[t.idColumn!]
            ]);
        for (const row of rows) {
            for (const digest of t.digests ?? []) {
                const { value, unreadable } = await digestOfRow(t, digest, row, itemId, target);
                if (unreadable) pass.unreadable += 1;
                const held = row[digest.column] ?? null;
                if (held === value) continue;
                try {
                    await write(digest, row, value);
                } catch (error) {
                    if (!how.setAside || !isDuplicateKey(error)) throw error;
                    pass.duplicates += 1;
                    const own = ownDigest(t, digest, row, at, target.keys, 'duplicate');
                    if (held === own) continue;
                    await write(digest, row, own);
                }
                pass.rewritten += 1;
            }
        }
    }
    return pass;
}

/**
 * Whether `target.workspaceId` already holds a row with the same `unique`
 * digest as one of this item's: what a `move.plan` answers before anything is
 * written. False for a tree that declares no `unique` digest.
 */
export async function itemDigestTaken(
    q: SdkQueryable,
    tree: ItemTree,
    itemId: string | number,
    target: ItemDigestTarget
): Promise<boolean> {
    for (const t of tree) {
        const digest = (t.digests ?? []).find((d) => d.column === t.unique?.column);
        if (!t.unique || !t.workspaceColumn || !digest) continue;
        const rows = await q.query<ItemTreeRow>(
            `SELECT * FROM ${t.table} WHERE ${ownerFilter(t)} ORDER BY ${t.idColumn!} ASC`,
            [itemId]
        );
        for (const row of rows) {
            const { value } = await digestOfRow(t, digest, row, itemId, target);
            if (value === null) continue;
            const taken = await q.query<{ n: number }>(
                `SELECT COUNT(*) AS n FROM ${t.table} WHERE ${t.workspaceColumn} = ? AND ${t.unique.column} = ?`,
                [target.workspaceId, value]
            );
            if (Number(taken[0]?.n ?? 0) > 0) return true;
        }
    }
    return false;
}

/** Items read per query by {@link rekeyTreeDigests}. */
const REKEY_BATCH = 200;

/**
 * Recomputes the digests of EVERY item of a tree, each for the workspace it
 * lives in: what a data step runs once, when a column changes the way it is
 * digested. Walks the root table by primary key and writes only what differs,
 * so a run cut short resumes where it stopped and a second run writes nothing.
 * `cipherFor` gives the open cipher of a workspace; it throws when that
 * workspace's key does not open, and the pass with it.
 *
 * Two rows the old digest told apart may call for the same new one (the old
 * key had changed between them). The first keeps it; the other is counted in
 * `duplicates` and given a digest of its own, as an unreadable one is: a
 * unique key never stops the pass, and so never the server's start.
 */
export async function rekeyTreeDigests(
    q: SdkQueryable,
    tree: ItemTree,
    how: { cipherFor(workspaceId: number): SdkCipher; keys: ItemDigestKeys }
): Promise<ItemDigestPass & { items: number; duplicates: number }> {
    const root = tree[0];
    const pass = { items: 0, rewritten: 0, unreadable: 0, duplicates: 0 };
    if (!root.workspaceColumn || !tree.some((t) => (t.digests ?? []).length > 0)) return pass;
    let after: string | number = root.idKind === 'uuid' ? '' : 0;
    for (;;) {
        const page = await q.query<{ id: string | number; workspace_id: number }>(
            `SELECT ${root.idColumn!} AS id, ${root.workspaceColumn} AS workspace_id FROM ${root.table} WHERE ${root.idColumn!} > ? ORDER BY ${root.idColumn!} ASC LIMIT ${REKEY_BATCH}`,
            [after]
        );
        for (const item of page) {
            const workspaceId = Number(item.workspace_id);
            const one = await rekeyRows(
                q,
                tree,
                item.id,
                { cipher: how.cipherFor(workspaceId), keys: how.keys, workspaceId },
                { setAside: true }
            );
            pass.items += 1;
            pass.rewritten += one.rewritten;
            pass.unreadable += one.unreadable;
            pass.duplicates += one.duplicates;
            after = item.id;
        }
        if (page.length < REKEY_BATCH) return pass;
    }
}
