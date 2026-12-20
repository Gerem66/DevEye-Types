import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { fromBase64, toBase64, utf8 } from '../crypto/bytes';
import {
    agentChanDataPayloadSchema,
    chanCreditSchema,
    chanDataSchema,
    CHANNEL_FRAME_BYTES,
    CHANNEL_WINDOW,
    fileClearFields,
    fileSearchResultSchema,
    STREAM_PIECE_BYTES,
    streamMessage,
    TERMINAL_PIECE_BYTES,
    terminalClearFields,
    terminalMessage
} from './channel';

const CHANNEL = '22222222-2222-4222-8222-222222222222';

describe('the transport of a channel', () => {
    it('takes a frame as large as a frame gets, and no larger', () => {
        const largest = toBase64(new Uint8Array(CHANNEL_FRAME_BYTES + 16));
        const frame = { channelId: CHANNEL, seq: 0, last: false, sealed: largest };
        assert.ok(chanDataSchema.safeParse(frame).success);
        assert.ok(!chanDataSchema.safeParse({ ...frame, sealed: `${largest}AAAA` }).success);
        assert.ok(!chanDataSchema.safeParse({ ...frame, seq: -1 }).success);
        assert.ok(!chanDataSchema.safeParse({ ...frame, seq: 2 ** 53 }).success);
        assert.ok(!chanDataSchema.safeParse({ ...frame, channelId: 'c0' }).success);
        assert.ok(
            !agentChanDataPayloadSchema.safeParse(frame).success,
            'an agent names its device'
        );
    });

    it('never grants more than a window at once', () => {
        assert.ok(
            chanCreditSchema.safeParse({ channelId: CHANNEL, credits: CHANNEL_WINDOW }).success
        );
        assert.ok(
            !chanCreditSchema.safeParse({ channelId: CHANNEL, credits: CHANNEL_WINDOW + 1 }).success
        );
        assert.ok(!chanCreditSchema.safeParse({ channelId: CHANNEL, credits: 0 }).success);
    });
});

describe('what a terminal says over its channel', () => {
    it('binds the size and the account in a fixed order, an absent account as an empty one', () => {
        assert.deepEqual(terminalClearFields({ cols: 120, rows: 40, user: 'deploy' }), [
            '120',
            '40',
            'deploy'
        ]);
        assert.deepEqual(terminalClearFields({ cols: 80, rows: 24 }), ['80', '24', '']);
    });

    it('reads back what each end writes', () => {
        const typed = terminalMessage.input(utf8('ls -la\n'));
        assert.deepEqual(terminalMessage.readRequest(typed), {
            kind: 'input',
            bytes: utf8('ls -la\n')
        });
        assert.deepEqual(terminalMessage.readRequest(terminalMessage.resize(2000, 1)), {
            kind: 'resize',
            cols: 2000,
            rows: 1
        });
        const written = terminalMessage.output(Uint8Array.of(0, 255, 27));
        assert.deepEqual(terminalMessage.readEvent(written), {
            kind: 'output',
            bytes: Uint8Array.of(0, 255, 27)
        });
        assert.deepEqual(terminalMessage.readEvent(terminalMessage.exit({ code: 0 })), {
            kind: 'exit',
            exit: { code: 0 }
        });
        assert.deepEqual(terminalMessage.readEvent(terminalMessage.exit({ error: 'coupé' })), {
            kind: 'exit',
            exit: { error: 'coupé' }
        });
        assert.equal(
            terminalMessage.input(new Uint8Array(TERMINAL_PIECE_BYTES)).length,
            CHANNEL_FRAME_BYTES
        );
    });

    it('reads a message from a view into a larger buffer', () => {
        const buffer = new Uint8Array(16);
        buffer.set(terminalMessage.resize(120, 40), 5);
        assert.deepEqual(terminalMessage.readRequest(buffer.subarray(5, 10)), {
            kind: 'resize',
            cols: 120,
            rows: 40
        });
    });

    it('knows no other message', () => {
        for (const unknown of [[], [2], [1, 0, 120, 0], [1, 0, 120, 0, 40, 0]]) {
            assert.equal(terminalMessage.readRequest(Uint8Array.from(unknown)), null);
        }
        assert.equal(terminalMessage.readEvent(new Uint8Array(0)), null);
        assert.equal(terminalMessage.readEvent(Uint8Array.of(2, 1)), null);
        assert.equal(
            terminalMessage.readEvent(Uint8Array.of(1, 123)),
            null,
            'an exit that is not JSON'
        );
        const wrong = new Uint8Array([1, ...utf8(JSON.stringify({ code: 'zero' }))]);
        assert.equal(terminalMessage.readEvent(wrong), null, 'an exit of another shape');
    });
});

