import { concat, utf8, type Bytes } from './bytes';
import {
    assertLength,
    CryptoFailure,
    GCM_IV_BYTES,
    GCM_TAG_BYTES,
    X25519_BYTES,
    type AesKey,
    type CryptoProvider
} from './provider';

/**
 * The encrypted channel between a browser and a device's agent, relayed by a
 * server that cannot read it. `Noise_NK_25519_AESGCM_SHA256`: the browser
 * opens, the device answers with its key (the one `deviceKeyFingerprint`
 * shows), and what follows travels as numbered AES-256-GCM frames.
 *
 * What it gives: the relay reads neither the frames nor the payloads of the
 * two handshake messages, and cannot alter, reorder, replay or cut them short
 * unnoticed. What it does not: the opening payload has no forward secrecy (the
 * device key alone opens it), and nothing here says who the browser is. The
 * agent learns that from the signed order that carries the opening message.
 *
 * The agent speaks the same bytes (`agent/src/channel.rs`); the vectors in
 * `agent/testdata/channel_vectors.json` hold both sides to them.
 */

const PROTOCOL = utf8('Noise_NK_25519_AESGCM_SHA256');
const LABEL = utf8('deveye-chan/1');
const HASH_BYTES = 32;
const EMPTY: Bytes = new Uint8Array(0);

/** A field with its length before it: no two lists of fields read as the same bytes. */
function field(bytes: Uint8Array): Bytes {
    const out = new Uint8Array(4 + bytes.length);
    new DataView(out.buffer).setUint32(0, bytes.length);
    out.set(bytes, 4);
    return out;
}

/**
 * The fields of a request that travel in clear, as the handshake binds them:
 * each as text with its length before it, in the order its kind fixes. Both
 * ends build it from the values they act on, so a relay that hands the device
 * other values than the browser sent makes the handshake fail.
 */
export function channelClear(fields: readonly string[]): Bytes {
    return concat(...fields.map((value) => field(utf8(value))));
}

/**
 * What both ends bind the handshake to: the device, the channel, the kind of
 * request (the order that opens it) and its fields that travel in clear
 * (`channelClear`). A relay that rewrites any of it makes the handshake fail.
 */
export function channelPrologue(parts: {
    deviceId: string;
    channelId: string;
    kind: string;
    clear: Uint8Array;
}): Bytes {
    return concat(
        LABEL,
        field(utf8(parts.deviceId)),
        field(utf8(parts.channelId)),
        field(utf8(parts.kind)),
        field(parts.clear)
    );
}

/** AES-GCM as Noise numbers it: four zero bytes, then the counter, big-endian. */
function nonceOf(counter: number): Bytes {
    const nonce = new Uint8Array(GCM_IV_BYTES);
    new DataView(nonce.buffer).setBigUint64(4, BigInt(counter));
    return nonce;
}

/** Noise's HKDF: two outputs chained by HMAC-SHA256 under the chaining key. */
async function hkdf2(
    provider: CryptoProvider,
    chainingKey: Bytes,
    ikm: Bytes
): Promise<[Bytes, Bytes]> {
    const temp = await provider.hmacSha256(chainingKey, ikm);
    const first = await provider.hmacSha256(temp, Uint8Array.of(1));
    const second = await provider.hmacSha256(temp, concat(first, Uint8Array.of(2)));
    temp.fill(0);
    return [first, second];
}

/** Noise's symmetric state: the hash of everything said so far, and the key the next payload is sealed under. */
class Symmetric {
    private key: AesKey | null = null;
    private nonce = 0;

    private constructor(
        private readonly provider: CryptoProvider,
        private h: Bytes,
        private ck: Bytes
    ) {}

    static async start(provider: CryptoProvider, prologue: Uint8Array): Promise<Symmetric> {
        // The protocol name is shorter than a hash: it is the first one, padded with zeros.
        const h: Bytes = new Uint8Array(HASH_BYTES);
        h.set(PROTOCOL);
        const state = new Symmetric(provider, h, h.slice());
        await state.mixHash(prologue);
        return state;
    }

    get hash(): Bytes {
        return this.h;
    }

    async mixHash(data: Uint8Array): Promise<void> {
        this.h = await this.provider.sha256(concat(this.h, data));
    }

    async mixKey(ikm: Bytes): Promise<void> {
        const [ck, key] = await hkdf2(this.provider, this.ck, ikm);
        this.ck = ck;
        this.key = await this.provider.importAesKey(key);
        this.nonce = 0;
    }

