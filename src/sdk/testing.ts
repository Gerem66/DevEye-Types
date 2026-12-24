import { readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { ZodType } from 'zod';
import type { ErrorCode } from '../protocol/error';
import { STALE_KEY_DETAILS } from '../domain/clientKeys';
import { DEFAULT_METRIC_INTERVAL_SECONDS } from '../domain/device';
import type { ItemAccess } from '../domain/sharing';
import type { PathExclusion } from '../domain/pathExclusions';
import { concat, fromBase64Url, fromUtf8, toBase64Url, utf8 } from '../crypto/bytes';
import { sealedKid } from '../crypto/seal';
import { normaliseDomainHost } from './domains';
import { resolveExtras, type FeatureManifest, type NativeCapability } from './manifest';
import {
    FeatureError,
    type AgentFolderArchive,
    type AgentFolderArchiveSummary,
    type CommandProgress,
    type DevEyeFacade,
    type FeatureDomainsContext,
    type FeatureServer,
    type SdkDns,
    type SdkDomain,
    type FeatureServiceDeps,
    type FeatureStore,
    type SdkAccount,
    type SdkAccountMailMessage,
    type SdkAccountUsage,
    type SdkCipher,
    type SdkDevice,
    type SdkFeatureContext,
    type SdkInstanceAlert,
    type SdkLogger,
    type SdkNet,
    type SdkObjectStore,
    type SdkOrigins,
    type SdkPlanPauses,
    type SdkProviders,
    type SdkQuota,
    type SdkTaskOpening,
    type SdkTelemetry,
    type SdkTelemetrySnapshot,
    type StorageEncryption,
    SdkWorkspaceSummary
} from './server';

/**
 * Test harnesses: a fully in-memory {@link SdkFeatureContext} for handlers and
 * a matching {@link FeatureServiceDeps} for background services, with
 * identity ciphers, a recording facade, and a silent logger. Call your code
 * directly from `node:test` files; no app, no database, no socket.
 *
 * ```ts
 * const ctx = createTestContext({ repo: fakeRepo(), manifest });
 * const out = await myFeature.features[0].handler(ctx, { name: 'x' });
 * assert.equal(ctx.recorded.notifications.length, 1);
 *
 * const deps = createTestServiceDeps({ repo: fakeRepo() });
 * const service = myServer.createService(deps);
 * await deps.recorded.tickers[0].tick();
 * ```
 */

const identityCipher: SdkCipher = {
    encrypt: (plaintext) => Promise.resolve(plaintext),
    decrypt: (blob) => Promise.resolve(blob),
    tryDecrypt: (blob) => Promise.resolve(blob)
};

/**
 * The session cipher of a SEALED session: `encrypt` and `decrypt` throw
 * `locked`, `tryDecrypt` answers null. Handed out for `'session'` when the
 * harness says `unlocked: false`.
 */
const sealedCipher: SdkCipher = {
    encrypt: () => Promise.reject(new FeatureError('locked', 'Password encryption is locked')),
    decrypt: () => Promise.reject(new FeatureError('locked', 'Password encryption is locked')),
    tryDecrypt: () => Promise.resolve(null)
};

const PAPER_NONCE = 12;
const PAPER_TAG = 16;

/**
 * A cell shaped like one of the browser tier, without any encryption: what a
 * handler test sends where the client would send a sealed cell. Under key 1,
 * the harness's current one, unless said otherwise.
 */
export function paperCell(plain: string, kid = 1): string {
    const body = concat(new Uint8Array(PAPER_NONCE), utf8(plain), new Uint8Array(PAPER_TAG));
    return `S1.${kid}.${toBase64Url(body)}`;
}

/** What a {@link paperCell} holds; `null` for anything else. */
export function readPaperCell(blob: string): string | null {
    if (sealedKid(blob) === null) return null;
    const raw = fromBase64Url(blob.slice(blob.lastIndexOf('.') + 1));
    if (!raw || raw.length < PAPER_NONCE + PAPER_TAG) return null;
    return fromUtf8(raw.slice(PAPER_NONCE, raw.length - PAPER_TAG));
}

const silentLogger: SdkLogger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined
};

/** The in-memory store, with its rows exposed so tests can assert on modes. */
export interface TestFeatureStore extends FeatureStore {
    rows: Map<string, { value: string; mode: StorageEncryption }>;
}

function memoryStore(): TestFeatureStore {
    const rows = new Map<string, { value: string; mode: StorageEncryption }>();
    return {
        rows,
        put(key, value, opts) {
            rows.set(key, { value, mode: opts?.encryption ?? 'server' });
            return Promise.resolve();
        },
        putJson<T>(
            key: string,
            _schema: ZodType<T>,
            value: T,
            opts?: { encryption?: StorageEncryption }
        ) {
            rows.set(key, { value: JSON.stringify(value), mode: opts?.encryption ?? 'server' });
            return Promise.resolve();
        },
        get: (key) => Promise.resolve(rows.get(key)?.value ?? null),
        getJson<T>(key: string, schema: ZodType<T>) {
            const row = rows.get(key);
            return Promise.resolve(row ? schema.parse(JSON.parse(row.value)) : null);
        },
        remove(key) {
            rows.delete(key);
            return Promise.resolve();
        },
        keys: (prefix) =>
            Promise.resolve([...rows.keys()].filter((k) => !prefix || k.startsWith(prefix)))
    };
}

export interface RecordedCalls {
    notifications: {
        subject: string;
        body: string;
        itemId?: number;
        itemIds?: readonly number[];
        embeds?: number;
        except?: readonly number[];
    }[];
    /** Live messages posted (`messageId: null`) or edited through `notify.postLive`. */
    liveMessages: { channelId: number; messageId: string | null; embeds?: number }[];
    audits: { action: string; description: string }[];
    /** Outbound agent frames, as `{ method, deviceId }` (payloads dropped for brevity). */
    agentRequests: { method: string; deviceId: string }[];
    /** Folder archives asked through `agents.archiveFolder`, with what they cover. */
    archiveRequests: {
        deviceId: string;
        path: string;
        exclusions: readonly PathExclusion[];
        oneFileSystem: boolean;
    }[];
    /** Instants pinned through `telemetry.pinInstant`. */
    pinnedInstants: { deviceId: string; ts: number }[];
    /** Frames pushed through `live.publish` and `live.publishTo` (with its `userIds`), in order. */
    livePublishes: {
        workspaceId: number;
        event: string;
        payload: unknown;
        userIds?: readonly number[];
    }[];
    /** Accounts beaten through `live.accountChanged`, in order. */
    accountChanges: number[];
    /** How many times `live.pendingChanged` was called. */
    pendingChanges: number;
}

/** What a command's test context records on top of {@link RecordedCalls}. */
export interface RecordedContextCalls extends RecordedCalls {
    /** Updates reported through `progress`, in order. */
    progress: CommandProgress[];
    /** Cursor channels the handler asked a seat in (`live.joinCursors`), in order: nobody is seated here. */
    cursorSeats: { key: string; sealed: boolean }[];
}

