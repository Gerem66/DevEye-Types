import type { ComponentType, ReactNode } from 'react';

/**
 * Client-side SDK contracts: what your package's `./client` entry exports and
 * what your components receive.
 *
 * Your client code imports its runtime helpers (UI kit, `useResource`,
 * `featureApi`, live hooks, permissions) from `deveye-sdk-client`, which the
 * app provides when your module is compiled in. This file only carries the
 * shapes both sides must agree on.
 */

/**
 * The scope a settings panel is opened for. An item id is text, whatever key
 * the feature's own table uses: a row-keyed feature reads it back with
 * `Number(...)`, a device is a UUID as it stands. A `record` is a row the
 * feature opens on its own sheet without it being an item (an invoice, whose
 * client is the item): its tabs are `manifest.settings.record`.
 */
export type SdkSettingsScope =
    | { kind: 'feature' }
    | { kind: 'item'; itemId: string; itemLabel: string }
    | { kind: 'record'; recordId: string; recordLabel: string };

export interface SettingsPanelProps {
    scope: SdkSettingsScope;
    /** Caller has `write` on the feature. Render read-only when false. */
    canWrite: boolean;
    /**
     * Closes the settings dialog, nothing more. For a gesture best followed on
     * the screen underneath (a full resync whose progress the item's view
     * draws). Not a substitute for saving: every other change applies in place.
     */
    close(): void;
    /**
     * The item being configured no longer exists here (deleted, moved to
     * another workspace): the shell closes, then the view that opened it
     * leaves the item. The scope it was opened on is gone, and the shell would
     * otherwise fall back to the feature's own tabs under the item's name.
     */
    gone(): void;
}

export interface FeatureViewProps {
    /** Closes the full view (the popup over the grid). */
    closeFeature(): void;
}

/** Props of {@link FeatureClient.AccountView}. */
export interface AccountViewProps {
    close(): void;
    /** The viewer is a global administrator of this DevEye. */
    isAdmin: boolean;
    /** The hint a sign-up carried (`manifest.accountEntry.signupHint`) or `openAccountView` passed, delivered once. */
    hint?: string;
}

/**
 * The browser tier, as `featureApi(manifest).clientCipher()` hands it to your
 * client: cells sealed and opened on this device, with a key the server does
 * not use. Declare the columns that hold them (`FeatureServer.clientTier`).
 *
 * Ask for it at each gesture and keep nothing: an account that asks for its
 * password on every action is prompted here, and a cipher kept around would
 * skip that. A key can also be renewed under an open view: seal and send
 * inside `withClientKey`, which seals again under the new one.
 *
 * No cipher is handed out while the account has a recovery code that does not
 * cover its keys: what you sealed would be lost with a forgotten password.
 * The person is asked to note a new code first, and the call resolves once
 * they have.
 */
export interface ClientCipher {
    /** Seals under the current key. `label` says what the cell holds in your feature, as declared. */
    seal(plain: string, label: string): Promise<string>;
    /** Throws on a cell this device does not open. */
    open(blob: string, label: string): Promise<string>;
    /**
     * `null` for a cell this device does not open: one sealed under a key it
     * does not hold, or one that is not a cell.
     */
    tryOpen(blob: string, label: string): Promise<string | null>;
    /**
     * Whether a cell is sealed under a key that no longer exists: one a
     * shared workspace gave up once no member held it. Nothing will open it
     * again, on this device or another: that is when to offer deleting what
     * it held. A cell `tryOpen` returns `null` for without this being true
     * may open later. Never true under an account's own keys: one lost with a
     * forgotten password sealed nothing, since no cipher is handed out on a
     * key the recovery code does not cover.
     */
    isLost(blob: string): boolean;
    /** Who else could open what this cipher seals. Say no more than it does. */
    protection: ClientKeyProtection;
}

