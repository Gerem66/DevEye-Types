/**
 * Names inside the archives of a data export: the one the server streams and
 * the one the holder's browser writes beside it. Both go through here, so
 * that they unpack into one tree.
 */

/** What Windows refuses as a name, extension included: `CON`, `nul.txt`… */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
/** What a file system refuses in a name, or that would change the path. */
const FORBIDDEN = /[\p{Cc}\\/:*?"<>|]/gu;
/** A segment stays well under the 255 bytes of a Linux name, accents included. */
const MAX_SEGMENT = 120;

/** A path segment safe everywhere: forbidden characters replaced, trailing dots and spaces removed. */
export function safeSegment(raw: string): string {
    let name = raw
        .normalize('NFC')
        .replace(FORBIDDEN, '_')
        .trim()
        .replace(/[. ]+$/, '');
    if (name === '' || name === '.' || name === '..') name = '_';
    if (RESERVED.test(name)) name = `_${name}`;
    if (name.length > MAX_SEGMENT) {
        const dot = name.lastIndexOf('.');
        const ext = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : '';
        name = name.slice(0, MAX_SEGMENT - ext.length) + ext;
    }
    return name;
}

/** A safe relative path, segment by segment; nothing climbs above the root. */
export function safePath(raw: string): string {
    return raw
        .split(/[\\/]+/)
        .filter((segment) => segment !== '')
        .map(safeSegment)
        .join('/');
}

/**
 * The names already taken in an archive: a second `Notes` becomes
 * `Notes (2)`, whatever the case, which Windows and macOS ignore.
 */
export class NameBook {
    private readonly taken = new Set<string>();

    take(path: string): string {
        const safe = safePath(path);
        if (!this.taken.has(safe.toLowerCase())) {
            this.taken.add(safe.toLowerCase());
            return safe;
        }
        const slash = safe.lastIndexOf('/');
        const dir = safe.slice(0, slash + 1);
        const base = safe.slice(slash + 1);
        const dot = base.lastIndexOf('.');
        const [stem, ext] = dot > 0 ? [base.slice(0, dot), base.slice(dot)] : [base, ''];
        for (let n = 2; ; n++) {
            const candidate = `${dir}${stem} (${n})${ext}`;
            if (!this.taken.has(candidate.toLowerCase())) {
                this.taken.add(candidate.toLowerCase());
                return candidate;
            }
        }
    }
}