function recordingNotify(
    recorded: RecordedCalls,
    hasRoute: boolean,
    accepted: boolean,
    liveChannels: readonly number[],
    capabilities: readonly NativeCapability[] | undefined
): DevEyeFacade['notify'] {
    let posted = 0;
    // The host refuses every notify call of a module that did not declare the
    // capability: a test that hands its manifest gets the same refusal.
    const refused = (): Promise<never> | null =>
        capabilities && !capabilities.includes('notify')
            ? Promise.reject(
                  new FeatureError(
                      'forbidden',
                      "Declare 'notify' in the manifest's nativeCapabilities"
                  )
              )
            : null;
    return {
        hasRoute: () => refused() ?? Promise.resolve(hasRoute),
        send(alert, opts) {
            const refusal = refused();
            if (refusal) return refusal;
            recorded.notifications.push({
                subject: alert.subject,
                body: alert.body,
                itemId: opts?.itemId,
                // Only when the alert carries a layout: a test that
                // deep-equals the plain record must not see the key appear.
                ...(opts?.itemIds ? { itemIds: opts.itemIds } : {}),
                ...(alert.embeds ? { embeds: alert.embeds.length } : {}),
                ...(opts?.except ? { except: opts.except } : {})
            });
            // Recorded either way (the module did try), but a refused delivery
            // answers false, so a test sees what the module does with it.
            return Promise.resolve(accepted);
        },
        liveChannels: () => refused() ?? Promise.resolve(liveChannels.map((id) => ({ id }))),
        postLive(channelId, message, messageId) {
            const refusal = refused();
            if (refusal) return refusal;
            recorded.liveMessages.push({
                channelId,
                messageId: messageId ?? null,
                ...(message.embeds ? { embeds: message.embeds.length } : {})
            });
            // A post mints an id (`live-1`, `live-2`...), an edit keeps the
            // one it was given; a refusing host answers null either way.
            if (!accepted) return Promise.resolve(null);
            return Promise.resolve(messageId ?? `live-${++posted}`);
        }
    };
}

/** A device the harness invents for an id nothing listed: active, online, unreported. */
export function testDevice(over: Partial<SdkDevice> & { id: string }): SdkDevice {
    return {
        name: 'Test device',
        online: true,
        status: 'active',
        ownerUserId: 1,
        workspaceId: 1,
        metricIntervalSeconds: null,
        effectiveMetricIntervalSeconds: 60,
        report: null,
        deviceKey: null,
        ...over
    };
}

function recordingDevices(
    devices: readonly SdkDevice[],
    refuseExtras: boolean | readonly string[] = false,
    readOnly: boolean | readonly string[] = false
): DevEyeFacade['devices'] {
    const among = (set: boolean | readonly string[], id: string): boolean =>
        set === true || (Array.isArray(set) && set.includes(id));
    return {
        authorize: (id, options) =>
            (among(refuseExtras, id) && (options?.extras?.length ?? 0) > 0) ||
            (among(readOnly, id) && options?.level === 'write')
                ? Promise.reject(
                      new FeatureError(
                          'forbidden',
                          'Cette permission ne vous est pas accordée sur cet élément'
                      )
                  )
                : Promise.resolve(devices.find((d) => d.id === id) ?? testDevice({ id })),
        assertControl: () => Promise.resolve(),
        list: () => Promise.resolve([...devices]),
        isOnline: (id) => devices.find((d) => d.id === id)?.online ?? true,
        isPaused: () => false
    };
}

function recordingTelemetry(
    recorded: RecordedCalls,
    snapshots: readonly SdkTelemetrySnapshot[]
): SdkTelemetry {
    return {
        snapshot: (_deviceId, ts) =>
            Promise.resolve(snapshots.find((s) => Math.abs(s.ts - ts) <= 1000) ?? null),
        pinInstant(deviceId, ts) {
            recorded.pinnedInstants.push({ deviceId, ts });
            return Promise.resolve();
        }
    };
}

/** What a test says of a folder archive: its pieces, or the error its stream throws. */
export interface TestFolderArchive {
    chunks: readonly Buffer[];
    summary?: Partial<AgentFolderArchiveSummary>;
}

/** What a test says of its devices' agents: a deployment's verdict, an inventory, folder archives. */
interface TestAgents {
    dockerRun?: DevEyeFacade['agents']['dockerRun'];
    dockerInventory?: DevEyeFacade['agents']['dockerInventory'];
    packageInventory?: DevEyeFacade['agents']['packageInventory'];
    /** By device id. A device without an entry answers nothing: its stream throws. */
    archives?: Readonly<Record<string, TestFolderArchive | Error>>;
    openTcp?: DevEyeFacade['agents']['openTcp'];
    /** The plan `metricIntervals` applies. Default paid. */
    paid?: boolean;
}

/** Replays the planned pieces; the summary appears once the last one is taken, as in the app. */
function replayedArchive(planned: TestFolderArchive | Error | undefined): AgentFolderArchive {
    let summary: AgentFolderArchiveSummary | null = null;
    return {
        get summary() {
            return summary;
        },
        async *[Symbol.asyncIterator]() {
            if (!planned) throw new Error('No archive planned for this device');
            if (planned instanceof Error) throw planned;
            let bytesRead = 0;
            for (const chunk of planned.chunks) {
                bytesRead += chunk.length;
                yield chunk;
            }
            summary = {
                files: 1,
                dirs: 0,
                bytesRead,
                skipped: 0,
                changed: 0,
                samples: [],
                ...planned.summary
            };
        }
    };
}

