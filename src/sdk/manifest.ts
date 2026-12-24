import type { ZodType } from 'zod';
import type { FeatureDescriptor } from '../domain/featureRegistry';
import {
    EXTERNAL_FEATURE_ID_PATTERN,
    isExternalFeatureId,
    type ExternalFeatureId,
    type FeatureId
} from '../domain/workspaceRole';

/**
 * The feature manifest: everything DevEye needs to know about a feature,
 * declared once. The app's generated glue reads it and wires every screen
 * (descriptor, catalog, settings tabs, invalidation keys, teleport segments).
 */

/**
 * One WebSocket command contract. Identical in shape to the descriptors native
 * features declare in `@deveye/types/src/features/*`: the server validates the
 * input before your handler runs and the output after it returns, both ways,
 * so a payload that does not match a schema never crosses the wire.
 */
export interface ManifestCommand<Cmd extends string = string> {
    /** Must start with `<manifest.id>.` (enforced by {@link validateManifest}). */
    command: Cmd;
    input: ZodType;
    output: ZodType;
}

/**
 * A permission your feature defines beyond the built-in none/read/write axis.
 * It appears in every workspace role editor, under your feature's row, and is
 * stored in the role's grant (`extras`).
 *
 * Two bounded types only:
 *  - `toggle`: a boolean. Absent from a grant = **false** (fail-closed).
 *    The workspace owner always gets `true`.
 *  - `choice`: one value among 2 to 5 options. Absent = `default`, which MUST
 *    be the least-privileged option. The owner gets `ownerValue`.
 */
export type ExtraPermissionSpec =
    | {
          /** Unique within the feature. `/^[a-z][a-zA-Z0-9]{1,23}$/`. */
          key: string;
          /** Short label shown next to the control in the role editor. */
          label: string;
          /** One sentence: what granting this allows. */
          description: string;
          type: 'toggle';
      }
    | {
          key: string;
          label: string;
          description: string;
          type: 'choice';
          options: readonly { value: string; label: string }[];
          /** Value when the grant is silent. MUST be the least-privileged option. */
          default: string;
          /** Value the workspace owner (who has everything) receives. */
          ownerValue: string;
      };

/** Hard cap on `quotas`. */
export const MAX_FEATURE_QUOTAS = 8;

/**
 * Something your feature creates that an account plan may bound (monitors,
 * paired agents). You count, the host decides: see `SdkQuota`. Without a plan
 * provider installed (a self-hosted DevEye), every quota is unlimited. A quota
 * that is neither `stock` nor `perOperation` is a flow, counted by
 * `server.quotas[key].count`.
 */
export interface FeatureQuotaSpec {
    /** Same shape as an extra permission key. The plan names it `<featureId>.<key>`. */
    key: string;
    /** Plural noun, as a limit reads: "5 monitors". For `bytes`, what is measured: "of storage". */
    label: string;
    /** What the number counts. `bytes`: the host writes the limit as a size ("1 GB"). Default: things. */
    unit?: 'bytes';
    /**
     * Things that exist and cost while they exist (a probed monitor, a paired
     * agent), as opposed to a flow checked at each use (events per month, the
     * size of one file). When the limit drops below what exists, the host
     * pauses the most recently created ones, never deletes them, and resumes
     * them once the limit rises or a slot frees: see `SdkPlanPauses`. Listed by
     * `server.quotas[key].list`; never with `unit: 'bytes'`.
     */
    stock?: true;
    /**
     * The limit bounds ONE operation (the size of one file): nothing
     * accumulates, so there is nothing to count, no `server.quotas[key]`, and
     * an account's usage reads `null`. Never with `stock`.
     */
    perOperation?: true;
}

/** One tab of `adminTabs`. */
export interface AdminTabSpec {
    /** Same shape as an extra permission key: the key of `FeatureClient.AdminTabs` and of `adminPending`. */
    id: string;
    /** A noun, as a tab reads: "Reports". */
    label: string;
    /** Moderators open it too; without it, global administrators only. */
    moderation?: true;
}

/** Hard cap on `extraPermissions`: keeps role editors legible. */
export const MAX_EXTRA_PERMISSIONS = 10;

const EXTRA_KEY_PATTERN = /^[a-z][a-zA-Z0-9]{1,23}$/;

/**
 * Native capabilities your server code may call through `ctx.deveye`.
 * Calling a facade you did not declare throws `forbidden`: the declaration
 * is also what an administrator reviews before installing your module.
 */