/** The cipher of one item's own key, as `newItemKey` and `openItemKey` of `deveye-sdk-client` hand it. */
export type { ItemCipher } from '../crypto/itemKey';

/**
 * Who, beside the people using the feature, could open what its browser tier
 * holds here.
 *
 * - `escrowed`: the server keeps a copy of the key. A shared workspace whose
 *   feature is not sealed end to end, an account without password-based
 *   encryption, and either one while cells are still being moved under a key
 *   the server does not hold.
 * - `zeroKnowledge`: a personal workspace whose account turned password-based
 *   encryption on. The key is wrapped by the password; the server keeps no
 *   copy.
 * - `endToEnd`: a shared workspace whose feature is sealed end to end
 *   (`manifest.clientTier.memberKeys`). Each member holds a copy sealed for
 *   its own identity; the server keeps none it can open.
 */
export type ClientKeyProtection = 'escrowed' | 'zeroKnowledge' | 'endToEnd';

/**
 * Where this tab stands with the key of your feature's browser tier
 * (`useClientKey`).
 *
 * - `ready`: the tab can seal and open. `rotating` while cells are still being
 *   moved under the current key.
 * - `locked`: the person has to act before this tab can use the key, and
 *   `ensure()` asks them: for the account's password when the tab does not
 *   hold it, or to note a new recovery code when the account's does not cover
 *   its keys yet.
 * - `waiting`: the feature is sealed end to end and no member has handed this
 *   account its copy yet. `holders` are the members who can, `since` when the
 *   wait started (seconds).
 * - `blocked`: nothing this tab does will open it. `passwordEncryption`: the
 *   account has no password-based encryption, so no copy can be sealed for it.
 *   `lost`: no copy opens any more. `unsupported`: this browser lacks the
 *   cryptography.
 */
export type ClientKeyStatus =
    | { state: 'ready'; protection: ClientKeyProtection; kid: number; rotating: boolean }
    | { state: 'locked' }
    | { state: 'waiting'; since: number | null; holders: readonly number[] }
    | { state: 'blocked'; reason: 'passwordEncryption' | 'unsupported' | 'lost' };

/**
 * Your package's `./client` export.
 */