function recordingAgents(recorded: RecordedCalls, docker: TestAgents = {}): DevEyeFacade['agents'] {
    const req = (method: string) => (deviceId: string) => {
        recorded.agentRequests.push({ method, deviceId });
        return true;
    };
    return {
        isOnline: () => true,
        isPaused: () => false,
        requestScan: req('requestScan'),
        pushConfig: (deviceId) => Promise.resolve(req('pushConfig')(deviceId)),
        // The app's rule with the harness's plan: paid unless `paid: false`.
        metricIntervals: (devices) =>
            Promise.resolve(
                new Map(
                    devices.map((d) => [
                        d.id,
                        d.metric_interval_seconds ??
                            DEFAULT_METRIC_INTERVAL_SECONDS[docker.paid === false ? 'free' : 'paid']
                    ])
                )
            ),
        requestSyncConfig: req('requestSyncConfig'),
        requestSyncScan: req('requestSyncScan'),
        requestSyncPush: req('requestSyncPush'),
        requestSyncPushAck: req('requestSyncPushAck'),
        requestSyncApplyChunk: req('requestSyncApplyChunk'),
        requestSyncApplyStart: req('requestSyncApplyStart'),
        requestSyncApplyDir: req('requestSyncApplyDir'),
        requestSyncApplyLocal: req('requestSyncApplyLocal'),
        requestSyncMove: req('requestSyncMove'),
        requestSyncDelete: req('requestSyncDelete'),
        requestSyncRename: req('requestSyncRename'),
        publishSyncProgress: () => undefined,
        publishSyncState: () => undefined,
        requestDestroy: req('requestDestroy'),
        disconnectAgent: req('disconnectAgent'),
        // Nothing synced: a test of the self-update flag feeds a manifest to
        // the module's own pure helper.
        servedManifest: () => Promise.resolve(null),
        requestFilesMutate: req('requestFilesMutate'),
        requestFilesUpload: req('requestFilesUpload'),
        // Every file order succeeds at once: a test of what a module does
        // with a refusal injects its own facade through `deveye`.
        awaitFilesOp: () => Promise.resolve({ ok: true }),
        cancelFilesOp: () => undefined,
        buffered: () => 0,
        // Recorded, then answered as the test decides: success, and no
        // inventory, by default.
        dockerRun: (deviceId, order, options) => {
            recorded.agentRequests.push({ method: 'dockerRun', deviceId });
            return docker.dockerRun
                ? docker.dockerRun(deviceId, order, options)
                : Promise.resolve({ ok: true });
        },
        dockerInventory: (deviceId, timeoutMs) =>
            docker.dockerInventory
                ? docker.dockerInventory(deviceId, timeoutMs)
                : Promise.resolve(null),
        packageInventory: (deviceId, timeoutMs) =>
            docker.packageInventory
                ? docker.packageInventory(deviceId, timeoutMs)
                : Promise.resolve(null),
        archiveFolder(deviceId, request) {
            recorded.agentRequests.push({ method: 'archiveFolder', deviceId });
            recorded.archiveRequests.push({ deviceId, ...request });
            return replayedArchive(docker.archives?.[deviceId]);
        },
        openTcp(deviceId, target) {
            recorded.agentRequests.push({ method: 'openTcp', deviceId });
            return docker.openTcp
                ? docker.openTcp(deviceId, target)
                : Promise.reject(new Error('La machine n’est pas connectée.'));
        }
    };
}

/**
 * A deterministic stand-in for `keys.derive`: the same (salt, info) yields
 * the same bytes, distinct pairs distinct bytes, and nothing here is secret.
 */
function fakeDerive(salt: string, info: string, length: number): Uint8Array {
    const out = new Uint8Array(length);
    const seed = `${salt}|${info}`;
    for (let i = 0; i < length; i += 1) {
        out[i] = (seed.charCodeAt(i % seed.length) * (i + 1)) & 0xff;
    }
    return out;
}

/**
 * A deterministic stand-in for `keys.ref`: 32 hex characters, the same for the
 * same (purpose, scope, value), and nothing here is secret.
 */
function fakeRef(purpose: string, scope: string | number, value: string): string {
    const text = `${purpose}\u0000${scope}\u0000${value}`;
    let out = '';
    for (let round = 0; round < 4; round += 1) {
        let hash = 0x811c9dc5 ^ round;
        for (let i = 0; i < text.length; i += 1) {
            hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
        }
        out += (hash >>> 0).toString(16).padStart(8, '0');
    }
    return out;
}

/** The plan pauses, from a fixed list by YOUR quota key: no key is checked against the manifest. */
function memoryPauses(
    pausedItems: Readonly<Record<string, readonly string[]>> | undefined
): SdkPlanPauses {
    return {
        isPaused: (key, itemId) => (pausedItems?.[key] ?? []).includes(itemId),
        paused: (key) => pausedItems?.[key] ?? []
    };
}

/** The app's refusal of a paused item run on demand. */
async function assertActiveIn(pauses: SdkPlanPauses, key: string, itemId: string): Promise<void> {
    if (pauses.isPaused(key, itemId)) {
        throw new FeatureError('quota_exceeded', `« ${key} » ${itemId} is paused by the plan`, {
            key,
            paused: true
        });
    }
}

/**
 * The app's rule for `quota.usage`: nothing counted when unlimited, a `stock`
 * counted by its list, any other quota by its count.
 */
function usageIn<Repo>(
    quotas: FeatureServer<Repo>['quotas'],
    repo: Repo,
    limits: Record<string, number> | undefined,
    owned: readonly number[]
): SdkQuota['usage'] {
    return async (key) => {
        const limit = limits?.[key];
        if (limit === undefined) return null;
        const entry = quotas?.[key];
        if (!entry) throw new Error(`quota « ${key} »: pass your server's quotas to the harness`);
        const used = entry.list
            ? (await entry.list(repo, owned)).length
            : await (entry.count ?? (() => Promise.resolve(0)))(repo, owned);
        return { used, limit };
    };
}

function usageLookup(usages: readonly SdkAccountUsage[]) {
    return (userId: number): SdkAccountUsage => {
        const found = usages.find((u) => u.userId === userId);
        if (!found) throw new FeatureError('not_found', `account ${userId} unknown`);
        return found;
    };
}

function memoryDomains(domains: readonly SdkDomain[]) {
    return {
        in: (workspaceId: number) => domains.filter((d) => d.workspaceId === workspaceId),
        byHost: (host: string) => domains.find((d) => d.host === normaliseDomainHost(host)) ?? null
    };
}

/** Lookups that find nothing, unless the test says otherwise. */
const emptyDns: SdkDns = {
    txt: () => Promise.resolve([]),
    mx: () => Promise.resolve([]),
    cname: () => Promise.resolve([])
};

/** The named contracts a test hands to the module (`providers` override). */
function fakeProviders(table: Readonly<Record<string, unknown>>): SdkProviders {
    return { get: <T>(key: string) => table[key] as T | undefined };
}

export interface TestContext<Repo> extends SdkFeatureContext<Repo> {
    recorded: RecordedContextCalls;
    store: TestFeatureStore;
    /** Item ids passed to `items.forget`, in order. */
    forgotten: string[];
}