export type NativeCapability =
    | 'notify'
    | 'mail.accounts'
    | 'members.read'
    /**
     * List every workspace of this DevEye (id, name, kind, owner). A global
     * administrator's surface only: the call refuses anyone else. What a
     * fleet needs to attach a device to workspaces.
     */
    | 'workspaces.read'
    /** Read/authorize the workspace's devices. */
    | 'devices.read'
    /**
     * The full agent-fleet sync transport (outbound requests, browser fan-out,
     * per-socket subscriptions). Reserved for native-id modules: the agent
     * protocol is app infrastructure, not a third-party surface.
     */
    | 'agents'
    /**
     * Read the devices' telemetry (process instants, metric rows, evidence
     * pinning). Reserved for native-id modules like `'agents'`: the metric
     * store is app infrastructure.
     */
    | 'telemetry.read'
    /**
     * Public HTTP routes: endpoints reachable WITHOUT a session (an analytics
     * beacon), mounted on every listener the host exposes, with open CORS.
     * Declared, because opening a door is the one thing a module must not do
     * quietly. See `FeatureService.publicRoutes`.
     */
    | 'routes.public'
    /**
     * Push frames of your own to the workspace's connected members
     * (`ctx.live.publish`, `deps.live.publish`). The lane for state that must
     * be seen AS it changes rather than re-fetched: a shared board, a cursor
     * of your own. Declared, because it lets a module put bytes on someone
     * else's socket without them asking. See `SdkLive.publish`.
     */
    | 'live.publish'
    /**
     * Read accounts (id, email, username, creation date, suspension): the
     * caller's own in a handler, any account from a service, by id, by email,
     * by search or all of them. For what belongs to an account and not to a
     * workspace (a subscription, a receipt to address).
     */
    | 'accounts.read'
    /**
     * What an account uses of every limit a plan may bound, across every
     * feature (`ctx.deveye.usage`, `deps.usage`): the caller's own, or any
     * account's for a global administrator. What a plan provider shows beside
     * the limits it sets.
     */
    | 'accounts.usage'
    /**
     * Email an account of this DevEye at its own address, in the server's
     * name (`deps.accountMail`): what the account must receive, by law or by
     * its contract with you (a renewal notice). Never marketing, which the
     * account never agreed to.
     */
    | 'accounts.mail'
    /**
     * The host's object store (`deps.objects`): the files a module keeps on
     * behalf of its members, on the server's disk or on the S3 bucket the host
     * configured. Declared, because what lands there is billed to the host.
     */
    | 'objects'
    /**
     * The country of a client address (`deps.geo`), from a database the host
     * downloads and refreshes only while an installed module declares this.
     */
    | 'geoip';

/**
 * Settings tabs the shell can render for you.
 *  - `'notifications'`, `'permissions'` and `'domains'` are fully generic:
 *    DevEye renders them from the manifest alone, you write no component.
 *    `'domains'` (feature scope only) needs the manifest's `domains` and a
 *    `domains` entry on the server side.
 *  - `'general'`, `'sources'`, `'sync'` and `'encryption'` need a panel
 *    component, provided by your client entry (`settingsPanels`), keyed by
 *    the tab id. `'sync'` (item scope only) is the cadence and maintenance of
 *    an item the module keeps fresh in the background (a mailbox).
 *    `'encryption'` (item scope only) is where an item chooses the form of
 *    its own data, when the feature leaves the choice: the shell names and
 *    places the tab, the module owns the choice.
 */
export type SettingsTab =
    'general' | 'sources' | 'domains' | 'notifications' | 'permissions' | 'sync' | 'encryption';

/** A custom settings tab. Needs a matching panel in `settingsPanels`. */
export interface CustomTabRef {
    /** `/^[a-z][a-z0-9]{1,23}$/`, distinct from the built-in tab ids. */
    id: string;
    label: string;
    /** Icon class suffix; defaults to `settings`. */
    icon?: string;
    /**
     * Drop the tab entirely without write access, instead of rendering it
     * read-only. For a tab holding nothing but gestures (Mail's cache
     * rebuild): one that shows values stays visible and read-only, since the
     * values are worth reading.
     */
    requiresWrite?: boolean;
}

const CUSTOM_TAB_PATTERN = /^[a-z][a-z0-9]{1,23}$/;
const BUILTIN_TABS: readonly string[] = [
    'general',
    'sources',
    'domains',
    'notifications',
    'permissions',
    'sync',
    'encryption',
    'sharing'
];