export interface FeatureClient {
    /**
     * The card body on the home grid. NO props, like every native widget:
     * data comes from `useResource`, so the card and the full view share one
     * cache and refresh together.
     */
    Widget?: ComponentType;
    /** The full view, opened when the card expands. Required with `Widget` unless `manifest.accountOnly`. */
    Full?: ComponentType<FeatureViewProps>;
    /** The view `manifest.accountEntry` opens from the user menu. */
    AccountView?: ComponentType<AccountViewProps>;
    /**
     * One component per tab of `manifest.adminTabs`, by its id, drawn under
     * the header of the feature administration popup: no title of your own,
     * the popup names your feature and the tab. No props: the data comes from
     * `useResource`, and the commands it sends decide who may read what.
     */
    AdminTabs?: Readonly<Record<string, ComponentType>>;
    /**
     * The vignette shown on your card in the home grid's add market and on
     * your "About" sheet. Without one, the host draws a neutral module mark:
     * a card with no vignette among cards that have one reads as broken.
     *
     * Return SVG CHILDREN, not an `<svg>`: the host supplies the frame, a
     * 160 x 90 viewBox with the useful area at x 16 to 144 centred on y 45, so
     * every vignette shares one set of margins. Colour with the theme's CSS
     * variables (`var(--accent)`, `var(--text-muted)`), never a literal: an
     * accent colour is per-workspace, and a hardcoded one ignores the theme.
     * Draw the SHAPE of your screen, not your icon enlarged.
     */
    Art?: ComponentType;
    /**
     * Panels for the manifest's settings tabs that need one: `'general'`,
     * `'sources'`, `'encryption'`, and any custom tab id. Generic tabs
     * (`'notifications'`, `'permissions'`) need no panel.
     *
     * `'sharing'` is not a tab of yours: the shell draws its own sharing tab
     * for an item, and a panel under this id is appended below it, for a
     * gesture that extends sharing (Devices: enrolling the machine on a
     * remote instance too).
     */
    settingsPanels?: Readonly<Record<string, ComponentType<SettingsPanelProps>>>;
    /**
     * Whether a custom tab applies to this scope, for a tab that only means
     * something to some items (Mail's Access tab, for a mailbox the Mail
     * server hosts). Asked when the settings open, the tab hidden until the
     * answer. Omitted, every declared tab shows.
     */
    settingsTabApplies?(tabId: string, scope: SdkSettingsScope): Promise<boolean>;
    /**
     * The compact topbar widget declared by `manifest.topbarWidget`. Rendered
     * with NO props: everything it shows must come through YOUR feature's
     * commands, which the server authorizes against the caller's grants. The
     * host mounts it only for members whose role grants your feature, inside
     * a button that opens your feature: put nothing interactive in it.
     */
    TopbarWidget?: ComponentType;
    /**
     * Minutes the full view stays mounted (state preserved) after closing.
     * `0` = unmount immediately; omit = mounted forever.
     */
    cacheDurationMinutes?: number;
    /** Warm the full view at idle after load, when the card is placed. */
    preload?: boolean;
    /** Hold the password-encryption unlock alive while the full view is open. */
    holdSecrecy?: boolean;
    /**
     * Named contracts offered to the host's screens (see `sdk/providers.ts`),
     * the client twin of `FeatureService.providers`. The app looks a provider
     * up at render time and degrades cleanly when the module is absent.
     */
    providers?: Readonly<Record<string, unknown>>;
    /**
     * Copies or moves an item the server cannot read, for a copy plan that
     * answers `byClient` (see `SdkCopyPlan`): open it with the keys of this
     * browser, write it in the arrival workspace with your own commands, and
     * resolve with the id it was given there. The host asked for the
     * confirmation, drew the progress and holds the keys of both sides.
     */
    carryItem?(ctx: ItemCarryContext): Promise<string>;
    /**
     * Your part of the holder's data export that only this browser can open:
     * the client twin of `FeatureServer.accountExport`, for what your server
     * hooks counted with `leftToBrowser`. Called once per export, after the
     * holder typed their password. What you write goes to a second archive
     * the browser saves beside the server's, in the clear. Throw once you are
     * done to report what could not be written: the files already written
     * are kept, and the holder is told the archive is incomplete.
     */
    accountExport?(ctx: ClientAccountExportContext): Promise<void>;
}

/** See {@link FeatureClient.accountExport}. */
export interface ClientAccountExportContext {
    /** The workspaces the export covers: the holder's personal one, then the shared ones they own. */
    workspaces: readonly ClientExportWorkspace[];
    /** Whether the holder kept `files[key]` of your server declaration in the archive. */
    includes(filesKey: string): boolean;
    /**
     * Runs `run`, and once more with the session unlocked when it answered
     * `locked`. The holder is not asked again: their password opened this
     * export. A session the export unlocked is locked again once it is done.
     */
    unlocked<T>(run: () => Promise<T>): Promise<T>;
}

export interface ClientExportWorkspace {
    /** Send there with `featureApi(manifest).sendTo({ instanceId: null, workspaceId: id }, …)`. */
    id: number;
    kind: 'personal' | 'shared';
    /**
     * What opens your feature's browser tier there, and never seals; `null`
     * when this browser holds no key for it.
     */
    opener(): Promise<Pick<ClientCipher, 'open' | 'tryOpen'> | null>;
    /**
     * Writes a file under your feature's folder of this workspace, the same
     * folder as in the server's archive: both unpack into one tree. The host
     * makes the path safe and tells two files of the same name apart. `mtime`
     * in epoch seconds.
     */
    file(
        path: string,
        bytes: Uint8Array | AsyncIterable<Uint8Array>,
        opts?: { mtime?: number }
    ): Promise<void>;
}