    private keyed(): AesKey {
        if (this.key === null) throw new CryptoFailure('malformed', 'No key was agreed yet');
        return this.key;
    }

    async encryptAndHash(plain: Bytes): Promise<Bytes> {
        const sealed = await this.provider.aesGcmEncrypt(
            this.keyed(),
            nonceOf(this.nonce++),
            plain,
            this.h
        );
        await this.mixHash(sealed);
        return sealed;
    }

    async decryptAndHash(sealed: Bytes): Promise<Bytes> {
        const plain = await this.provider.aesGcmDecrypt(
            this.keyed(),
            nonceOf(this.nonce++),
            sealed,
            this.h
        );
        await this.mixHash(sealed);
        return plain;
    }

    /** The two transport keys: what the browser sends under, then what the device sends under. */
    split(): Promise<[Bytes, Bytes]> {
        return hkdf2(this.provider, this.ck, EMPTY);
    }
}

/** A handshake message: an ephemeral key, then a sealed payload. */
function parts(message: Uint8Array): { ephemeral: Bytes; sealed: Bytes } {
    if (message.length < X25519_BYTES + GCM_TAG_BYTES) {
        throw new CryptoFailure(
            'malformed',
            'A handshake message is an ephemeral key and a sealed payload'
        );
    }
    return { ephemeral: message.slice(0, X25519_BYTES), sealed: message.slice(X25519_BYTES) };
}

async function ephemeralPair(
    provider: CryptoProvider,
    fixed: Uint8Array | undefined
): Promise<{ privateKey: Bytes; publicKey: Bytes }> {
    if (fixed === undefined) return provider.x25519KeyPair();
    const privateKey = Uint8Array.from(fixed);
    return { privateKey, publicKey: await provider.x25519PublicKey(privateKey) };
}

/** One frame of a channel, as it travels. */
export interface ChannelFrame {
    /** Its rank in its direction, from 0: in clear, and checked on arrival. */
    seq: number;
    /** The last frame of its direction: without one, what arrived was cut short. */
    last: boolean;
    sealed: Bytes;
}

export interface Channel {
    /** The hash of the whole handshake: equal on both ends, and known to them alone. */
    readonly binding: Bytes;
    /** The other end sent its last frame. */
    readonly ended: boolean;
    /** Seals the next frame of this direction. `last` closes it: nothing is sealed after. */
    seal(plain: Uint8Array, last?: boolean): Promise<ChannelFrame>;
    /**
     * Opens the next frame of the other direction. Throws `tampered` on a
     * frame that is missing, out of turn or altered, and that direction is
     * then dead: every later frame is refused.
     */
    open(frame: ChannelFrame): Promise<Bytes>;
}

interface Direction {
    key: AesKey;
    next: number;
    closed: boolean;
    /** Frames are sealed and opened one at a time, in the order they were asked for. */
    turn: Promise<unknown>;
}

const flag = (last: boolean): Bytes => Uint8Array.of(last ? 1 : 0);

async function channelOf(
    provider: CryptoProvider,
    binding: Bytes,
    sendKey: Bytes,
    receiveKey: Bytes
): Promise<Channel> {
    const direction = async (key: Bytes): Promise<Direction> => ({
        key: await provider.importAesKey(key),
        next: 0,
        closed: false,
        turn: Promise.resolve()
    });
    const out = await direction(sendKey);
    const into = await direction(receiveKey);
    let ended = false;

    function inTurn<T>(of: Direction, run: () => Promise<T>): Promise<T> {
        const result = of.turn.then(run, run);
        of.turn = result.catch(() => undefined);
        return result;
    }

    return {
        binding,
        get ended() {
            return ended;
        },
        seal: (plain, last = false) =>
            inTurn(out, async () => {
                if (out.closed) {
                    throw new CryptoFailure('malformed', 'This direction of the channel is closed');
                }
                // Past it, a JavaScript number no longer counts frames one by one.
                if (out.next > Number.MAX_SAFE_INTEGER) {
                    throw new CryptoFailure('malformed', 'Too many frames');
                }
                const seq = out.next++;
                out.closed = last;
                const sealed = await provider.aesGcmEncrypt(
                    out.key,
                    nonceOf(seq),
                    Uint8Array.from(plain),
                    flag(last)
                );
                return { seq, last, sealed };
            }),
        open: (frame) =>
            inTurn(into, async () => {
                if (into.closed) {
                    throw new CryptoFailure('tampered', 'This direction of the channel is closed');
                }
                // Dead unless this frame proves itself.
                into.closed = true;
                if (frame.seq !== into.next) {
                    throw new CryptoFailure('tampered', 'A frame is missing or out of turn');
                }
                const plain = await provider.aesGcmDecrypt(
                    into.key,
                    nonceOf(frame.seq),
                    frame.sealed,
                    flag(frame.last)
                );
                into.next += 1;
                into.closed = frame.last;
                ended = frame.last;
                return plain;
            })
    };
}