/** The built-in ids a manifest may list: `sharing` is the shell's alone. */
const DECLARABLE_TABS: readonly string[] = BUILTIN_TABS.filter((id) => id !== 'sharing');

/** See {@link FeatureManifest.alsoInvalidatedBy}. */
export interface CrossTopicInvalidation {
    /** A NATIVE live topic that is not this feature's own. */
    topic: string;
    /** Subset of `resources` to re-fetch when it beats. */
    keys: readonly string[];
}

/** Where a feature's card can live on the home grid. */
export type FeatureCategory = 'supervision' | 'security' | 'dev' | 'work' | 'daily' | 'analysis';

/**
 * A data link from this feature to another one, as the "About" card of the
 * home grid reads it (in both directions): a real coupling (an alert sender
 * goes through a Mail account, a project points its repositories), not a
 * thematic neighbourhood.
 */
export interface FeatureLink {
    /** The feature linked to. Never your own id. */
    to: FeatureId;
    /** What the link allows, said from this feature's point of view. */
    what: string;
}

/** Hard cap on `links`: the "About" card stays a card. */
export const MAX_FEATURE_LINKS = 8;

export interface FeatureManifest<Id extends FeatureId = FeatureId> {
    /** External modules: `x-<slug>`. Native features keep their enum id. */
    id: Id;
    /** UI title. English for external modules, French for natives. */
    label: string;
    /** One sentence: what the feature does. Feeds the catalog and the roles screen. */
    description: string;
    /**
     * Icon class suffix (`icon-<icon>`). External modules ship the SVG in
     * `assets/icons/`; the app's codegen wires the class as
     * `x-<slug>-<name>` and rewrites this field accordingly.
     */
    icon: string;
    category: FeatureCategory;

    /** The feature can send notifications. Opens the Notifications tab. */
    notifies: boolean;
    /** The feature owns addressable items with per-item settings. */
    hasItems: boolean;
    /** Singular noun for item-scope screen titles. Required when `hasItems`. */
    itemNoun?: string;
    /**
     * Its gender, without which the French titles that precede it with a
     * determiner cannot agree (« cette cible » against « ce dépôt »).
     * Masculine by default.
     */
    itemNounGender?: 'm' | 'f';
    /**
     * Feature-scope reusable settings (API keys, destinations). Opens the
     * Sources tab, under `label` and `icon` when "Sources" would misname what
     * it holds.
     */
    sources?: { hint: string; label?: string; icon?: string };
    /**
     * WHEN the feature notifies, as the lead sentence of its Notifications tab.
     * Required with `notifies`: a tab that lists channels without saying what
     * reaches them leaves the user guessing why they would set one up.
     * `perItem: false` when nothing is ever sent on behalf of an item: the
     * item's settings then carry no Notifications tab that nothing would reach.
     */
    notifications?: { hint: string; perItem?: boolean };
    /**
     * The feature serves something under domain names the workspace owns (a
     * public page, a mailbox). Opens the Domains tab, which DevEye renders:
     * declaring, the DNS records to publish, verification. Commits the server
     * entry to `domains` (`FeatureDomainsEntry`).
     */
    domains?: {
        /** Lead sentence of the tab. */
        hint: string;
        /** The one sentence of the second step: how the domain gets wired to what you serve. */
        service: string;
        /** Placeholder of the host field. */
        placeholder?: string;
        /** Warning of the removal confirm when items designate the domain. */
        removal?: string;
        /**
         * The names serve your public routes over HTTPS (a CNAME to
         * `origins.public`). DevEye then checks by itself that a name points
         * here and answers in HTTPS before calling your probe, hands it to its
         * proxy for a certificate when the instance is wired for it, and
         * counts it against the `domains.hosts` plan limit.
         */
        web?: boolean;
    };
    /**
     * Whether an item can be projected into another workspace. Decided by
     * encryption: only the open tier is readable by the server alone. Anything
     * but `'never'` commits the module to the sharing contract: a server entry
     * with `items`, listings that read `ctx.sharing.scope()` and pick the
     * cipher row by row, and `ctx.items.restrictions()` applied to what they
     * return. Requires `hasItems`: without items there is nothing to project.
     */
    shareTier: 'open' | 'perItem' | 'never';