/** See {@link FeatureClient.carryItem}. */
export interface ItemCarryContext {
    itemId: string;
    /**
     * Where the item goes: a workspace of this instance or of another one the
     * account is signed in to. Send there with `featureApi(manifest).sendTo`.
     */
    to: { instanceId: number | null; workspaceId: number };
    /** The browser tier of the workspace the item lives in: what opens it. */
    here: ClientCipher;
    /**
     * The browser tier of the arrival. `null` when the arrival holds none (a
     * shared workspace): write the item for the server to read, the person
     * was told so before confirming.
     */
    there: ClientCipher | null;
    /** A move: remove the item here once it is written there, and not before. */
    leave: boolean;
    /**
     * Runs what you send to the arrival, and once more after the password
     * prompt of the account there when it answered `locked`.
     */
    unlockedThere<T>(run: () => Promise<T>): Promise<T>;
    /** Aborted when the person cancels: stop between two steps and remove what you wrote there. */
    signal: AbortSignal;
    /** How far the work is, from 0 to 1. */
    report(value: number): void;
}

/**
 * A monitored service, as the Uptime client provider hands it to the host.
 * Deliberately a subset of the module's own contract: what a linked-service
 * block needs, and nothing the module may want to change later.
 */
/**
 * One figure of a project's dashboard tile. The module formats it, the host only
 * places it: neither has to know the other's vocabulary.
 */
export interface SdkTileMetric {
    /** Stable key of the figure inside its tile, so the host never orders by accident. */
    key: string;
    label: string;
    /** Already formatted by the module (« 1 240 », « 99,95 % », « il y a 3 h »). */
    value: string;
    /** What the theme must say of this value. Never a colour. */
    tone?: 'neutral' | 'accent' | 'good' | 'warn' | 'bad';
}

/**
 * What a module answers about ONE of its items, for a dashboard tile. Always one
 * entry per id asked for, so the host never has to guess which one is missing.
 */
export interface SdkTileSummary {
    itemId: number;
    /** The item's name; the host makes it the tile's heading. */
    title: string;
    /** Two or three figures, never more: a tile is not a screen. */
    metrics: readonly SdkTileMetric[];
    /**
     * Why it cannot be measured, in one sentence (item gone, token revoked,
     * monitoring off). The host shows it inside the tile and does NOT turn it
     * into a screen error: a dashboard shows what it can.
     */
    unavailable?: string;
}

export interface UptimeLinkedService {
    id: number;
    name: string;
    url: string;
    enabled: boolean;
    /** Its owner's plan holds it paused: nothing is measured until the limit rises. */
    planPaused: boolean;
    /** Projected here from another workspace. */
    foreign?: boolean;
    status: string;
    lastCheckedAt: number | null;
    ratio24h: number | null;
    ratio7d: number | null;
    ratio30d: number | null;
}

/** One bucket of a service's availability history. */
export interface UptimeHistoryPoint {
    at: number;
    checks: number;
    upChecks: number;
    avgMs: number | null;
    minMs: number | null;
    maxMs: number | null;
}

export type UptimeHistoryResolution = 'raw' | 'hour' | 'day';

/**
 * What the Devices module offers the app's own screens (`DEVICES_CLIENT_PROVIDER`):
 * the workspace's devices as a live store, and the compact tile of one of them.
 * Without the module the home places no device and the topbar counts none.
 */
export interface DevicesClientProvider {
    /** The active workspace's devices, refreshed by the `devices` live topic. */
    useDevices(): { devices: readonly SdkDeviceSummary[]; loading: boolean; error: string | null };
    refreshDevices(): void;
    /** Forgets every loaded device (the app calls it when the session ends). */
    resetDevices(): void;
    DeviceWidget: ComponentType<{ deviceId: string; hideStatus?: boolean }>;
}

