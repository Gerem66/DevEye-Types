import { z } from 'zod';

import type { Bytes } from '../crypto/bytes';
import { fileMatchSchema } from '../domain/deviceFiles';

/**
 * The transport of an encrypted channel between a browser and a device's
 * agent (`crypto/channel.ts` holds the handshake and the sealing). A signed
 * order opens it and carries the opening message: `term.open`. The agent
 * answers `chan.accept`, then sealed frames travel both ways as `chan.data`.
 * The server relays them and reads none.
 *
 * Each end may send `CHANNEL_WINDOW` frames, then one more per credit the
 * other end grants as it consumes them (`chan.credit`): a slow reader slows
 * the writer down instead of filling the memory of whatever sits between. The
 * server counts them too, and ends a channel whose end sends past its credits.
 *
 * `chan.close` and `chan.closed` travel in clear and prove nothing: only a
 * sealed frame marked `last` says a direction ended whole.
 */

/** Frames an end may send before the other grants any credit. */
export const CHANNEL_WINDOW = 32;
/** A reader grants credits back this many at a time: one frame per frame read would double the traffic. */
export const CHANNEL_CREDIT_BATCH = 8;
/** The most a frame carries, before sealing. */
export const CHANNEL_FRAME_BYTES = 64 * 1024;
/** Channels one browser connection may hold open at once. */
export const CHANNEL_MAX_PER_CONNECTION = 16;

export const CHAN_ACCEPT = 'chan.accept' as const;
export const CHAN_DATA = 'chan.data' as const;
export const CHAN_CREDIT = 'chan.credit' as const;
export const CHAN_CLOSE = 'chan.close' as const;
export const CHAN_CLOSED = 'chan.closed' as const;

/** Chosen by the browser that opens the channel. */
export const channelIdSchema = z.uuid();

/** A handshake message, base64: an ephemeral key and a sealed payload. */
export const channelHandshakeSchema = z.string().min(64).max(8192);

/** A sealed frame, base64: `CHANNEL_FRAME_BYTES` and the 16 bytes of its tag at most. */
const sealedSchema = z.string().min(24).max(87_404);

const channelFrame = {
    channelId: channelIdSchema,
    /** The rank of the frame in its direction, from 0. */
    seq: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    /** The last frame of its direction. */
    last: z.boolean(),
    sealed: sealedSchema
};
const channelCredit = {
    channelId: channelIdSchema,
    credits: z.number().int().min(1).max(CHANNEL_WINDOW)
};

/** Browser ↔ server. A frame the browser sends gets no answer. */
export const chanDataSchema = z.object(channelFrame);
export type ChanData = z.infer<typeof chanDataSchema>;
export const chanCreditSchema = z.object(channelCredit);
export type ChanCredit = z.infer<typeof chanCreditSchema>;
/** Browser → server: the browser is done, the device stops what it ran for the channel. */
export const chanCloseSchema = z.object({ channelId: channelIdSchema });
export type ChanClose = z.infer<typeof chanCloseSchema>;
/**
 * Server → browser: the channel is gone, the last frame for its id. `error`
 * when the device or the server ended it for a reason of theirs.
 */
export const chanClosedSchema = z.object({
    channelId: channelIdSchema,
    error: z.string().max(500).optional()
});
export type ChanClosed = z.infer<typeof chanClosedSchema>;

/** Agent → server: the answer to the opening message of an order. */
export const agentChanAcceptPayloadSchema = z.object({
    deviceId: z.uuid(),
    channelId: channelIdSchema,
    answer: channelHandshakeSchema
});
export type AgentChanAcceptPayload = z.infer<typeof agentChanAcceptPayloadSchema>;
export const agentChanDataPayloadSchema = z.object({ deviceId: z.uuid(), ...channelFrame });
export type AgentChanDataPayload = z.infer<typeof agentChanDataPayloadSchema>;
export const agentChanCreditPayloadSchema = z.object({ deviceId: z.uuid(), ...channelCredit });
export type AgentChanCreditPayload = z.infer<typeof agentChanCreditPayloadSchema>;
/**
 * Agent → server: the channel is gone on the device, the last frame for its
 * id. `error` when it did not end with a sealed last frame: the order was
 * refused, the handshake failed, a frame did not open.
 */
export const agentChanClosedPayloadSchema = z.object({
    deviceId: z.uuid(),
    channelId: channelIdSchema,
    error: z.string().max(500).optional()
});
export type AgentChanClosedPayload = z.infer<typeof agentChanClosedPayloadSchema>;

/**
 * What a terminal's channel carries, once opened. The first byte of a frame
 * says what follows.
 *
 * Browser to device: `0` then what was typed, `1` then the new size (columns
 * then rows, two bytes each, big-endian). Device to browser: `0` then what the
 * shell wrote, `1` then how it ended (JSON, `TerminalExit`), always in the
 * last frame.
 */
const TERM_BYTES = 0;
const TERM_RESIZE = 1;
const TERM_EXIT = 1;

/** The most typed or written bytes one frame carries. */
export const TERMINAL_PIECE_BYTES = CHANNEL_FRAME_BYTES - 1;