    /** Card rendering on the home grid. `compact` halves the minimum height. */
    tile?: { compact?: boolean };

    /** See {@link FeatureLink}. At most {@link MAX_FEATURE_LINKS}. */
    links?: readonly FeatureLink[];

    /**
     * The feature offers a compact TOPBAR widget (pinned top-right of the
     * navbar). Declares only the DATA the picker shows; the component itself
     * comes from the client entry (`FeatureClient.TopbarWidget`). Offered and
     * rendered only to members whose role grants the feature: absence of the
     * grant means absence of the widget, same rule as the grid card.
     */
    topbarWidget?: { description: string };

    /** See {@link ExtraPermissionSpec}. At most {@link MAX_EXTRA_PERMISSIONS}. */
    extraPermissions?: readonly ExtraPermissionSpec[];
    /** See {@link NativeCapability}. */
    nativeCapabilities?: readonly NativeCapability[];
    /** See {@link FeatureQuotaSpec}. At most {@link MAX_FEATURE_QUOTAS}. */
    quotas?: readonly FeatureQuotaSpec[];

    /**
     * An entry of the user menu, under "Security", drawn with the module's
     * `icon` and opening `FeatureClient.AccountView`. For what belongs to the
     * account, whatever the active workspace. `signupHint`: the view opens by itself right after
     * a sign-up that carried a hint (`/signup?plan=…`), and receives it. One
     * installed module at most may ask for it.
     */
    accountEntry?: {
        label: string;
        signupHint?: boolean;
        /**
         * The view also holds tools for global administrators (other accounts,
         * site-wide figures): the menu marks the entry for them, and only them.
         */
        adminTools?: boolean;
    };
    /**
     * Your tabs in the feature administration popup, after the overview the
     * host draws: what the operator of the instance handles for everyone,
     * across accounts. A `moderation` tab (reports to handle) also opens to
     * moderators, and every command it sends declares `access.moderation`;
     * any other is for global administrators only, its commands declaring
     * `access.admin`. Each id needs its component in `FeatureClient.AdminTabs`;
     * `server.adminPending` lights the badges, by tab id.
     */
    adminTabs?: readonly AdminTabSpec[];
    /**
     * The module has no card and no row in the roles screen, and `Widget` and
     * `Full` are not required: it lives in the user menu (`accountEntry`), or
     * in the feature administration popup only (`adminTabs`, a module that
     * serves the instance rather than its members). Requires one of the two,
     * no items, and every command scoped to the account (`access.scope`).
     */
    accountOnly?: boolean;

    /**
     * Resource keys this feature owns, `<id>.<name>` (by convention, the
     * command whose result the key caches). The client invalidation bus and
     * `useResource` are keyed on them.
     */
    resources: readonly string[];
    /**
     * Keys re-fetched when the feature's live topic fires (a mutation by any
     * member). Defaults to all of `resources`.
     */
    invalidatedByTopic?: readonly string[];

    /**
     * Secondary live topics of your own, beaten separately from your id so a
     * frequent write does not refresh everything (a chat thread that must not
     * re-fetch the board). Each names the keys it re-fetches (a subset of
     * `resources`); its id starts with yours. A handler beats it with
     * `mutates: ['<topic>']`, a service with `live.changed(ws, ['<topic>'])`.
     */
    topics?: readonly { id: string; keys: readonly string[] }[];

    /**
     * Keys ALSO re-fetched when another feature's topic fires. The escape
     * hatch for real data coupling (CloudSync's share rows carry device names:
     * a device rename must refresh the share list). Native topics only, and
     * never your own.
     */
    alsoInvalidatedBy?: readonly CrossTopicInvalidation[];

    /**
     * Prefix override for commands and resources. Native-id modules only, and
     * only when the historical command casing differs from the id (cloudsync
     * owns `cloudSync.*` commands). Must equal `<id>.` case-insensitively.
     * Defaults to `<id>.`.
     */
    commandPrefix?: string;