/** What the app's screens need of a device: identity and liveness, never the report. */
export interface SdkDeviceSummary {
    id: string;
    name: string;
    online: boolean;
    status: string;
    platform: string;
}

/**
 * What the Uptime module offers the host's screens under
 * `UPTIME_CLIENT_PROVIDER`: the availability strip, the ratios, the history
 * hook feeding the strip, the workspace's services, and the feature's own
 * service dialog.
 */
export interface UptimeClientProvider {
    /** The workspace's services, as `uptime.list` returns them. */
    listServices(): Promise<readonly UptimeLinkedService[]>;
    /**
     * The given services, summarised for a project's dashboard tile. ONE round
     * trip whatever their number: a dashboard that opened one per tile would
     * cost far more than the figures are worth. An id the caller cannot read,
     * or that is gone, comes back `unavailable`, never as a throw.
     */
    summarize(serviceIds: readonly number[]): Promise<readonly SdkTileSummary[]>;
    /**
     * A service's history for the strip. `stamp` is what re-reads it (pass
     * `service.lastCheckedAt`); no timer.
     */
    useServiceHistory(
        id: number,
        stamp: number | null
    ): {
        points: UptimeHistoryPoint[];
        resolution: UptimeHistoryResolution;
        axis: { from: number; to: number };
    };
    /** The availability strip over a window. */
    StatusBars: ComponentType<{
        points: UptimeHistoryPoint[];
        from: number;
        to: number;
        resolution: UptimeHistoryResolution;
        /** Rendered facing the legend (the ratios, typically). */
        trailing?: ReactNode;
    }>;
    /** The three-window availability ratios of a service. */
    Ratios: ComponentType<{ service: UptimeLinkedService; compact?: boolean }>;
    /** The feature's service form, to declare a new service from a project. */
    ServiceDialog: ComponentType<{
        open: boolean;
        onClose: () => void;
        onSaved: (service: UptimeLinkedService) => void;
    }>;
}

/**
 * A database of the workspace, as the Databases client provider lists it for
 * a project's "add a database" picker. Deliberately a subset of the module's
 * own contract: what a picker shows, and nothing the module may change later.
 */
export interface DatabaseLinkedCandidate {
    id: number;
    name: string;
    /** Projected here from another workspace. */
    foreign?: boolean;
    /** The engine as the module labels it (« MySQL », « PostgreSQL »). */
    engineLabel: string;
    /** How many projects of the workspace already use it. */
    projectCount: number;
}

/**
 * What the Databases module offers the host's screens under
 * `DATABASE_CLIENT_PROVIDER`: the workspace's databases, a linked database
 * rendered in full inside a project's tab, and the feature's own dialog.
 */
export interface DatabaseClientProvider {
    /** The workspace's databases, as `database.list` returns them. */
    listDatabases(): Promise<readonly DatabaseLinkedCandidate[]>;
    /**
     * The given databases, summarised for a project's dashboard tile. ONE round
     * trip whatever their number: a dashboard that opened one per tile would
     * cost far more than the figures are worth. An id the caller cannot read,
     * or that is gone, comes back `unavailable`, never as a throw.
     */
    summarize(databaseIds: readonly number[]): Promise<readonly SdkTileSummary[]>;
    /**
     * A database linked to a project, shown in full: header (name, address,
     * actions, its own settings button), state, alerts, table explorer. Loads
     * itself by `database.get`, follows the feature's invalidations, and
     * renders the host's "unlink" as its trailing action. Handles the
     * explorer's expanded mode on its own.
     */
    LinkedDatabase: ComponentType<{ databaseId: number; canWrite: boolean; onUnlink: () => void }>;
    /** The feature's database form, to declare a new database from a project. */
    DatabaseDialog: ComponentType<{
        open: boolean;
        onClose: () => void;
        onSaved: (databaseId: number) => void;
    }>;
}