export interface TestContextOverrides<Repo> {
    repo?: Repo;
    userId?: number;
    workspaceId?: number;
    kind?: 'personal' | 'shared';
    isOwner?: boolean;
    /** Global administrator. Default false. */
    isAdmin?: boolean;
    /** What `deveye.workspaces.list()` answers. Default none. */
    workspaces?: readonly SdkWorkspaceSummary[];
    /** What `deveye.accounts.me()` answers. Default: an account named after `userId`. */
    account?: SdkAccount;
    /** The plan's limits, by YOUR quota key. An absent key is unlimited. Default none. */
    quotaLimits?: Record<string, number>;
    /** What `quota.paid()` answers. Default true, a self-hosted instance. */
    paid?: boolean;
    /** The workspaces the owner account owns, handed to a quota counter. Default: the workspace of the call. */
    ownerWorkspaceIds?: readonly number[];
    /** Your server's `quotas`: `quota.usage` counts through them. */
    quotas?: FeatureServer<Repo>['quotas'];
    /** What `deveye.usage` knows, by account. Default none. */
    accountUsage?: readonly SdkAccountUsage[];
    /** The items the plan holds paused, by YOUR `stock` quota key. Default none. */
    pausedItems?: Record<string, readonly string[]>;
    canWrite?: boolean;
    /** Extra permissions the caller holds, as the grant would carry them. */
    extras?: Record<string, boolean | string>;
    /**
     * Your manifest: `canExtra` / `extraValue` then follow the exact runtime
     * rules ({@link resolveExtras}), and `deveye.notify` refuses, as the host
     * does, a module that did not declare `'notify'`. Without it no extra is
     * declared, so every key answers `false` / `''`, owner or not, and no
     * capability is checked.
     */
    manifest?: Pick<FeatureManifest, 'extraPermissions' | 'nativeCapabilities'>;
    /** What `deveye.notify.hasRoute` answers. Default true. */
    hasRoute?: boolean;
    /** What `deveye.notify.send` resolves (no usable channel: false). Default true; recorded either way. */
    notifyAccepted?: boolean;
    /** What `ctx.origins` answers. Default `https://deveye.test` / `https://public.deveye.test` / `https://site.deveye.test`. */
    origins?: SdkOrigins;
    /** What `ctx.net` answers. Default: every fetch rejects, a test never reaches the network by accident. */
    net?: SdkNet;
    /** The channel ids `deveye.notify.liveChannels` lists. Default none. */
    liveChannels?: readonly number[];
    /** Devices `deveye.devices` reveals. Default none listed, any id authorized. */
    devices?: readonly SdkDevice[];
    /**
     * `deveye.devices.authorize` refuses any `extras`: the caller lacks them
     * on every device (`true`) or on these ones. Default false.
     */
    refuseDeviceExtras?: boolean | readonly string[];
    /**
     * `deveye.devices.authorize` refuses `level: 'write'`: the caller only
     * reads every device (`true`) or these ones. Default false.
     */
    readOnlyDevices?: boolean | readonly string[];
    /** What `deveye.agents.dockerRun` resolves. Default success. */
    dockerRun?: DevEyeFacade['agents']['dockerRun'];
    /** What `deveye.agents.dockerInventory` resolves. Default null (no answer). */
    dockerInventory?: DevEyeFacade['agents']['dockerInventory'];
    /** What `deveye.agents.packageInventory` resolves. Default null (no answer). */
    packageInventory?: DevEyeFacade['agents']['packageInventory'];
    /** What `deveye.agents.archiveFolder` streams, by device id. Default none: the stream throws. */
    archives?: Readonly<Record<string, TestFolderArchive | Error>>;
    /** What `deveye.agents.openTcp` resolves. Default a rejection, as for an offline device. */
    openTcp?: DevEyeFacade['agents']['openTcp'];
    /** Instants `deveye.telemetry.snapshot` answers (matched within a second). Default none. */
    snapshots?: readonly SdkTelemetrySnapshot[];
    /** Override facade members entirely when the defaults are not enough. */
    deveye?: Partial<DevEyeFacade>;
    /**
     * What `secrecy.isUnlocked` answers. Default true. When false, the
     * `'session'` cipher is sealed too (`decrypt` throws `locked`,
     * `tryDecrypt` answers null), exactly like the app's session tier in a
     * locked session; the `'server'` cipher stays the identity.
     */
    unlocked?: boolean;
    /** What `secrecy.isPasswordProtected` answers. Default true. */
    passwordProtected?: boolean;
    /** The current key of the workspace's browser tier: what `clientTier.assertFresh` accepts. Default 1. */
    clientKid?: number;
    /** Whether the server keeps a copy of that key: what `clientTier.current` answers with it. Default false. */
    clientKeyHeld?: boolean;
    /** The caller's role restrictions on items, by item id. Default none. */
    itemRestrictions?: Readonly<Record<string, ItemAccess>>;
    /**
     * Extra permissions overridden on one item, by item id then key. What
     * `items.canExtra` answers there; elsewhere it follows `extras`.
     */
    itemExtras?: Readonly<Record<string, Readonly<Record<string, boolean>>>>;
    /**
     * Items projected INTO the workspace, as `itemId → home workspace id`.
     * Default none: every item is at home. `sharing.scope().cipherFor` is the
     * identity cipher either way.
     */
    shares?: Readonly<Record<string, number>>;
    /** The feature's domains, every workspace mixed: `ctx.domains` answers for the active one. Default none. */
    domains?: readonly SdkDomain[];
    /** The named contracts the host holds (`ctx.providers.get(key)`). */
    providers?: Readonly<Record<string, unknown>>;
}