export const terminalExitSchema = z.object({
    /** The shell's exit code, when the device knows it. */
    code: z.number().int().nullable().optional(),
    /** Why the session ended, when it was not the shell exiting. */
    error: z.string().max(255).optional()
});
export type TerminalExit = z.infer<typeof terminalExitSchema>;

export type TerminalRequest =
    { kind: 'input'; bytes: Bytes } | { kind: 'resize'; cols: number; rows: number };
export type TerminalEvent = { kind: 'output'; bytes: Bytes } | { kind: 'exit'; exit: TerminalExit };

function tagged(tag: number, body: Uint8Array): Bytes {
    const out = new Uint8Array(1 + body.length);
    out[0] = tag;
    out.set(body, 1);
    return out;
}

/** The fields of a `term.open` that travel in clear, in the order the handshake binds them. */
export function terminalClearFields(open: { cols: number; rows: number; user?: string }): string[] {
    return [String(open.cols), String(open.rows), open.user ?? ''];
}

export const terminalMessage = {
    input: (bytes: Uint8Array): Bytes => tagged(TERM_BYTES, bytes),
    resize(cols: number, rows: number): Bytes {
        const body = new Uint8Array(4);
        const view = new DataView(body.buffer);
        view.setUint16(0, cols);
        view.setUint16(2, rows);
        return tagged(TERM_RESIZE, body);
    },
    output: (bytes: Uint8Array): Bytes => tagged(TERM_BYTES, bytes),
    exit: (exit: TerminalExit): Bytes =>
        tagged(TERM_EXIT, new TextEncoder().encode(JSON.stringify(exit))),

    /** What a browser sent, as the device reads it. `null`: not a message a terminal knows. */
    readRequest(plain: Uint8Array): TerminalRequest | null {
        if (plain.length === 0) return null;
        if (plain[0] === TERM_BYTES) return { kind: 'input', bytes: plain.slice(1) };
        if (plain[0] !== TERM_RESIZE || plain.length !== 5) return null;
        const view = new DataView(plain.buffer, plain.byteOffset + 1, 4);
        return { kind: 'resize', cols: view.getUint16(0), rows: view.getUint16(2) };
    },

    /** What a device sent, as the browser reads it. `null`: not a message a terminal knows. */
    readEvent(plain: Uint8Array): TerminalEvent | null {
        if (plain.length === 0) return null;
        if (plain[0] === TERM_BYTES) return { kind: 'output', bytes: plain.slice(1) };
        if (plain[0] !== TERM_EXIT) return null;
        try {
            const exit = terminalExitSchema.safeParse(
                JSON.parse(new TextDecoder().decode(plain.subarray(1)))
            );
            return exit.success ? { kind: 'exit', exit: exit.data } : null;
        } catch {
            return null;
        }
    }
};

/**
 * What a transfer's channel carries (a folder listing, a search, a file), in
 * either direction. The first byte of a frame says what follows: `0` then a
 * piece of the body, in order; `1` then how the stream ended (JSON,
 * `StreamEnd`), always in the last frame of its direction. A body that never
 * got its end was cut short.
 *
 * The body of a `files.list` is a `FileListing` in JSON, that of a
 * `files.analyze` an array of `FileUsageEntry`, that of a `files.search` a
 * `FileSearchResult`, and that of a `files.download` or a `files.put` the
 * bytes of the file. A search's filter travels sealed, as the payload of the
 * opening message.
 */
const STREAM_PIECE = 0;
const STREAM_END = 1;

/** The most bytes of a body one frame carries. */
export const STREAM_PIECE_BYTES = CHANNEL_FRAME_BYTES - 1;

export const streamEndSchema = z.object({
    /** Why the stream did not end well; absent when it did. */
    error: z.string().max(500).optional()
});
export type StreamEnd = z.infer<typeof streamEndSchema>;

export type StreamMessage = { kind: 'piece'; bytes: Bytes } | { kind: 'end'; end: StreamEnd };

export const streamMessage = {
    piece: (bytes: Uint8Array): Bytes => tagged(STREAM_PIECE, bytes),
    end: (end: StreamEnd = {}): Bytes =>
        tagged(STREAM_END, new TextEncoder().encode(JSON.stringify(end))),

    /** `null`: not a message a stream knows. */
    read(plain: Uint8Array): StreamMessage | null {
        if (plain.length === 0) return null;
        if (plain[0] === STREAM_PIECE) return { kind: 'piece', bytes: plain.slice(1) };
        if (plain[0] !== STREAM_END) return null;
        try {
            const end = streamEndSchema.safeParse(
                JSON.parse(new TextDecoder().decode(plain.subarray(1)))
            );
            return end.success ? { kind: 'end', end: end.data } : null;
        } catch {
            return null;
        }
    }
};

/** The fields of a file order that travel in clear, in the order the handshake binds them. */
export function fileClearFields(order: { path: string }): string[] {
    return [order.path];
}

/** The body a `files.search` streams back. */
export const fileSearchResultSchema = z.object({
    matches: z.array(fileMatchSchema),
    /** True when the result was capped (more hits exist). */
    truncated: z.boolean()
});
export type FileSearchResult = z.infer<typeof fileSearchResultSchema>;