/**
 * A deploy target of the workspace, as the Deploy client provider lists it
 * for a project's "add a target" picker.
 */
export interface DeployLinkedCandidate {
    id: number;
    name: string;
    /** Projected here from another workspace. */
    foreign?: boolean;
    /** Where the target lives, as the module labels it (« dokploy.example.com », « github.com/owner/repo »). */
    host: string;
}

/**
 * What the Deploy module offers the host's screens under
 * `DEPLOY_CLIENT_PROVIDER`: the workspace's targets, a linked target rendered
 * in full inside a project's tab, and the feature's own dialog.
 */
export interface DeployClientProvider {
    /** The workspace's targets, as `deploy.list` returns them. */
    listTargets(): Promise<readonly DeployLinkedCandidate[]>;
    /**
     * The given targets, summarised for a project's dashboard tile. ONE round
     * trip whatever their number: a dashboard that opened one per tile would
     * cost far more than the figures are worth. An id the caller cannot read,
     * or that is gone, comes back `unavailable`, never as a throw.
     */
    summarize(targetIds: readonly number[]): Promise<readonly SdkTileSummary[]>;
    /**
     * A target linked to a project, shown in full: identity, last deployment,
     * trigger, its own settings button. Loads itself by `deploy.get`, follows
     * the feature's invalidations, and renders the host's "unlink" as its
     * trailing action. `projectId` files a trigger in that project's timeline.
     */
    LinkedTarget: ComponentType<{
        targetId: number;
        projectId: number;
        canWrite: boolean;
        onUnlink: () => void;
    }>;
    /** The feature's target form, to declare a new target from a project. */
    TargetDialog: ComponentType<{
        open: boolean;
        onClose: () => void;
        onSaved: (targetId: number) => void;
    }>;
}

/**
 * A git repository of the workspace, as the Git client provider lists it for
 * a project's "add a repository" picker.
 */
export interface GitLinkedCandidate {
    id: number;
    owner: string;
    repo: string;
    /** Projected here from another workspace. */
    foreign?: boolean;
}

/**
 * What the Git module offers the host's screens under `GIT_CLIENT_PROVIDER`:
 * the workspace's repositories, a linked repository rendered in full inside a
 * project's tab, and the feature's own dialog.
 */
export interface GitClientProvider {
    /** The workspace's repositories, as `git.repoList` returns them. */
    listRepos(): Promise<readonly GitLinkedCandidate[]>;
    /**
     * The given repositories, summarised for a project's dashboard tile. ONE round
     * trip whatever their number: a dashboard that opened one per tile would
     * cost far more than the figures are worth. An id the caller cannot read,
     * or that is gone, comes back `unavailable`, never as a throw.
     */
    summarize(repoIds: readonly number[]): Promise<readonly SdkTileSummary[]>;
    /**
     * A repository linked to a project, shown in full: header (name, sync
     * state, actions, its own settings button), graph and panels. Loads
     * itself by `git.repoGet`, follows the feature's invalidations and the
     * sync progress, and renders the host's "unlink" as its trailing action.
     */
    LinkedRepo: ComponentType<{ repoId: number; canWrite: boolean; onUnlink: () => void }>;
    /**
     * The feature's repository form, to declare new repositories from a
     * project. Several can be checked at once: `onSaved` receives every id added.
     */
    RepoDialog: ComponentType<{
        open: boolean;
        onClose: () => void;
        onSaved: (repoIds: readonly number[]) => void;
    }>;
}

/** A tracked site of the workspace, as the Audience client provider lists it for a project's picker. */
export interface AudienceLinkedCandidate {
    id: number;
    name: string;
    /** Projected here from another workspace. */
    foreign?: boolean;
}

/**
 * What the Audience module offers the host's screens under
 * `AUDIENCE_CLIENT_PROVIDER`: the workspace's sites, a linked site rendered
 * in full inside a project's tab, and the feature's own dialog.
 */