    /**
     * How the feature's browser tier (`FeatureServer.clientTier`) may be keyed
     * in a shared workspace. `memberKeys`: the workspace can seal this feature
     * end to end, its key handed from member to member instead of held by the
     * server. The host then renders a « Chiffrement » tab in the feature's
     * settings there, and your view goes behind `ClientKeyGate`: a member
     * without password-based encryption no longer opens a sealed feature.
     *
     * `renewalAdvice`: what to do about what a member who left has already
     * read, which renewing the key does not take back. An imperative clause in
     * French without a capital or a full stop, shown in that tab after
     * « Ce que {pseudo} a déjà lu reste connu de cette personne : ».
     *
     * `covers`: what the key protects, when that is not everything the feature
     * holds in the workspace (sealed boards among ordinary ones). A French
     * plural with its article, without a capital or a full stop
     * (« les tableaux chiffrés »). The tab then says the rest stays open to
     * every member, and `ClientKeyGate` goes around those items only.
     */
    clientTier?: { memberKeys: true; renewalAdvice?: string; covers?: string };

    /** Settings tabs, per scope. Omit a scope to render no settings there. */
    settings?: {
        feature?: readonly (SettingsTab | CustomTabRef)[];
        item?: readonly (SettingsTab | CustomTabRef)[];
        /**
         * The tabs of a record: a row your view opens on its own sheet without
         * it being an item (an invoice, whose client is the item). Mounted with
         * `FeatureSettingsButton` on a `record` scope; `general` and custom tabs
         * only, since sharing, permissions and notifications belong to items.
         */
        record?: readonly ('general' | CustomTabRef)[];
    };

    commands: readonly ManifestCommand[];
}

function fail(id: string, message: string): never {
    throw new Error(`FeatureManifest « ${id} »: ${message}`);
}

/**
 * Validates the data half of a manifest (shapes, prefixes, coherence).
 * Called by the template's standalone CI and again by the app at registration,
 * so a violation surfaces before the module ever meets a runtime.
 */