export function createTestContext<Repo = undefined>(
    overrides: TestContextOverrides<Repo> = {}
): TestContext<Repo> {
    const recorded: RecordedContextCalls = {
        notifications: [],
        liveMessages: [],
        audits: [],
        agentRequests: [],
        archiveRequests: [],
        pinnedInstants: [],
        livePublishes: [],
        accountChanges: [],
        pendingChanges: 0,
        progress: [],
        cursorSeats: []
    };
    const isOwner = overrides.isOwner ?? true;
    const workspaceId = overrides.workspaceId ?? 1;
    const canWrite = overrides.canWrite ?? true;
    const pauses = memoryPauses(overrides.pausedItems);
    const deveye: DevEyeFacade = {
        notify: recordingNotify(
            recorded,
            overrides.hasRoute ?? true,
            overrides.notifyAccepted ?? true,
            overrides.liveChannels ?? [],
            overrides.manifest?.nativeCapabilities
        ),
        mail: { listAccounts: () => Promise.resolve([]) },
        members: {
            list: () =>
                Promise.resolve([
                    { userId: overrides.userId ?? 1, name: 'Test', isOwner: true, color: null }
                ])
        },
        workspaces: { list: () => Promise.resolve(overrides.workspaces ?? []) },
        devices: recordingDevices(
            overrides.devices ?? [],
            overrides.refuseDeviceExtras ?? false,
            overrides.readOnlyDevices ?? false
        ),
        telemetry: recordingTelemetry(recorded, overrides.snapshots ?? []),
        agents: recordingAgents(recorded, overrides),
        accounts: {
            me: () =>
                Promise.resolve(
                    overrides.account ?? {
                        id: overrides.userId ?? 1,
                        email: `user${overrides.userId ?? 1}@deveye.test`,
                        username: `user${overrides.userId ?? 1}`,
                        isAdmin: overrides.isAdmin ?? false,
                        canModerate: overrides.isAdmin ?? false,
                        e2e: false,
                        suspended: false,
                        created: 0
                    }
                )
        },
        // The app's rules: its own usage for anyone, any account's for a global administrator.
        usage: {
            of: async (userId) => {
                if (userId !== (overrides.userId ?? 1) && !overrides.isAdmin) {
                    throw new FeatureError('forbidden', 'administrators only');
                }
                return usageLookup(overrides.accountUsage ?? [])(userId);
            },
            ofMany: async (userIds) => {
                if (!overrides.isAdmin) throw new FeatureError('forbidden', 'administrators only');
                const known = overrides.accountUsage ?? [];
                return userIds.flatMap((id) => known.filter((u) => u.userId === id));
            }
        },
        ...overrides.deveye
    };
    const restrictions = new Map<string, ItemAccess>(
        Object.entries(overrides.itemRestrictions ?? {})
    );
    const extras = resolveExtras(
        overrides.manifest?.extraPermissions,
        isOwner,
        overrides.extras ?? {}
    );
    const homes = new Map<string, number>(Object.entries(overrides.shares ?? {}));
    const forgotten: string[] = [];
    const orders: { itemId: string; order: number }[] = [];
    return {
        recorded,
        forgotten,
        secrecy: {
            isUnlocked: () => Promise.resolve(overrides.unlocked ?? true),
            isPasswordProtected: () => Promise.resolve(overrides.passwordProtected ?? true),
            // Un ticket lisible tel quel : le harnais ne signe rien, il
            // sérialise, et `createTestServiceDeps().secrecy.redeem` relit.
            ticket: (payload) =>
                Promise.resolve(
                    `ticket:${JSON.stringify({ userId: overrides.userId ?? 1, workspaceId, payload, unlocked: overrides.unlocked ?? true })}`
                ),
            // Only a ticket this caller minted, in this workspace, reads back.
            redeem: (ticket) => {
                if (!ticket.startsWith('ticket:')) return Promise.resolve(null);
                const parsed = JSON.parse(ticket.slice('ticket:'.length)) as {
                    userId: number;
                    workspaceId: number;
                    payload: unknown;
                };
                const mine =
                    parsed.userId === (overrides.userId ?? 1) && parsed.workspaceId === workspaceId;
                return Promise.resolve(mine ? { payload: parsed.payload } : null);
            }
        },
        keys: {
            sealBytes: (plain) => `sealed:${Buffer.from(plain).toString('base64')}`,
            openBytes: () => null,
            derive: fakeDerive,
            ref: fakeRef
        },
        live: {
            publish(event, payload) {
                recorded.livePublishes.push({ workspaceId, event, payload });
            },
            // No browser socket here, as in a test of the real host: nobody to seat.
            joinCursors(key, opts) {
                recorded.cursorSeats.push({ key, sealed: opts?.sealed === true });
                return Promise.resolve(null);
            },
            leaveCursors: () => undefined,
            accountChanged(userId) {
                recorded.accountChanges.push(userId);
            },
            pendingChanged() {
                recorded.pendingChanges++;
            }
        },
        quota: {
            ...pauses,
            limit: (key) => Promise.resolve(overrides.quotaLimits?.[key] ?? null),
            paid: () => Promise.resolve(overrides.paid ?? true),
            // The exact rule of the app: never counted when unlimited, refused
            // once the count AFTER creation passes the limit.
            async assert(key, countAfter) {
                const limit = overrides.quotaLimits?.[key];
                if (limit === undefined) return;
                const count = await countAfter(overrides.ownerWorkspaceIds ?? [workspaceId]);
                if (count > limit) {
                    throw new FeatureError('quota_exceeded', `quota « ${key} » reached`, {
                        key,
                        limit
                    });
                }
            },
            usage: usageIn(
                overrides.quotas,
                overrides.repo as Repo,
                overrides.quotaLimits,
                overrides.ownerWorkspaceIds ?? [workspaceId]
            ),
            assertActive: (key, itemId) => assertActiveIn(pauses, key, itemId)
        },
        items: {
            restrictions: () => Promise.resolve(restrictions),
            // The app's rule: the item's override replaces the feature level,
            // in both directions; without one, the feature level decides.
            assert(itemId, level = 'read') {
                const restriction = restrictions.get(itemId);
                if (restriction === 'none') {
                    return Promise.reject(new FeatureError('forbidden', 'item hidden'));
                }
                if (level === 'write' && restriction === 'read') {
                    return Promise.reject(new FeatureError('forbidden', 'item read-only'));
                }
                if (level === 'write' && restriction === undefined && !canWrite) {
                    return Promise.reject(new FeatureError('forbidden', 'write required'));
                }
                return Promise.resolve();
            },
            canExtra(itemId, key) {
                return Promise.resolve(
                    overrides.itemExtras?.[itemId]?.[key] ?? extras.canExtra(key)
                );
            },
            forget(itemId) {
                forgotten.push(itemId);
                return Promise.resolve();
            }
        },
        sharing: {
            scope: () =>
                Promise.resolve({
                    foreignIds: new Set(homes.keys()),
                    homeOf: (itemId) => homes.get(itemId) ?? null,
                    cipherFor: () => Promise.resolve(identityCipher),
                    orderOf: (itemId) =>
                        homes.has(itemId)
                            ? (orders.find((o) => o.itemId === itemId)?.order ?? 0)
                            : null
                }),
            setOrder: (itemId, order) => {
                orders.push({ itemId, order });
                return Promise.resolve();
            }
        },
        userId: overrides.userId ?? 1,
        workspaceId,
        workspace: { id: workspaceId, kind: overrides.kind ?? 'personal', name: 'Test' },
        isOwner,
        isAdmin: overrides.isAdmin ?? false,
        canWrite: overrides.canWrite ?? true,
        ...extras,
        repo: overrides.repo as Repo,
        store: memoryStore(),
        cipher: (mode) =>
            mode === 'session' && overrides.unlocked === false ? sealedCipher : identityCipher,
        clientTier: {
            assertFresh(blob) {
                const kid = sealedKid(blob);
                if (kid === null) {
                    return Promise.reject(
                        new FeatureError('validation', 'Not a cell of the browser tier')
                    );
                }
                if (kid !== (overrides.clientKid ?? 1)) {
                    return Promise.reject(
                        new FeatureError(
                            'conflict',
                            'This cell is sealed under an older key',
                            STALE_KEY_DETAILS
                        )
                    );
                }
                return Promise.resolve();
            },
            current: () =>
                Promise.resolve({
                    kid: overrides.clientKid ?? 1,
                    held: overrides.clientKeyHeld ?? false
                })
        },
        deveye,
        transport: {
            subscribeSync: () => undefined,
            unsubscribeSync: () => undefined,
            sendSyncChunk: () => 0,
            syncChunkBuffered: () => 0
        },
        domains: {
            list: () => Promise.resolve(memoryDomains(overrides.domains ?? []).in(workspaceId)),
            get: (id) =>
                Promise.resolve(
                    memoryDomains(overrides.domains ?? [])
                        .in(workspaceId)
                        .find((d) => d.id === id) ?? null
                ),
            verified: () =>
                Promise.resolve(
                    memoryDomains(overrides.domains ?? [])
                        .in(workspaceId)
                        .filter((d) => d.verified)
                )
        },
        providers: fakeProviders(overrides.providers ?? {}),
        audit: (entry) => {
            recorded.audits.push({ action: entry.action, description: entry.description });
        },
        logger: silentLogger,
        requestId: 'test',
        progress: (update) => {
            recorded.progress.push(update);
        },
        origins: overrides.origins ?? {
            app: 'https://deveye.test',
            public: 'https://public.deveye.test',
            site: 'https://site.deveye.test'
        },
        net: overrides.net ?? {
            fetch: (input) =>
                Promise.reject(
                    new Error(`ctx.net.fetch(${String(input)}): pass a fake network to the harness`)
                )
        }
    };
}

