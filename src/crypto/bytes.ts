/** Bytes over a plain `ArrayBuffer`: what WebCrypto takes without a cast. */
export type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export const utf8 = (text: string): Bytes => encoder.encode(text) as Bytes;

/** Throws on bytes that are not UTF-8: a blob opened under the wrong key never reads as text. */
export const fromUtf8 = (bytes: Uint8Array): string => decoder.decode(bytes);

export function concat(...parts: readonly Uint8Array[]): Bytes {
    const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}

export const toHex = (bytes: Uint8Array): string =>
    Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** null on anything but an even run of hexadecimal digits. */
export function fromHex(hex: string): Bytes | null {
    if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return null;
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
    return out;
}

/** In slices: spreading a megabyte into `String.fromCharCode` overflows the stack. */
const BINARY_SLICE = 0x8000;

export function toBase64Url(bytes: Uint8Array): string {
    let binary = '';
    for (let at = 0; at < bytes.length; at += BINARY_SLICE) {
        binary += String.fromCharCode(...bytes.subarray(at, at + BINARY_SLICE));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * null on anything but unpadded base64url in its one canonical spelling: the
 * last character of a group carries spare bits, and a decoder that ignores
 * them reads several texts as the same bytes.
 */
export function fromBase64Url(text: string): Bytes | null {
    if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < out.length; i += 1) out[i] = binary.charCodeAt(i);
    return toBase64Url(out) === text ? out : null;
}

export function toBase64(bytes: Uint8Array): string {
    let binary = '';
    for (let at = 0; at < bytes.length; at += BINARY_SLICE) {
        binary += String.fromCharCode(...bytes.subarray(at, at + BINARY_SLICE));
    }
    return btoa(binary);
}

/** null on anything but padded base64 in its one canonical spelling. */
export function fromBase64(text: string): Bytes | null {
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) return null;
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < out.length; i += 1) out[i] = binary.charCodeAt(i);
    return toBase64(out) === text ? out : null;
}

/** Compares every byte whatever the first difference: nothing to learn from the time it takes. */
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
    return diff === 0;
}