export function validateManifest(m: FeatureManifest): void {
    const external = isExternalFeatureId(m.id);
    if (external && !EXTERNAL_FEATURE_ID_PATTERN.test(m.id)) fail(m.id, 'invalid external id');
    if (!m.label.trim()) fail(m.id, 'empty label');
    if (!m.description.trim()) fail(m.id, 'empty description');
    if (m.hasItems && !m.itemNoun?.trim()) fail(m.id, 'hasItems requires itemNoun');
    if (m.shareTier !== 'never' && !m.hasItems) {
        fail(m.id, `shareTier '${m.shareTier}' requires hasItems`);
    }

    if (m.commandPrefix !== undefined) {
        if (external) fail(m.id, 'commandPrefix is reserved for native-id modules');
        if (m.commandPrefix.toLowerCase() !== `${m.id}.`.toLowerCase()) {
            fail(
                m.id,
                `commandPrefix « ${m.commandPrefix} » must equal « ${m.id}. » case-insensitively`
            );
        }
    }
    const prefix = m.commandPrefix ?? `${m.id}.`;
    for (const c of m.commands) {
        if (!c.command.startsWith(prefix)) {
            fail(m.id, `command « ${c.command} » must start with « ${prefix} »`);
        }
    }
    for (const key of m.resources) {
        if (!key.startsWith(prefix)) {
            fail(m.id, `resource « ${key} » must start with « ${prefix} »`);
        }
    }
    for (const key of m.invalidatedByTopic ?? []) {
        if (!m.resources.includes(key)) {
            fail(m.id, `invalidatedByTopic « ${key} » is not in resources`);
        }
    }
    for (const topic of m.topics ?? []) {
        if (
            !/^[a-z][a-zA-Z0-9-]{1,31}$/.test(topic.id) ||
            !topic.id.startsWith(m.id) ||
            topic.id === m.id
        ) {
            fail(m.id, `topic « ${topic.id} » must start with the feature id and differ from it`);
        }
        for (const key of topic.keys) {
            if (!m.resources.includes(key)) {
                fail(m.id, `topic « ${topic.id} » key « ${key} » is not in resources`);
            }
        }
    }

    const links = m.links ?? [];
    if (links.length > MAX_FEATURE_LINKS) fail(m.id, `more than ${MAX_FEATURE_LINKS} links`);
    for (const link of links) {
        if (link.to === m.id) fail(m.id, 'links must name ANOTHER feature');
        if (!link.what.trim()) fail(m.id, `link to « ${link.to} »: empty what`);
    }

    const cross = m.alsoInvalidatedBy ?? [];
    if (cross.length > 4) fail(m.id, 'more than 4 alsoInvalidatedBy entries');
    for (const entry of cross) {
        if (entry.topic === m.id) fail(m.id, "alsoInvalidatedBy must name ANOTHER feature's topic");
        for (const key of entry.keys) {
            if (!m.resources.includes(key)) {
                fail(m.id, `alsoInvalidatedBy key « ${key} » is not in resources`);
            }
        }
    }

    for (const reserved of ['agents', 'telemetry.read'] as const) {
        if ((m.nativeCapabilities ?? []).includes(reserved) && external) {
            fail(m.id, `capability '${reserved}' is reserved for native-id modules`);
        }
    }

    const quotas = m.quotas ?? [];
    if (quotas.length > MAX_FEATURE_QUOTAS) fail(m.id, `more than ${MAX_FEATURE_QUOTAS} quotas`);
    const quotaKeys = new Set<string>();
    for (const quota of quotas) {
        if (!EXTRA_KEY_PATTERN.test(quota.key)) fail(m.id, `invalid quota key « ${quota.key} »`);
        if (quotaKeys.has(quota.key)) fail(m.id, `duplicate quota key « ${quota.key} »`);
        quotaKeys.add(quota.key);
        if (!quota.label.trim()) fail(m.id, `quota « ${quota.key} »: empty label`);
        if (quota.stock && quota.unit === 'bytes') {
            fail(m.id, `quota « ${quota.key} »: a stock counts things`);
        }
        if (quota.stock && quota.perOperation) {
            fail(m.id, `quota « ${quota.key} »: a per-operation limit is no stock`);
        }
    }

    if (m.accountEntry && !m.accountEntry.label.trim()) fail(m.id, 'accountEntry requires a label');
    const adminTabIds = new Set<string>();
    for (const tab of m.adminTabs ?? []) {
        if (!EXTRA_KEY_PATTERN.test(tab.id)) fail(m.id, `invalid admin tab id « ${tab.id} »`);
        if (adminTabIds.has(tab.id)) fail(m.id, `duplicate admin tab id « ${tab.id} »`);
        adminTabIds.add(tab.id);
        if (!tab.label.trim()) fail(m.id, `admin tab « ${tab.id} »: empty label`);
    }
    if (m.accountOnly) {
        if (!m.accountEntry && (m.adminTabs ?? []).length === 0) {
            fail(m.id, 'accountOnly requires accountEntry or adminTabs');
        }
        if (m.hasItems) fail(m.id, 'accountOnly modules own no items');
        if (m.tile || m.topbarWidget || m.settings) {
            fail(m.id, 'accountOnly modules have no tile, topbar widget or settings');
        }
        if (m.clientTier) fail(m.id, 'accountOnly modules live in no shared workspace');
    }
    const advice = m.clientTier?.renewalAdvice;
    if (
        advice !== undefined &&
        (!advice.trim() || advice.length > 120 || /[.!?]\s*$/.test(advice))
    ) {
        fail(
            m.id,
            'clientTier.renewalAdvice is a clause of 120 characters at most, without a full stop'
        );
    }

    const covers = m.clientTier?.covers;
    if (
        covers !== undefined &&
        (!covers.trim() || covers.length > 60 || /[.!?]\s*$/.test(covers))
    ) {
        fail(
            m.id,
            'clientTier.covers is a noun phrase of 60 characters at most, without a full stop'
        );
    }

    const extras = m.extraPermissions ?? [];
    if (extras.length > MAX_EXTRA_PERMISSIONS) {
        fail(m.id, `more than ${MAX_EXTRA_PERMISSIONS} extra permissions`);
    }
    const seen = new Set<string>();
    for (const spec of extras) {
        if (!EXTRA_KEY_PATTERN.test(spec.key)) fail(m.id, `invalid extra key « ${spec.key} »`);
        if (seen.has(spec.key)) fail(m.id, `duplicate extra key « ${spec.key} »`);
        seen.add(spec.key);
        if (spec.type === 'choice') {
            if (spec.options.length < 2 || spec.options.length > 5) {
                fail(m.id, `extra « ${spec.key} »: 2 to 5 options required`);
            }
            const values = spec.options.map((o) => o.value);
            if (new Set(values).size !== values.length) {
                fail(m.id, `extra « ${spec.key} »: duplicate option values`);
            }
            if (!values.includes(spec.default)) {
                fail(m.id, `extra « ${spec.key} »: default is not an option`);
            }
            if (!values.includes(spec.ownerValue)) {
                fail(m.id, `extra « ${spec.key} »: ownerValue is not an option`);
            }
        }
    }

    if (m.notifies && !m.notifications?.hint.trim()) {
        fail(m.id, 'notifies requires notifications.hint: say when the feature notifies');
    }
    if (m.notifications && !m.notifies) fail(m.id, 'notifications.hint without notifies');

    if (m.domains) {
        if (!m.domains.hint.trim()) fail(m.id, 'domains: empty hint');
        if (!m.domains.service.trim()) fail(m.id, 'domains: empty service');
    }

    for (const scope of ['feature', 'item'] as const) {
        for (const tab of m.settings?.[scope] ?? []) {
            if (typeof tab === 'string') {
                if (tab === 'notifications' && !m.notifies) {
                    fail(m.id, 'notifications tab requires notifies');
                }
                if (tab === 'sources' && !m.sources) fail(m.id, 'sources tab requires sources');
                if (tab === 'sources' && scope === 'item') {
                    fail(m.id, 'sources is a feature-scope tab');
                }
                if (tab === 'domains' && !m.domains) fail(m.id, 'domains tab requires domains');
                if (tab === 'domains' && scope === 'item') {
                    fail(m.id, 'domains is a feature-scope tab');
                }
                if (tab === 'encryption' && scope === 'feature') {
                    fail(m.id, 'encryption is an item-scope tab');
                }
                if (!DECLARABLE_TABS.includes(tab)) {
                    fail(m.id, `unknown settings tab « ${String(tab)} »`);
                }
            } else {
                if (!CUSTOM_TAB_PATTERN.test(tab.id) || BUILTIN_TABS.includes(tab.id)) {
                    fail(m.id, `invalid custom tab id « ${tab.id} »`);
                }
            }
        }
        if ((m.settings?.[scope]?.length ?? 0) > 0 && scope === 'item' && !m.hasItems) {
            fail(m.id, 'item settings require hasItems');
        }
    }
    for (const tab of m.settings?.record ?? []) {
        if (typeof tab === 'string') {
            if (tab !== 'general') {
                fail(m.id, `record settings take general and custom tabs, not « ${String(tab)} »`);
            }
        } else if (!CUSTOM_TAB_PATTERN.test(tab.id) || BUILTIN_TABS.includes(tab.id)) {
            fail(m.id, `invalid custom tab id « ${tab.id} »`);
        }
    }
}