export interface AudienceClientProvider {
    /** The workspace's sites, as `audience.list` returns them. */
    listSites(): Promise<readonly AudienceLinkedCandidate[]>;
    /**
     * The given sites, summarised for a project's dashboard tile. ONE round
     * trip whatever their number: a dashboard that opened one per tile would
     * cost far more than the figures are worth. An id the caller cannot read,
     * or that is gone, comes back `unavailable`, never as a throw.
     */
    summarize(siteIds: readonly number[]): Promise<readonly SdkTileSummary[]>;
    /**
     * A site linked to a project, shown in full: its sticky heading, actions
     * (install, its own settings button), stats, funnels. Loads itself by
     * `audience.get`, follows the feature's invalidations and the live beat,
     * and renders the host's "unlink" as its trailing action.
     */
    LinkedSite: ComponentType<{ siteId: number; canWrite: boolean; onUnlink: () => void }>;
    /** The feature's site form, to declare a new site from a project. */
    SiteDialog: ComponentType<{
        open: boolean;
        onClose: () => void;
        onSaved: (siteId: number) => void;
    }>;
}

/** A folder of the workspace, as the Hosting client provider lists it for a project's picker. */
export interface HostingLinkedCandidate {
    id: number;
    name: string;
    /** Projected here from another workspace. */
    foreign?: boolean;
}

/**
 * What the Hosting module offers the host's screens under
 * `HOSTING_CLIENT_PROVIDER`: the workspace's folders, a linked folder shown
 * inside a project's tab, and the feature's own folder dialog.
 */
export interface HostingClientProvider {
    /** The workspace's folders, in the module's own order. */
    listPacks(): Promise<readonly HostingLinkedCandidate[]>;
    /**
     * The given folders, summarised for a project's dashboard tile, in ONE
     * round trip. An id the caller cannot read, or that is gone, comes back
     * `unavailable`, never as a throw.
     */
    summarize(packIds: readonly number[]): Promise<readonly SdkTileSummary[]>;
    /**
     * A folder linked to a project: its heading and status, its addresses,
     * its latest files with their preview. Loads itself, follows the
     * feature's invalidations, and renders the host's "unlink" as its
     * trailing action.
     */
    LinkedPack: ComponentType<{ packId: number; canWrite: boolean; onUnlink: () => void }>;
    /** The feature's folder form, to create a folder from a project. */
    PackDialog: ComponentType<{
        open: boolean;
        onClose: () => void;
        onSaved: (packId: number) => void;
    }>;
}

/** A board of the workspace, as the Whiteboard client provider lists it for a project's picker. */
export interface WhiteboardLinkedCandidate {
    id: number;
    name: string;
    /** Projected here from another workspace. */
    foreign?: boolean;
}

/**
 * What the Whiteboard module offers the host's screens under
 * `WHITEBOARD_CLIENT_PROVIDER`: the workspace's boards, a linked board shown
 * inside a project's tab, and the feature's own board dialog.
 */
export interface WhiteboardClientProvider {
    /** The workspace's boards, in the module's own order. */
    listBoards(): Promise<readonly WhiteboardLinkedCandidate[]>;
    /**
     * The given boards, summarised for a project's dashboard tile, in ONE
     * round trip. An id the caller cannot read, or that is gone, comes back
     * `unavailable`, never as a throw.
     */
    summarize(boardIds: readonly number[]): Promise<readonly SdkTileSummary[]>;
    /**
     * A board linked to a project: its title, its preview, when it last
     * changed, and the way into the editor. Loads itself, follows the
     * feature's invalidations, and renders the host's "unlink" as its
     * trailing action.
     */
    LinkedBoard: ComponentType<{ boardId: number; canWrite: boolean; onUnlink: () => void }>;
    /** The feature's board form, to create a board from a project. */
    BoardDialog: ComponentType<{
        open: boolean;
        onClose: () => void;
        onSaved: (boardId: number) => void;
    }>;
}

