import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    answerChannel,
    channelPrologue,
    CryptoFailure,
    fromHex,
    openChannel,
    toHex,
    utf8,
    webCryptoProvider,
    type Channel,
    type ChannelFrame,
    type CryptoProvider
} from './index';
import { pureProvider } from './pure';

const PROVIDERS: readonly CryptoProvider[] = [webCryptoProvider(), pureProvider()];

const hex = (text: string) => fromHex(text) ?? assert.fail('hex');
const failsAs = (reason: CryptoFailure['reason']) => (e: unknown) =>
    e instanceof CryptoFailure && e.reason === reason;

/** RFC 7748's two key pairs: the device's static one, and an ephemeral for the browser. */
const DEVICE_SECRET = hex('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a');
const DEVICE_KEY = hex('8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a');

const FIELDS = {
    deviceId: 'device-1',
    channelId: 'chan-1',
    kind: 'term.open',
    clear: utf8('{"cols":80,"rows":24}')
};
const PROLOGUE = channelPrologue(FIELDS);

async function pair(
    browser: CryptoProvider,
    device: CryptoProvider,
    said = { opening: utf8('bonjour'), reply: utf8('prêt') }
): Promise<{ atBrowser: Channel; atDevice: Channel }> {
    const opening = await openChannel(browser, {
        deviceKey: DEVICE_KEY,
        prologue: PROLOGUE,
        payload: said.opening
    });
    const answering = await answerChannel(device, {
        deviceSecret: DEVICE_SECRET,
        prologue: PROLOGUE,
        message: opening.message
    });
    assert.deepEqual(answering.payload, said.opening);
    const accepted = await answering.accept(said.reply);
    const finished = await opening.finish(accepted.message);
    assert.deepEqual(finished.payload, said.reply);
    return { atBrowser: finished.channel, atDevice: accepted.channel };
}

describe('the prologue', () => {
    it('reads one way only: a byte moved from one field to the next gives other bytes', () => {
        const moved = channelPrologue({ ...FIELDS, deviceId: 'device-', channelId: '1chan-1' });
        assert.notEqual(toHex(moved), toHex(PROLOGUE));
        assert.equal(toHex(PROLOGUE).startsWith(toHex(utf8('deveye-chan/1'))), true);
    });
});

for (const browser of PROVIDERS) {
    for (const device of PROVIDERS) {
        describe(`a channel, ${browser.kind} browser and ${device.kind} device`, () => {
            it('agrees on one hash, carries both payloads, then frames each way', async () => {
                const { atBrowser, atDevice } = await pair(browser, device);
                assert.deepEqual(atBrowser.binding, atDevice.binding);
                assert.equal(atBrowser.binding.length, 32);

                for (const text of ['ls -la', '', 'é'.repeat(5000)]) {
                    const frame = await atBrowser.seal(utf8(text));
                    assert.deepEqual(await atDevice.open(frame), utf8(text));
                }
                const back = await atDevice.seal(utf8('total 0'));
                assert.equal(back.seq, 0, 'each direction counts from 0');
                assert.deepEqual(await atBrowser.open(back), utf8('total 0'));
            });
        });
    }
}

describe('a channel refuses', () => {
    const provider = webCryptoProvider();

    it('an opening meant for another device, or opened over other fields', async () => {
        const opening = await openChannel(provider, { deviceKey: DEVICE_KEY, prologue: PROLOGUE });
        const other = hex('5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb');
        await assert.rejects(
            answerChannel(provider, {
                deviceSecret: other,
                prologue: PROLOGUE,
                message: opening.message
            }),
            failsAs('tampered')
        );
        const rewritten = channelPrologue({ ...FIELDS, clear: utf8('{"cols":80,"rows":25}') });
        await assert.rejects(
            answerChannel(provider, {
                deviceSecret: DEVICE_SECRET,
                prologue: rewritten,
                message: opening.message
            }),
            failsAs('tampered')
        );
        await assert.rejects(
            answerChannel(provider, {
                deviceSecret: DEVICE_SECRET,
                prologue: PROLOGUE,
                message: opening.message.slice(0, 40)
            }),
            failsAs('malformed')
        );
    });

    it("an answer that is not the device's, and a second answer", async () => {
        const opening = await openChannel(provider, { deviceKey: DEVICE_KEY, prologue: PROLOGUE });
        const answering = await answerChannel(provider, {
            deviceSecret: DEVICE_SECRET,
            prologue: PROLOGUE,
            message: opening.message
        });
        const { message } = await answering.accept();
        const altered = Uint8Array.from(message);
        altered[altered.length - 1] ^= 1;
        await assert.rejects(opening.finish(altered), failsAs('tampered'));
        await assert.rejects(opening.finish(message), failsAs('malformed'));
        await assert.rejects(answering.accept(), failsAs('malformed'));
    });

    it('a frame altered, replayed, out of turn or with its end flag flipped, and everything after it', async () => {
        const cases: readonly [string, (frames: ChannelFrame[]) => ChannelFrame][] = [
            [
                'altered',
                ([first]) => ({
                    ...first,
                    sealed: Uint8Array.from(first.sealed, (b, i) => (i === 0 ? b ^ 1 : b))
                })
            ],
            ['out of turn', ([, second]) => second],
            ['renumbered', ([, second]) => ({ ...second, seq: 0 })],
            ['end flag flipped', ([first]) => ({ ...first, last: true })]
        ];
        for (const [name, pick] of cases) {
            const { atBrowser, atDevice } = await pair(provider, provider);
            const frames = [await atBrowser.seal(utf8('un')), await atBrowser.seal(utf8('deux'))];
            await assert.rejects(atDevice.open(pick(frames)), failsAs('tampered'), name);
            await assert.rejects(
                atDevice.open(frames[0]),
                failsAs('tampered'),
                `${name}: the direction is dead`
            );
        }

        const { atBrowser, atDevice } = await pair(provider, provider);
        const frame = await atBrowser.seal(utf8('un'));
        await atDevice.open(frame);
        await assert.rejects(atDevice.open(frame), failsAs('tampered'), 'replayed');
    });

    it('anything after the last frame, and tells a stream cut short from one that ended', async () => {
        const { atBrowser, atDevice } = await pair(provider, provider);
        await atDevice.open(await atBrowser.seal(utf8('un')));
        assert.equal(atDevice.ended, false, 'nothing said it was over');
        const last = await atBrowser.seal(utf8('fin'), true);
        await assert.rejects(atBrowser.seal(utf8('encore')), failsAs('malformed'));
        assert.deepEqual(await atDevice.open(last), utf8('fin'));
        assert.equal(atDevice.ended, true);
        await assert.rejects(atDevice.open({ ...last, seq: 2 }), failsAs('tampered'));
        // The other direction is its own: the device still answers.
        assert.deepEqual(
            await atBrowser.open(await atDevice.seal(utf8('reçu'), true)),
            utf8('reçu')
        );
    });

    it('frames sealed at once still leave in order', async () => {
        const { atBrowser, atDevice } = await pair(provider, provider);
        const frames = await Promise.all(
            ['a', 'b', 'c', 'd'].map((text) => atBrowser.seal(utf8(text)))
        );
        assert.deepEqual(
            frames.map((f) => f.seq),
            [0, 1, 2, 3]
        );
        const read = await Promise.all(frames.map((f) => atDevice.open(f)));
        assert.deepEqual(read, ['a', 'b', 'c', 'd'].map(utf8));
    });
});