/**
 * The registry descriptor of an EXTERNAL module, read off its manifest: what
 * the roles screen, the settings shell and the catalog need to know without
 * opening the module. Natives keep their published descriptor; the app's
 * server and client registries both project through here.
 */
export function externalDescriptorOf(
    m: FeatureManifest
): FeatureDescriptor & { id: ExternalFeatureId } {
    if (!isExternalFeatureId(m.id)) {
        throw new Error(`externalDescriptorOf: « ${m.id} » is not an external id`);
    }
    return {
        id: m.id,
        label: m.label,
        description: m.description,
        icon: m.icon,
        notifies: m.notifies,
        hasItems: m.hasItems,
        itemNoun: m.itemNoun,
        itemNounGender: m.itemNounGender,
        sources: m.sources,
        notifications: m.notifications,
        shareTier: m.shareTier
    };
}

export interface ExtrasResolver {
    canExtra(key: string): boolean;
    extraValue(key: string): string;
}

/**
 * The runtime rules of extra permissions, shared by the app's request context
 * and the test harness so the two can never drift:
 *  - a key the manifest does not declare, or of the other kind, yields
 *    `false` / `''`;
 *  - the workspace owner holds every toggle and gets `ownerValue` of every
 *    choice;
 *  - a member holds a toggle when the grant says `true`, and gets a choice's
 *    granted value when it is one of the options, `default` otherwise.
 */
export function resolveExtras(
    specs: readonly ExtraPermissionSpec[] | undefined,
    isOwner: boolean,
    granted: Readonly<Record<string, boolean | string>>
): ExtrasResolver {
    const byKey = new Map((specs ?? []).map((spec) => [spec.key, spec]));
    return {
        canExtra(key) {
            const spec = byKey.get(key);
            if (!spec || spec.type !== 'toggle') return false;
            return isOwner || granted[key] === true;
        },
        extraValue(key) {
            const spec = byKey.get(key);
            if (!spec || spec.type !== 'choice') return '';
            if (isOwner) return spec.ownerValue;
            const value = granted[key];
            return typeof value === 'string' && spec.options.some((o) => o.value === value)
                ? value
                : spec.default;
        }
    };
}