/** An app of the workspace, as the Stores client provider lists it for a project's picker. */
export interface AppStoresLinkedCandidate {
    id: number;
    name: string;
    /** Projected here from another workspace. */
    foreign?: boolean;
}

/**
 * What the Stores module offers the host's screens under
 * `APPSTORES_CLIENT_PROVIDER`: the workspace's apps, a linked app shown inside
 * a project's tab, and the feature's own app dialog.
 */
export interface AppStoresClientProvider {
    /** The workspace's apps, in the module's own order. */
    listApps(): Promise<readonly AppStoresLinkedCandidate[]>;
    /**
     * The given apps, summarised for a project's dashboard tile, in ONE round
     * trip. An id the caller cannot read, or that is gone, comes back
     * `unavailable`, never as a throw. Never carries an amount of money: the
     * module's revenue has a permission of its own.
     */
    summarize(appIds: readonly number[]): Promise<readonly SdkTileSummary[]>;
    /**
     * An app linked to a project: its stores, its downloads and ratings over
     * the last days. Loads itself, follows the feature's invalidations, and
     * renders the host's "unlink" as its trailing action.
     */
    LinkedApp: ComponentType<{ appId: number; canWrite: boolean; onUnlink: () => void }>;
    /** The feature's app form, to follow a new app from a project. */
    AppDialog: ComponentType<{
        open: boolean;
        onClose: () => void;
        onSaved: (appId: number) => void;
    }>;
}

/**
 * What the Invoicing module offers other screens under
 * `INVOICING_CLIENT_PROVIDER`. It sends Invoicing's own command under the
 * caller's session: the same rights, audit and "invoice settled" notice as a
 * payment typed in Invoicing.
 */
export interface InvoicingClientProvider {
    /** Records a bank transfer received on this invoice. Rejects as the command does (rights, overpayment). */
    recordPayment(input: {
        docId: number;
        paidOn: string;
        amountCents: number;
        reference: string;
    }): Promise<void>;
}

/**
 * What the Mail module offers the host's screens under `MAIL_CLIENT_PROVIDER`:
 * the ready senders (open tier, enabled) an email notification channel picks
 * from, and the feature's own account dialog.
 */
/** What a caller already knows of the mailbox it sends to Mail's account form. */
export interface MailAccountPrefill {
    displayName: string;
    emailAddress: string;
    imap: { host: string; port: number; username: string; password: string };
    smtp: { host: string; port: number; username: string; password: string };
}

export interface MailClientProvider {
    /** The workspace's ready senders, as the module lists them. */
    listSenders(): Promise<readonly { id: number; label: string; address: string }[]>;
    /**
     * The account holding this address among those the caller can read, or
     * null. A guarded account of a locked session does not show its address:
     * it reads as absent.
     */
    findByAddress(address: string): Promise<{ id: number } | null>;
    /**
     * The feature's account form (manual connection or OAuth consent), to
     * declare a mailbox from the channel form. `onSaved` fires when a mailbox
     * came out of it; the host re-lists to find which. With `prefill`, the
     * form opens on the manual connection, filled in and ready to save.
     */
    AccountDialog: ComponentType<{
        open: boolean;
        onClose: () => void;
        onSaved: () => void;
        prefill?: MailAccountPrefill;
    }>;
}

/**
 * What the Mail server module offers under `MAILSERVER_CLIENT_PROVIDER`: Mail
 * shows, on an account whose address the server hosts, the mailbox's own
 * Access tab (its application passwords) and the way to its sheet.
 */
export interface MailserverClientProvider {
    /** The hosted mailbox holding this address among those the caller can read, or null. */
    findByAddress(address: string): Promise<{ id: number } | null>;
    /** The mailbox's Access settings panel, to mount under a scope naming that mailbox. */
    AccessPanel: ComponentType<SettingsPanelProps>;
}