describe('padded base64', () => {
    it('round-trips, megabytes included', () => {
        for (const length of [0, 1, 2, 3, 4, 65_552, 1_000_001]) {
            const bytes = Uint8Array.from({ length }, (_, i) => (i * 31 + 7) & 0xff);
            assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
        }
    });

    it('refuses anything but the one spelling of a run of bytes', () => {
        assert.deepEqual(fromBase64('AA=='), Uint8Array.of(0));
        assert.deepEqual(fromBase64('AAA='), Uint8Array.of(0, 0));
        // Spare bits set, missing padding, the URL alphabet, padding in the middle.
        for (const text of [
            'AB==',
            'AAB=',
            'AA',
            'AA=',
            'A-==',
            'AA==AA==',
            ' AA==',
            'AAA',
            'AAAA=',
            '===='
        ]) {
            assert.equal(fromBase64(text), null, text);
        }
        // The spare bits of a megabyte's last group are the only ones there are.
        const long = toBase64(new Uint8Array(1_000_000).fill(0xff));
        assert.ok(long.endsWith('/w=='));
        assert.equal(fromBase64(`${long.slice(0, -3)}x==`), null);
        assert.equal(fromBase64(`${long.slice(0, -3)}w==`)?.length, 1_000_000);
    });
});

describe('what a transfer says over its channel', () => {
    it('binds the path, and reads back its pieces and its end', () => {
        assert.deepEqual(fileClearFields({ path: '/home/léa/été 2026' }), ['/home/léa/été 2026']);
        const piece = streamMessage.piece(Uint8Array.of(0, 1, 255));
        assert.deepEqual(streamMessage.read(piece), {
            kind: 'piece',
            bytes: Uint8Array.of(0, 1, 255)
        });
        assert.deepEqual(streamMessage.read(streamMessage.piece(new Uint8Array(0))), {
            kind: 'piece',
            bytes: new Uint8Array(0)
        });
        assert.deepEqual(streamMessage.read(streamMessage.end()), { kind: 'end', end: {} });
        assert.deepEqual(streamMessage.read(streamMessage.end({ error: 'Permission denied' })), {
            kind: 'end',
            end: { error: 'Permission denied' }
        });
        assert.equal(
            streamMessage.piece(new Uint8Array(STREAM_PIECE_BYTES)).length,
            CHANNEL_FRAME_BYTES
        );
    });

    it('knows no other message', () => {
        assert.equal(streamMessage.read(new Uint8Array(0)), null);
        assert.equal(streamMessage.read(Uint8Array.of(2)), null);
        assert.equal(streamMessage.read(Uint8Array.of(1, 123)), null, 'an end that is not JSON');
        const wrong = new Uint8Array([1, ...utf8(JSON.stringify({ error: 7 }))]);
        assert.equal(streamMessage.read(wrong), null, 'an end of another shape');
    });

    it('takes a search result in the shape the device streams', () => {
        const hit = { path: '/etc/hosts', name: 'hosts', kind: 'file', size: 12, mtime: null };
        assert.ok(fileSearchResultSchema.safeParse({ matches: [hit], truncated: false }).success);
        assert.ok(
            !fileSearchResultSchema.safeParse({ matches: [] }).success,
            'truncated is required'
        );
    });
});