export interface RecordedServiceCalls extends RecordedCalls {
    /** Every `createTicker` call, so a test drives ticks by hand: `await tickers[0].tick()`. */
    tickers: { intervalMs: number; tick(): Promise<void> }[];
    /** Workspaces passed to `live.changed`, in order. */
    liveChanges: number[];
    /** `live.changed` calls that named topics, as `{ workspaceId, topics }` (a bare beat is not listed here). */
    liveTopicChanges: { workspaceId: number; topics: readonly string[] }[];
    /** Emails `accountMail.send` and `sendToModerators` accepted, with the address they went to. */
    mails: { userId: number; to: string; message: SdkAccountMailMessage }[];
    /** What `alertInstance` raised, in order, keys as the module gave them. */
    instanceAlerts: SdkInstanceAlert[];
    /** The operations opened through `tasks.open`, in order, each with what the service then said of it. */
    tasks: RecordedTask[];
}

/** One operation a service opened, as a test reads it. `cancel` is the callback it gave: call it to play "Annuler". */
export interface RecordedTask extends Omit<SdkTaskOpening, 'cancel'> {
    id: string;
    cancel?: () => void | Promise<void>;
    updates: CommandProgress[];
    /** `null` while it runs. */
    outcome:
        | { state: 'done'; note?: string }
        | { state: 'failed'; message: string; code: ErrorCode }
        | { state: 'cancelled' }
        | null;
}

export interface TestServiceDeps<Repo> extends FeatureServiceDeps<Repo> {
    recorded: RecordedServiceCalls;
    /** One in-memory store per workspace touched, keyed by workspace id. */
    stores: Map<number, TestFeatureStore>;
}

export interface TestServiceOverrides<Repo> {
    repo?: Repo;
    /** Your manifest: `deveyeFor(...).notify` then refuses, as the host does, a module that did not declare `'notify'`. */
    manifest?: Pick<FeatureManifest, 'nativeCapabilities'>;
    /** What `listWorkspaceIds` answers. Default `[1]`. */
    workspaceIds?: readonly number[];
    /** Devices every workspace reveals. Default none. */
    devices?: readonly SdkDevice[];
    /** What `membersFor(workspaceId).list()` answers, by workspace id. Default none. */
    members?: Readonly<Record<number, Awaited<ReturnType<DevEyeFacade['members']['list']>>>>;
    /** What `deps.agents.dockerRun` resolves. Default success. */
    dockerRun?: DevEyeFacade['agents']['dockerRun'];
    /** What `deps.agents.dockerInventory` resolves. Default null (no answer). */
    dockerInventory?: DevEyeFacade['agents']['dockerInventory'];
    /** What `deps.agents.packageInventory` resolves. Default null (no answer). */
    packageInventory?: DevEyeFacade['agents']['packageInventory'];
    /** What `deps.agents.archiveFolder` streams, by device id. Default none: the stream throws. */
    archives?: Readonly<Record<string, TestFolderArchive | Error>>;
    /** What `deps.agents.openTcp` resolves. Default a rejection, as for an offline device. */
    openTcp?: DevEyeFacade['agents']['openTcp'];
    /** What `deps.access` answers. Default: every member holds every right. */
    access?: Partial<FeatureServiceDeps['access']>;
    /** The accounts `deps.accounts` knows, and `deps.accountMail` writes to. Default none. */
    accounts?: readonly SdkAccount[];
    /** What `deps.accountMail.configured` answers. Default true. */
    mailConfigured?: boolean;
    /** The plan's limits `deps.quotaFor` applies, by YOUR quota key. Default none (unlimited). */
    quotaLimits?: Record<string, number>;
    /** What `quotaFor(...).paid()` answers. Default true, a self-hosted instance. */
    paid?: boolean;
    /** What `deps.objects(...)` returns. Default one {@link memoryObjectStore} for every `localDir`. */
    objects?: SdkObjectStore;
    /** Your server's `quotas`: `quotaFor(...).usage` counts through them. */
    quotas?: FeatureServer<Repo>['quotas'];
    /** What `deps.usage` knows, by account. Default none. */
    accountUsage?: readonly SdkAccountUsage[];
    /** The items the plan holds paused (`deps.pauses`), by YOUR `stock` quota key. Default none. */
    pausedItems?: Record<string, readonly string[]>;
    /** What `deveyeFor(...).notify.hasRoute` answers. Default true. */
    hasRoute?: boolean;
    /** What `deveyeFor(...).notify.send` resolves. Default true; recorded either way. */
    notifyAccepted?: boolean;
    /** The channel ids `deveyeFor(...).notify.liveChannels` lists. Default none. */
    liveChannels?: readonly number[];
    /** What `deps.origins` answers. Default `https://deveye.test` / `https://public.deveye.test` / `https://site.deveye.test`. */
    origins?: SdkOrigins;
    /** Instants `telemetry.snapshot` answers (matched within a second). Default none. */
    snapshots?: readonly SdkTelemetrySnapshot[];
    /** What `geo.country` answers, by client address. Default none: every address is unknown. */
    countries?: Readonly<Record<string, string>>;
    /** The feature's domains, every workspace mixed. Default none. */
    domains?: readonly SdkDomain[];
    /** The named contracts the host holds (`deps.providers.get(key)`). */
    providers?: Readonly<Record<string, unknown>>;
}

/**
 * The service twin of {@link createTestContext}: sessionless, so no session
 * cipher and no `'session'` rows, exactly like the app. Tickers never start on
 * their own; the test calls `recorded.tickers[i].tick()` when it wants a beat.
 */