export interface ChannelOpening {
    /** What travels to the device: the browser's ephemeral key and its sealed payload. */
    message: Bytes;
    /**
     * Reads the device's answer, once. Throws `tampered` when it does not come
     * from the device this was opened for, or was opened over other fields.
     */
    finish(answer: Uint8Array): Promise<{ payload: Bytes; channel: Channel }>;
}

/**
 * The browser's side. `deviceKey` is the device's public key, the one whose
 * fingerprint was compared. `ephemeral` fixes the ephemeral private key: for
 * test vectors only.
 */
export async function openChannel(
    provider: CryptoProvider,
    input: {
        deviceKey: Uint8Array;
        prologue: Uint8Array;
        payload?: Uint8Array;
        ephemeral?: Uint8Array;
    }
): Promise<ChannelOpening> {
    assertLength(input.deviceKey, X25519_BYTES, 'A device key');
    const deviceKey = Uint8Array.from(input.deviceKey);
    const state = await Symmetric.start(provider, input.prologue);
    await state.mixHash(deviceKey);
    const own = await ephemeralPair(provider, input.ephemeral);
    await state.mixHash(own.publicKey);
    await state.mixKey(await provider.x25519Shared(own.privateKey, deviceKey));
    const message = concat(
        own.publicKey,
        await state.encryptAndHash(Uint8Array.from(input.payload ?? EMPTY))
    );
    let answered = false;
    return {
        message,
        async finish(answer) {
            if (answered) throw new CryptoFailure('malformed', 'This opening was already answered');
            answered = true;
            const theirs = parts(answer);
            await state.mixHash(theirs.ephemeral);
            await state.mixKey(await provider.x25519Shared(own.privateKey, theirs.ephemeral));
            own.privateKey.fill(0);
            const payload = await state.decryptAndHash(theirs.sealed);
            const [toDevice, fromDevice] = await state.split();
            return {
                payload,
                channel: await channelOf(provider, state.hash, toDevice, fromDevice)
            };
        }
    };
}

export interface ChannelAnswering {
    /** What the opening message carried. */
    payload: Bytes;
    /** Answers, once. `ephemeral` fixes the ephemeral private key: for test vectors only. */
    accept(
        reply?: Uint8Array,
        ephemeral?: Uint8Array
    ): Promise<{ message: Bytes; channel: Channel }>;
}

/**
 * The device's side, as the agent plays it. Here for whatever stands in for an
 * agent: a test, or a simulated device. Throws `tampered` on an opening meant
 * for another device key, or opened over other fields.
 */
export async function answerChannel(
    provider: CryptoProvider,
    input: { deviceSecret: Uint8Array; prologue: Uint8Array; message: Uint8Array }
): Promise<ChannelAnswering> {
    assertLength(input.deviceSecret, X25519_BYTES, 'A device private key');
    const secret = Uint8Array.from(input.deviceSecret);
    const theirs = parts(input.message);
    const state = await Symmetric.start(provider, input.prologue);
    await state.mixHash(await provider.x25519PublicKey(secret));
    await state.mixHash(theirs.ephemeral);
    await state.mixKey(await provider.x25519Shared(secret, theirs.ephemeral));
    secret.fill(0);
    const payload = await state.decryptAndHash(theirs.sealed);
    let accepted = false;
    return {
        payload,
        async accept(reply, ephemeral) {
            if (accepted) throw new CryptoFailure('malformed', 'This opening was already answered');
            accepted = true;
            const own = await ephemeralPair(provider, ephemeral);
            await state.mixHash(own.publicKey);
            await state.mixKey(await provider.x25519Shared(own.privateKey, theirs.ephemeral));
            own.privateKey.fill(0);
            const message = concat(
                own.publicKey,
                await state.encryptAndHash(Uint8Array.from(reply ?? EMPTY))
            );
            const [fromBrowser, toBrowser] = await state.split();
            return {
                message,
                channel: await channelOf(provider, state.hash, toBrowser, fromBrowser)
            };
        }
    };
}