export function createTestServiceDeps<Repo = undefined>(
    overrides: TestServiceOverrides<Repo> = {}
): TestServiceDeps<Repo> {
    const recorded: RecordedServiceCalls = {
        notifications: [],
        liveMessages: [],
        audits: [],
        agentRequests: [],
        archiveRequests: [],
        pinnedInstants: [],
        livePublishes: [],
        accountChanges: [],
        pendingChanges: 0,
        tickers: [],
        liveChanges: [],
        liveTopicChanges: [],
        mails: [],
        instanceAlerts: [],
        tasks: []
    };
    const stores = new Map<number, TestFeatureStore>();
    const sealedBytes = new Map<string, Uint8Array>();
    const notify = recordingNotify(
        recorded,
        overrides.hasRoute ?? true,
        overrides.notifyAccepted ?? true,
        overrides.liveChannels ?? [],
        overrides.manifest?.nativeCapabilities
    );
    const devices = recordingDevices(overrides.devices ?? []);
    const pauses = memoryPauses(overrides.pausedItems);
    const objects = overrides.objects ?? memoryObjectStore();
    return {
        recorded,
        stores,
        repo: overrides.repo as Repo,
        listWorkspaceIds: () => Promise.resolve([...(overrides.workspaceIds ?? [1])]),
        storeFor(workspaceId) {
            let store = stores.get(workspaceId);
            if (!store) {
                store = memoryStore();
                stores.set(workspaceId, store);
            }
            return store;
        },
        cipherFor: () => identityCipher,
        deveyeFor: () => ({ notify }),
        origins: overrides.origins ?? {
            app: 'https://deveye.test',
            public: 'https://public.deveye.test',
            site: 'https://site.deveye.test'
        },
        secrecy: {
            redeem: (ticket) => {
                if (!ticket.startsWith('ticket:')) return Promise.resolve(null);
                const parsed = JSON.parse(ticket.slice('ticket:'.length)) as {
                    userId: number;
                    workspaceId: number;
                    payload: unknown;
                    unlocked: boolean;
                };
                return Promise.resolve({
                    userId: parsed.userId,
                    workspaceId: parsed.workspaceId,
                    payload: parsed.payload,
                    cipher: {
                        server: identityCipher,
                        session: parsed.unlocked ? identityCipher : null
                    }
                });
            }
        },
        devicesFor: () => ({
            list: devices.list,
            isOnline: devices.isOnline,
            isPaused: devices.isPaused
        }),
        membersFor: (workspaceId) => ({
            list: () => Promise.resolve(overrides.members?.[workspaceId] ?? [])
        }),
        devices: {
            find: (id) =>
                Promise.resolve((overrides.devices ?? []).find((d) => d.id === id) ?? null),
            isOnline: devices.isOnline,
            isPaused: devices.isPaused
        },
        telemetry: recordingTelemetry(recorded, overrides.snapshots ?? []),
        geo: {
            country: (ip) => overrides.countries?.[ip] ?? null,
            attribution: { text: 'IP Geolocation by DB-IP', url: 'https://db-ip.com' }
        },
        tasks: {
            open(opening) {
                // The host's rule: the same keyed work, found again while it runs, is the same operation.
                const running =
                    opening.key === undefined
                        ? undefined
                        : recorded.tasks.find(
                              (t) =>
                                  t.outcome === null &&
                                  t.userId === opening.userId &&
                                  t.workspaceId === opening.workspaceId &&
                                  t.key === opening.key &&
                                  String(t.itemId ?? '') === String(opening.itemId ?? '')
                          );
                const task: RecordedTask = running ?? {
                    ...opening,
                    id: `task-${recorded.tasks.length + 1}`,
                    updates: [],
                    outcome: null
                };
                if (running) running.cancel = opening.cancel;
                else recorded.tasks.push(task);
                const settle = (outcome: NonNullable<RecordedTask['outcome']>): void => {
                    task.outcome ??= outcome;
                };
                return {
                    id: task.id,
                    progress: (update) => {
                        if (task.outcome === null) task.updates.push(update);
                    },
                    done: (note) =>
                        settle(note === undefined ? { state: 'done' } : { state: 'done', note }),
                    fail: (message, code = 'internal') =>
                        settle({ state: 'failed', message, code }),
                    cancelled: () => settle({ state: 'cancelled' })
                };
            }
        },
        live: {
            changed(workspaceId, topics) {
                recorded.liveChanges.push(workspaceId);
                if (topics) recorded.liveTopicChanges.push({ workspaceId, topics });
            },
            publish(workspaceId, event, payload) {
                recorded.livePublishes.push({ workspaceId, event, payload });
            },
            publishTo(workspaceId, userIds, event, payload) {
                recorded.livePublishes.push({ workspaceId, event, payload, userIds: [...userIds] });
            },
            accountChanged(userId) {
                recorded.accountChanges.push(userId);
            },
            pendingChanged() {
                recorded.pendingChanges++;
            }
        },
        quotaFor: () => ({
            ...pauses,
            limit: (key) => Promise.resolve(overrides.quotaLimits?.[key] ?? null),
            paid: () => Promise.resolve(overrides.paid ?? true),
            async assert(key, countAfter) {
                const limit = overrides.quotaLimits?.[key];
                if (limit === undefined) return;
                if ((await countAfter(overrides.workspaceIds ?? [1])) > limit) {
                    throw new FeatureError('quota_exceeded', `quota « ${key} » reached`, {
                        key,
                        limit
                    });
                }
            },
            usage: usageIn(
                overrides.quotas,
                overrides.repo as Repo,
                overrides.quotaLimits,
                overrides.workspaceIds ?? [1]
            ),
            assertActive: (key, itemId) => assertActiveIn(pauses, key, itemId)
        }),
        pauses,
        accounts: {
            find: (userId) =>
                Promise.resolve((overrides.accounts ?? []).find((a) => a.id === userId) ?? null),
            findByEmail: (email) =>
                Promise.resolve(
                    (overrides.accounts ?? []).find(
                        (a) => a.email === email.trim().toLowerCase()
                    ) ?? null
                ),
            list: (userIds) =>
                Promise.resolve((overrides.accounts ?? []).filter((a) => userIds.includes(a.id))),
            search: (query, limit) => {
                const needle = query.trim().toLowerCase();
                const id = /^\d+$/.test(needle) ? Number(needle) : null;
                const found = (overrides.accounts ?? [])
                    .filter(
                        (a) =>
                            needle === '' ||
                            a.id === id ||
                            a.username.toLowerCase().includes(needle) ||
                            a.email.toLowerCase().includes(needle)
                    )
                    .sort(
                        (a, b) =>
                            Number(b.id === id) - Number(a.id === id) ||
                            a.username.localeCompare(b.username)
                    );
                return Promise.resolve(
                    found.slice(0, Math.min(Math.max(1, Math.trunc(limit ?? 20)), 50))
                );
            },
            all: () => Promise.resolve([...(overrides.accounts ?? [])])
        },
        usage: {
            of: async (userId) => usageLookup(overrides.accountUsage ?? [])(userId),
            ofMany: async (userIds) => {
                const known = overrides.accountUsage ?? [];
                return userIds.flatMap((id) => known.filter((u) => u.userId === id));
            }
        },
        accountMail: {
            configured: overrides.mailConfigured ?? true,
            send(userId, message) {
                if (overrides.mailConfigured === false) {
                    return Promise.reject(new FeatureError('conflict', 'no mail transport'));
                }
                const to = (overrides.accounts ?? []).find((a) => a.id === userId)?.email;
                if (to === undefined) {
                    return Promise.reject(
                        new FeatureError('not_found', `account ${userId} unknown`)
                    );
                }
                recorded.mails.push({ userId, to, message });
                return Promise.resolve(to);
            },
            sendToModerators(message) {
                if (overrides.mailConfigured === false) {
                    return Promise.reject(new FeatureError('conflict', 'no mail transport'));
                }
                const moderators = (overrides.accounts ?? []).filter(
                    (a) => a.canModerate && !a.suspended
                );
                for (const a of moderators) {
                    recorded.mails.push({ userId: a.id, to: a.email, message });
                }
                return Promise.resolve(moderators.map((a) => a.email));
            }
        },
        audit: (entry) => {
            recorded.audits.push({ action: entry.action, description: entry.description });
        },
        agents: recordingAgents(recorded, overrides),
        objects: () => objects,
        access: {
            feature: overrides.access?.feature ?? (() => Promise.resolve({ ok: true })),
            device: overrides.access?.device ?? (() => Promise.resolve({ ok: true }))
        },
        // A fake wrapper: the sealed string is a handle to the bytes, and an
        // unknown handle opens to `null` exactly like a tampered blob would.
        keys: {
            sealBytes(plain) {
                const handle = `sealed:${sealedBytes.size}`;
                sealedBytes.set(handle, Uint8Array.from(plain));
                return handle;
            },
            openBytes: (sealed) => sealedBytes.get(sealed) ?? null,
            derive: fakeDerive,
            ref: fakeRef
        },
        domains: {
            findByHost: (host) =>
                Promise.resolve(memoryDomains(overrides.domains ?? []).byHost(host)),
            get: (workspaceId, id) =>
                Promise.resolve(
                    memoryDomains(overrides.domains ?? [])
                        .in(workspaceId)
                        .find((d) => d.id === id) ?? null
                ),
            listVerified: (workspaceId) =>
                Promise.resolve(
                    memoryDomains(overrides.domains ?? [])
                        .in(workspaceId)
                        .filter((d) => d.verified)
                )
        },
        providers: fakeProviders(overrides.providers ?? {}),
        alertInstance(alert) {
            recorded.instanceAlerts.push(alert);
        },
        createTicker({ intervalMs, tick }) {
            recorded.tickers.push({ intervalMs, tick });
            return { start: () => undefined, stop: () => undefined };
        },
        logger: silentLogger
    };
}

/** A domain row for a test, verified by default. */
export function testDomain(over: Partial<SdkDomain> & { id: number; host: string }): SdkDomain {
    return {
        workspaceId: 1,
        token: 'a'.repeat(32),
        verified: true,
        verifiedAt: 1,
        planPaused: false,
        ...over
    };
}

/** An in-memory {@link SdkObjectStore}, with its objects exposed for assertions. */
export interface MemoryObjectStore extends SdkObjectStore {
    readonly objects: Map<string, Buffer>;
}

function assertTestKey(key: string): void {
    if (!key || key.startsWith('/') || key.includes('\0') || key.split('/').includes('..')) {
        throw new Error(`invalid object key « ${key} »`);
    }
}

/**
 * The object store of the harness: `kind` says `'s3'` by default so a test
 * exercises the remote path; the spool is a real directory, since partial
 * uploads are written there with plain `fs`.
 */
export function memoryObjectStore(
    opts: { kind?: 'local' | 's3'; spoolDir?: string; ephemeralRoot?: string } = {}
): MemoryObjectStore {
    const objects = new Map<string, Buffer>();
    const spool = opts.spoolDir ?? path.join(os.tmpdir(), `deveye-spool-${process.pid}`);
    return {
        objects,
        kind: opts.kind ?? 's3',
        describe: () => 'mémoire',
        async put(key, body) {
            assertTestKey(key);
            const parts: Buffer[] = [];
            if (body instanceof Uint8Array) parts.push(Buffer.from(body));
            else for await (const chunk of body) parts.push(Buffer.from(chunk));
            const bytes = Buffer.concat(parts);
            objects.set(key, bytes);
            return { size: bytes.length };
        },
        async putFile(key, localPath) {
            assertTestKey(key);
            const bytes = await readFile(localPath);
            objects.set(key, bytes);
            await rm(localPath, { force: true });
            return { size: bytes.length };
        },
        async *get(key, range) {
            const bytes = objects.get(key);
            if (!bytes) throw new Error(`no object « ${key} »`);
            const start = range?.start ?? 0;
            const end = range?.end === undefined ? bytes.length : range.end + 1;
            yield bytes.subarray(start, end);
        },
        head: (key) => {
            const bytes = objects.get(key);
            return Promise.resolve(bytes ? { size: bytes.length } : null);
        },
        async *list(prefix) {
            for (const [key, bytes] of [...objects]) {
                if (key.startsWith(prefix)) yield { key, size: bytes.length };
            }
        },
        delete: (key) => {
            objects.delete(key);
            return Promise.resolve();
        },
        deletePrefix: (prefix) => {
            if (!prefix.endsWith('/')) throw new Error(`prefix « ${prefix} » must end with /`);
            for (const key of [...objects.keys()]) if (key.startsWith(prefix)) objects.delete(key);
            return Promise.resolve();
        },
        spoolDir: () => spool,
        ephemeralRoot: () => Promise.resolve(opts.ephemeralRoot ?? null)
    };
}

/**
 * What the `domains` hooks of a server entry receive, in memory: identity
 * cipher, one store per workspace, and lookups that find nothing unless `dns`
 * says otherwise.
 */
export function createTestDomainsContext<Repo = undefined>(
    overrides: {
        repo?: Repo;
        dns?: Partial<SdkDns>;
        origins?: SdkOrigins;
    } = {}
): FeatureDomainsContext<Repo> {
    const stores = new Map<number, TestFeatureStore>();
    const sealedBytes = new Map<string, Uint8Array>();
    return {
        repo: overrides.repo as Repo,
        origins: overrides.origins ?? {
            app: 'https://deveye.test',
            public: 'https://public.deveye.test',
            site: 'https://site.deveye.test'
        },
        cipherFor: () => identityCipher,
        storeFor(workspaceId) {
            let store = stores.get(workspaceId);
            if (!store) {
                store = memoryStore();
                stores.set(workspaceId, store);
            }
            return store;
        },
        keys: {
            sealBytes: (plain) => {
                const handle = `sealed:${sealedBytes.size}`;
                sealedBytes.set(handle, Uint8Array.from(plain));
                return handle;
            },
            openBytes: (sealed) => sealedBytes.get(sealed) ?? null,
            derive: fakeDerive,
            ref: fakeRef
        },
        dns: { ...emptyDns, ...overrides.dns },
        logger: silentLogger
    };
}
