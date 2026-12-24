export {
    clientMessageSchema,
    commandTaskSchema,
    REQUEST_PROGRESS_EVENT,
    requestProgressSchema,
    serverMessageSchema,
    TASK_TEXT_MAX,
    TASK_TITLE_MAX,
    taskIdSchema
} from './protocol/envelope';
export type {
    ClientMessage,
    CommandTask,
    ConnectionState,
    RequestProgress,
    ServerMessage
} from './protocol/envelope';
export {
    TASK_REMOVED_EVENT,
    TASK_UPDATE_EVENT,
    taskRemovedSchema,
    taskRosterSchema,
    taskSchema,
    taskStateSchema
} from './domain/task';
export type { TaskRemoved, TaskRoster, TaskSnapshot, TaskState } from './domain/task';
export {
    agentChanAcceptPayloadSchema,
    agentChanClosedPayloadSchema,
    agentChanCreditPayloadSchema,
    agentChanDataPayloadSchema,
    CHAN_ACCEPT,
    CHAN_CLOSE,
    CHAN_CLOSED,
    CHAN_CREDIT,
    CHAN_DATA,
    chanClosedSchema,
    chanCloseSchema,
    chanCreditSchema,
    chanDataSchema,
    CHANNEL_CREDIT_BATCH,
    CHANNEL_FRAME_BYTES,
    CHANNEL_MAX_PER_CONNECTION,
    CHANNEL_WINDOW,
    channelHandshakeSchema,
    channelIdSchema,
    fileClearFields,
    fileSearchResultSchema,
    STREAM_PIECE_BYTES,
    streamEndSchema,
    streamMessage,
    TERMINAL_PIECE_BYTES,
    terminalClearFields,
    terminalExitSchema,
    terminalMessage
} from './protocol/channel';
export type {
    AgentChanAcceptPayload,
    AgentChanClosedPayload,
    AgentChanCreditPayload,
    AgentChanDataPayload,
    ChanClose,
    ChanClosed,
    ChanCredit,
    ChanData,
    FileSearchResult,
    StreamEnd,
    StreamMessage,
    TerminalEvent,
    TerminalExit,
    TerminalRequest
} from './protocol/channel';
export { ErrorCodeSchema, ProtocolErrorSchema } from './protocol/error';
export type { ErrorCode, ProtocolError } from './protocol/error';
export { err, ok, resultSchema } from './protocol/result';
export type { Result } from './protocol/result';
export { PROTOCOL_VERSION } from './protocol/version';
export type { ProtocolVersion } from './protocol/version';
export {
    AGENT_ACK,
    AGENT_AUTH_EVENTS,
    AGENT_CLOSE_PENDING_APPROVAL,
    AGENT_COLLECT,
    AGENT_CONFIG,
    AGENT_DESTROY,
    AGENT_DESTROYED,
    AGENT_ERROR,
    AGENT_FILES_ANALYZE,
    AGENT_FILES_ARCHIVE,
    AGENT_FILES_ARCHIVE_CANCEL,
    AGENT_FILES_ARCHIVE_CHUNK,
    AGENT_FILES_ARCHIVE_CREDIT,
    AGENT_FILES_ARCHIVE_END,
    AGENT_FILES_ARCHIVE_PROGRESS,
    AGENT_FILES_DOWNLOAD,
    AGENT_FILES_LIST,
    AGENT_FILES_MUTATE,
    AGENT_FILES_OP_RESULT,
    AGENT_FILES_PUT,
    AGENT_FILES_SEARCH,
    AGENT_FILES_UPLOAD,
    AGENT_FOLDER_ARCHIVE_PROBE,
    AGENT_HELLO,
    AGENT_INTEGRITY,
    AGENT_LIFECYCLE,
    AGENT_LOG_QUERY,
    AGENT_LOG_SOURCES,
    AGENT_DOCKER_ACTION,
    AGENT_DOCKER_DONE,
    AGENT_DOCKER_INVENTORY,
    AGENT_DOCKER_INVENTORY_RESULT,
    AGENT_PKG_INVENTORY,
    AGENT_PKG_INVENTORY_PROBE,
    AGENT_PKG_INVENTORY_RESULT,
    agentPkgInventoryResultPayloadSchema,
    installedPackageSchema,
    packageInventorySchema,
    AGENT_DOCKER_PROGRESS,
    AGENT_DOCKER_STATS,
    AGENT_DOCKER_STATS_RESULT,
    AGENT_METRICS_BATCH,
    AGENT_PAUSED_HEADER,
    AGENT_PAUSED_UNTIL_HEADER,
    AGENT_PKG_COUNT,
    AGENT_PKG_DONE,
    AGENT_PKG_LIST,
    AGENT_PKG_LIST_RESULT,
    AGENT_PKG_PROGRESS,
    AGENT_PKG_UPGRADE,
    AGENT_POWER,
    AGENT_POWER_RESULT,
    AGENT_REPORT,
    AGENT_SCAN,
    AGENT_SERVICE,
    AGENT_SERVICE_RESULT,
    AGENT_SYNC_ACK,
    AGENT_SYNC_APPLY_CHUNK,
    AGENT_SYNC_APPLY_DIR,
    AGENT_SYNC_APPLY_START,
    AGENT_SYNC_APPLY_LOCAL,
    AGENT_SYNC_BUSY,
    AGENT_SYNC_CHANGED,
    AGENT_SYNC_CHUNK,
    AGENT_SYNC_CONFIG,
    AGENT_SYNC_DELETE,
    AGENT_SYNC_MOVE,
    AGENT_SYNC_RENAME,
    AGENT_SYNC_INDEX,
    AGENT_SYNC_OP_RESULT,
    AGENT_SYNC_PUSH,
    AGENT_SYNC_PUSH_ACK,
    AGENT_SYNC_SCAN,
    AGENT_FILES_CHANNEL_PROBE,
    AGENT_LOGS_CHANNEL_PROBE,
    AGENT_TERM_CHANNEL_PROBE,
    AGENT_TERM_OPEN,
    AGENT_TUNNEL_CLOSE,
    AGENT_TUNNEL_CLOSED,
    AGENT_TUNNEL_CREDIT,
    AGENT_TUNNEL_DATA,
    AGENT_TUNNEL_OPEN,
    AGENT_TUNNEL_OPENED,
    AGENT_TUNNEL_PIECE_BYTES,
    AGENT_TUNNEL_PROBE,
    AGENT_TUNNEL_WRITE,
    AGENT_UPDATE,
    AGENT_UPDATED,
    agentClientMessageSchema,
    agentConfigPayloadSchema,
    agentDestroyedMessagePayloadSchema,
    agentFilesAnalyzePayloadSchema,
    agentFilesArchiveCancelPayloadSchema,
    agentFilesArchiveChunkPayloadSchema,
    agentFilesArchiveCreditPayloadSchema,
    agentFilesArchiveEndPayloadSchema,
    agentFilesArchivePayloadSchema,
    agentFilesArchiveProgressPayloadSchema,
    agentFilesDownloadPayloadSchema,
    agentFilesListPayloadSchema,
    agentFilesMutatePayloadSchema,
    agentFilesOpResultPayloadSchema,
    agentFilesPutPayloadSchema,
    agentFilesSearchPayloadSchema,
    agentFilesUploadPayloadSchema,
    agentLifecycleActionSchema,
    agentLifecyclePayloadSchema,
    agentLogQueryPayloadSchema,
    agentLogSourcesPayloadSchema,
    agentDockerActionPayloadSchema,
    agentDockerDonePayloadSchema,
    agentDockerInventoryResultPayloadSchema,
    agentDockerProgressPayloadSchema,
    agentDockerStatsResultPayloadSchema,
    agentPkgCountPayloadSchema,
    agentPkgDonePayloadSchema,
    agentPkgListResultPayloadSchema,
    agentPkgProgressPayloadSchema,
    agentPkgUpgradePayloadSchema,
    agentPowerActionSchema,
    agentPowerPayloadSchema,
    agentPowerResultPayloadSchema,
    agentAuthEventsMessagePayloadSchema,
    agentIntegrityMessagePayloadSchema,
    agentReportMessagePayloadSchema,
    agentServerMessageSchema,
    agentServiceActionSchema,
    agentServicePayloadSchema,
    agentServiceResultPayloadSchema,
    agentSyncAckPayloadSchema,
    agentSyncApplyChunkPayloadSchema,
    agentSyncApplyDirPayloadSchema,
    agentSyncApplyStartPayloadSchema,
    agentSyncApplyLocalPayloadSchema,
    agentSyncBusyPayloadSchema,
    agentSyncChangedPayloadSchema,
    agentSyncChunkPayloadSchema,
    agentSyncConfigPayloadSchema,
    agentSyncDeletePayloadSchema,
    agentSyncMovePayloadSchema,
    agentSyncRenamePayloadSchema,
    agentSyncIndexPayloadSchema,
    agentSyncOpResultPayloadSchema,
    agentSyncPushPayloadSchema,
    agentSyncPushAckPayloadSchema,
    agentSyncScanPayloadSchema,
    agentTermOpenPayloadSchema,
    agentTunnelClosedPayloadSchema,
    agentTunnelClosePayloadSchema,
    agentTunnelCreditPayloadSchema,
    agentTunnelDataPayloadSchema,
    agentTunnelOpenedPayloadSchema,
    agentTunnelOpenPayloadSchema,
    agentTunnelWritePayloadSchema,
    agentUpdatedMessagePayloadSchema,
    agentUpdatePayloadSchema,
    CLOUD_SYNC_CHUNK_EVENT,
    CLOUD_SYNC_PROGRESS_EVENT,
    CLOUD_SYNC_STATE_EVENT,
    cloudSyncChunkPushSchema,
    cloudSyncProgressPushSchema,
    cloudSyncStatePushSchema,
    DEVICE_FILES_OP_EVENT,
    DEVICE_DOCKER_DONE_EVENT,
    DEVICE_DOCKER_INVENTORY_EVENT,
    DEVICE_DOCKER_PROGRESS_EVENT,
    DEVICE_DOCKER_STATS_EVENT,
    DEVICE_POWER_EVENT,
    DEVICE_PRESENCE_EVENT,
    DEVICE_REPORT_EVENT,
    DEVICE_SERVICE_EVENT,
    deviceFilesOpPushSchema,
    deviceDockerDonePushSchema,
    deviceDockerInventoryPushSchema,
    deviceDockerProgressPushSchema,
    deviceDockerStatsPushSchema,
    devicePowerPushSchema,
    devicePresenceSchema,
    deviceReportPushSchema,
    deviceServicePushSchema,
    METRICS_PUSH_EVENT,
    metricsPushSchema,
    PACKAGE_COUNT_EVENT,
    PACKAGE_DONE_EVENT,
    PACKAGE_LIST_EVENT,
    PACKAGE_PROGRESS_EVENT,
    PACKAGE_STARTED_EVENT,
    packageCountPushSchema,
    packageDonePushSchema,
    packageListPushSchema,
    packageProgressPushSchema,
    packageStartedPushSchema,
    AGENT_TOKEN_ROTATE,
    agentTokenRotatePayloadSchema,
    orderSignatureSchema,
    SIGNED_AGENT_COMMANDS,
    syncIndexEntrySchema,
    syncIndexLineSchema,
    syncIndexSkippedEntrySchema,
    syncIndexGoneEntrySchema,
    syncShareAssignmentSchema
} from './protocol/agent';
export type {
    AgentClientMessage,
    AgentConfigPayload,
    AgentTokenRotatePayload,
    OrderSignature,
    AgentFilesAnalyzePayload,
    AgentFilesArchiveCancelPayload,
    AgentFilesArchiveChunkPayload,
    AgentFilesArchiveCreditPayload,
    AgentFilesArchiveEndPayload,
    AgentFilesArchivePayload,
    AgentFilesArchiveProgressPayload,
    AgentFilesDownloadPayload,
    AgentFilesListPayload,
    AgentFilesMutatePayload,
    AgentFilesPutPayload,
    AgentFilesSearchPayload,
    AgentFilesUploadPayload,
    AgentLifecycleAction,
    AgentLifecyclePayload,
    AgentLogQueryPayload,
    AgentLogSourcesPayload,
    AgentPkgUpgradePayload,
    AgentPowerAction,
    AgentPowerPayload,
    AgentServerMessage,
    AgentServiceAction,
    AgentServicePayload,
    AgentSyncAckPayload,
    AgentSyncApplyChunkPayload,
    AgentSyncApplyDirPayload,
    AgentSyncApplyStartPayload,
    AgentSyncApplyLocalPayload,
    AgentSyncBusyPayload,
    AgentSyncChangedPayload,
    AgentSyncChunkPayload,
    AgentSyncConfigPayload,
    AgentSyncDeletePayload,
    AgentSyncIndexPayload,
    AgentSyncMovePayload,
    AgentSyncRenamePayload,
    AgentSyncOpResultPayload,
    AgentSyncPushPayload,
    AgentSyncPushAckPayload,
    AgentSyncScanPayload,
    AgentTermOpenPayload,
    AgentTunnelClosedPayload,
    AgentTunnelClosePayload,
    AgentTunnelCreditPayload,
    AgentTunnelDataPayload,
    AgentTunnelOpenedPayload,
    AgentTunnelOpenPayload,
    AgentTunnelWritePayload,
    AgentUpdatePayload,
    CloudSyncChunkPush,
    CloudSyncProgressPush,
    CloudSyncStatePush,
    DeviceFilesOpPush,
    AgentDockerActionPayload,
    DeviceDockerDonePush,
    DeviceDockerInventoryPush,
    DeviceDockerProgressPush,
    DeviceDockerStatsPush,
    DevicePowerPush,
    DevicePresence,
    DeviceReportPush,
    DeviceServicePush,
    MetricsPush,
    InstalledPackage,
    PackageCountPush,
    PackageDonePush,
    PackageInventory,
    PackageListPush,
    PackageProgressPush,
    PackageStartedPush,
    SyncIndexEntry,
    SyncIndexLine,
    SyncIndexSkippedEntry,
    SyncIndexGoneEntry,
    SyncShareAssignment
} from './protocol/agent';

export {
    LOG_CATEGORIES,
    LOG_LEVEL_NAMES,
    LOG_LEVELS,
    logEntrySchema,
    logLevelName,
    logLevelNameSchema,
    logLevelValue,
    logSourceSchema
} from './domain/logs';
export type { LogCategory, LogEntry, LogLevelName, LogRow, LogSource } from './domain/logs';
export {
    FEEDBACK_ERRORS_KEPT,
    FEEDBACK_MESSAGE_MAX,
    FEEDBACK_REQUESTS_KEPT,
    FEEDBACK_VIEWS_KEPT,
    feedbackEntrySchema,
    feedbackErrorTraceSchema,
    feedbackKindSchema,
    feedbackRequestTraceSchema,
    feedbackSnapshotSchema,
    feedbackStatusSchema,
    feedbackViewTraceSchema
} from './domain/feedback';
export type {
    FeedbackEntry,
    FeedbackErrorTrace,
    FeedbackKind,
    FeedbackRequestTrace,
    FeedbackRow,
    FeedbackSnapshot,
    FeedbackStatus,
    FeedbackViewTrace
} from './domain/feedback';
export {
    IDLE_CLOSE_CODE,
    QUEUE_CLOSE_CODE,
    queueRefusalSchema,
    seatCapsSchema,
    seatSchema,
    SESSION_ACTIVE_COMMAND
} from './domain/admission';
export type { QueueRefusal, Seat, SeatCaps } from './domain/admission';
export {
    externalServiceFactSchema,
    externalServiceMeterSchema,
    externalServiceSchema,
    externalServiceStateSchema
} from './domain/externalService';
export type {
    ExternalService,
    ExternalServiceFact,
    ExternalServiceMeter,
    ExternalServiceState
} from './domain/externalService';
export {
    featureMaintenanceLevelSchema,
    MAINTENANCE_CLOSE_CODE,
    MAINTENANCE_EVENT,
    MAINTENANCE_MESSAGE_MAX,
    maintenanceStateSchema,
    publicMaintenanceSchema,
    sessionFrameSchema
} from './domain/maintenance';
export type {
    FeatureMaintenanceLevel,
    MaintenanceState,
    PublicMaintenance,
    SessionFrame
} from './domain/maintenance';
export {
    DEVICE_LOG_LEVELS,
    DEVICE_LOG_OFFSET_MAX,
    DEVICE_LOG_PAGE_DEFAULT,
    DEVICE_LOG_PAGE_MAX,
    deviceLogAnchorSchema,
    deviceLogFilterSchema,
    deviceLogLevelSchema,
    deviceLogLineSchema,
    deviceLogQuerySchema,
    deviceLogSourceKindSchema,
    deviceLogSourceSchema
} from './domain/deviceLogs';
export {
    containerEngineSchema,
    containerStateSchema,
    DOCKER_LONG_ACTIONS,
    DOCKER_UNTARGETED_ACTIONS,
    dockerActionSchema,
    dockerContainerSchema,
    dockerEngineStatusSchema,
    dockerImageSchema,
    dockerInventorySchema,
    dockerNetworkSchema,
    dockerStatSchema,
    dockerVolumeSchema,
    isLongDockerAction,
    isUntargetedDockerAction
} from './domain/deviceDocker';
export type {
    ContainerEngine,
    ContainerState,
    DockerAction,
    DockerContainer,
    DockerEngineStatus,
    DockerImage,
    DockerInventory,
    DockerNetwork,
    DockerStat,
    DockerVolume
} from './domain/deviceDocker';
export {
    cloudSyncProgressSchema,
    cloudSyncShareStateSchema,
    cloudSyncShareStatsSchema,
    sha256HexSchema,
    SYNC_CHUNK_MAX,
    SYNC_FINGERPRINT_SEP,
    SYNC_INDEX_BATCH_MAX,
    SYNC_RESUME_MAX_BLOCKS,
    SYNC_RESUME_NONCES_MAX,
    SYNC_REL_PATH_MAX,
    SYNC_SCAN_PATHS_MAX,
    SYNC_STORAGE_PATH_MAX,
    syncDirectionSchema,
    syncEntryKindSchema,
    syncSkipReasonSchema,
    syncIndexFingerprintSchema,
    syncScanModeSchema,
    syncSessionStateSchema,
    syncShareStatusSchema
} from './domain/syncProtocol';
export {
    PATH_EXCLUSION_PATTERN_MAX,
    PATH_EXCLUSION_SUGGESTIONS,
    pathExclusionKindSchema,
    pathExclusionProblem,
    pathExclusionSchema
} from './domain/pathExclusions';
export type { PathExclusion, PathExclusionKind } from './domain/pathExclusions';
export type {
    CloudSyncProgress,
    CloudSyncShareState,
    CloudSyncShareStats,
    SyncDirection,
    SyncEntryKind,
    SyncSkipReason,
    SyncScanMode,
    SyncSessionState,
    SyncShareStatus
} from './domain/syncProtocol';
export type {
    DeviceLogAnchor,
    DeviceLogFilter,
    DeviceLogQuery,
    DeviceLogLevel,
    DeviceLogLine,
    DeviceLogSource,
    DeviceLogSourceKind
} from './domain/deviceLogs';
export {
    FILE_SEARCH_MAX,
    fileEntrySchema,
    fileKindSchema,
    fileListingSchema,
    fileMatchSchema,
    fileMutateOpSchema,
    fileSearchFieldSchema,
    fileSearchFilterSchema,
    fileUsageEntrySchema
} from './domain/deviceFiles';
export type {
    FileEntry,
    FileKind,
    FileListing,
    FileMatch,
    FileMutateOp,
    FileSearchField,
    FileSearchFilter,
    FileUsageEntry
} from './domain/deviceFiles';
export {
    itemProjectGroupSchema,
    itemProjectSchema,
    itemProjectsBlockerSchema,
    itemProjectsStateSchema,
    projectStatusSchema,
    PROJECT_STATUS_LABELS
} from './domain/project';
export type {
    ItemProject,
    ItemProjectGroup,
    ItemProjectsBlocker,
    ItemProjectsState,
    ProjectStatus
} from './domain/project';
export { presenceEventSchema } from './domain/presence';
export type { PresenceEvent, PresenceRow } from './domain/presence';
export { canModerate, userRoleSchema } from './domain/role';
export type { UserRole } from './domain/role';
export {
    homeFeatureIdSchema,
    nativeHomeFeatureIdSchema,
    homeFolderSchema,
    homeLayoutSchema,
    homeSectionSchema,
    homeTileId,
    homeTileKind,
    homeTileSchema,
    homeTopbarWidgetIdSchema,
    nativeHomeTopbarWidgetIdSchema,
    HOME_FEATURE_IDS,
    HOME_FOLDER_MAX_ITEMS,
    HOME_TOPBAR_MAX_WIDGETS,
    HOME_SECTION_MAX_TILES,
    isFeatureTile,
    isHomeFolder,
    isShortcutTile,
    placedFeatureIds,
    shortcutItemSchema,
    shortcutPreviewSchema,
    shortcutTemplateSchema,
    SHORTCUT_URL_MAX_LENGTH
} from './domain/home';
export type {
    HomeFeatureId,
    NativeHomeFeatureId,
    HomeFolder,
    HomeLayout,
    HomeSection,
    HomeTile,
    HomeTileKind,
    HomeTopbarWidgetId,
    NativeHomeTopbarWidgetId,
    ShortcutItem,
    ShortcutPreview,
    ShortcutTemplate
} from './domain/home';
export {
    isLiveSealed,
    LIVE_SEALED_CURSOR_MAX,
    LIVE_SEALED_SAY_MAX,
    liveCursorChannelSchema,
    liveCursorKindSchema,
    liveCursorSchema,
    livePathGate,
    livePathSchema,
    livePathSegmentSchema,
    livePeerSchema,
    liveSealedCursorSchema,
    liveSealedSaySchema,
    liveTopicSchema,
    nativeLiveTopicSchema,
    segmentKind,
    segmentValue,
    TOPIC_FEATURE,
    topicFeatureOf
} from './domain/live';
export type {
    LiveCursor,
    LiveCursorKind,
    LivePath,
    LivePathGate,
    LivePeer,
    LiveSealed,
    LiveTopic,
    NativeLiveTopic
} from './domain/live';
export {
    LIVE_CHANGED_EVENT,
    LIVE_CURSOR_COMMAND,
    LIVE_CURSORS_EVENT,
    LIVE_PEERS_EVENT,
    LIVE_SAY_COMMAND,
    LIVE_SAYS_EVENT,
    LIVE_TYPERS_EVENT,
    LIVE_TYPING_COMMAND,
    liveChangedPushSchema,
    liveCommands,
    liveCursorFrameSchema,
    liveCursorsPushSchema,
    liveHere,
    livePeersPushSchema,
    liveSayFrameSchema,
    liveSaysPushSchema,
    liveSayTextSchema,
    liveTypersPushSchema,
    liveTypingFrameSchema,
    SAY_MAX_LENGTH,
    SAY_MAX_LINES
} from './features/live';
export type {
    LiveChangedPush,
    LiveCursorFrame,
    LiveCursorsPush,
    LivePeersPush,
    LiveSayFrame,
    LiveSaysPush,
    LiveTypersPush,
    LiveTypingFrame
} from './features/live';
export {
    defaultUserColor,
    minimalUserSchema,
    USER_COLORS,
    userColorSchema,
    usernameSchema,
    userSchema,
    userSecuritySchema,
    userSettingFlagSchema,
    userStatusSchema
} from './domain/user';
export type {
    MinimalUser,
    User,
    UserColor,
    UserRow,
    UserSecurity,
    UserSettingFlag,
    UserStatus
} from './domain/user';
export {
    SECRECY_STATE_EVENT,
    kdfSaltSchema,
    recoveryMaterialSchema,
    secrecyKdfSchema,
    secrecyStatePushSchema,
    secrecyStatusSchema,
    secrecyWrapModeSchema,
    sessionKeySchema
} from './domain/secrecy';
export {
    clientCellRefSchema,
    clientKeyIdSchema,
    clientKeySchema,
    clientKeyStateSchema,
    exportedCellSchema,
    heldKeySchema,
    isStaleKeyRefusal,
    recoveryCopySchema,
    restoredKeySchema,
    rewrappedKeySchema,
    sealedCellSchema,
    STALE_KEY_DETAILS,
    surrenderedKeySchema,
    workspaceClientKeySchema,
    wrappedKeySchema
} from './domain/clientKeys';
export type { ClientKey, WorkspaceClientKey } from './domain/clientKeys';
export {
    clientKeysCommands,
    clientKeysCreate,
    clientKeysDrop,
    clientKeysExport,
    clientKeysMine,
    clientKeysPending,
    clientKeysReseal,
    clientKeysStale,
    clientKeysWorkspace
} from './features/clientKeys';
export {
    accountIdentitySchema,
    accountKeyPinsSchema,
    identityPublicKeySchema,
    identityRecoveryCopySchema,
    memberIdentitySchema,
    newIdentitySchema,
    restoredIdentitySchema,
    rewrappedIdentitySchema,
    sealedKeyPinsSchema,
    wrappedIdentitySchema
} from './domain/identity';
export type { AccountIdentity, AccountKeyPins, MemberIdentity } from './domain/identity';
export {
    identityCommands,
    identityCreate,
    identityMembers,
    identityMine,
    identityPinsSet,
    identityReplace
} from './features/identity';
export {
    memberKeyCopySchema,
    memberKeyDepartureSchema,
    memberKeyGrantSchema,
    memberKeyLeaseSchema,
    memberKeyStandingSchema,
    sealedFeatureSchema,
    sealedMemberKeySchema
} from './domain/memberKeys';
export type {
    MemberKeyCopy,
    MemberKeyDeparture,
    MemberKeyLease,
    MemberKeyStanding,
    SealedFeature
} from './domain/memberKeys';
export {
    memberKeysCommands,
    memberKeysDisable,
    memberKeysEnable,
    memberKeysExport,
    memberKeysForget,
    memberKeysGrant,
    memberKeysMine,
    memberKeysPending,
    memberKeysReseal,
    memberKeysRotateBegin,
    memberKeysRotateFinish,
    memberKeysRotatePut,
    memberKeysStale,
    memberKeysStatus
} from './features/memberKeys';
export type {
    RecoveryMaterial,
    SecrecyKdf,
    SecrecyStatePush,
    SecrecyStatus,
    SecrecyWrapMode,
    UserSecretKeyRow
} from './domain/secrecy';
export {
    WORKSPACE_INVITATION_TTL_SECONDS,
    workspaceKindSchema,
    workspaceSchema
} from './domain/workspace';
export {
    REMOTE_INSTANCES_MAX,
    REMOTE_LABEL_MAX,
    normalizeRemoteOrigin,
    remoteInstanceSchema,
    remoteOriginSchema
} from './domain/remoteInstance';
export type { RemoteInstance, RemoteInstanceRow } from './domain/remoteInstance';
export {
    EXTERNAL_FEATURE_ID_PATTERN,
    externalFeatureIdSchema,
    featureAccessSchema,
    featureIdSchema,
    isExternalFeatureId,
    WORKSPACE_CAPABILITIES,
    WORKSPACE_FEATURE_IDS,
    WORKSPACE_ROLE_NAME_MAX,
    workspaceCapabilitySchema,
    workspaceFeatureGrantSchema,
    workspaceFeatureIdSchema,
    workspacePermissionsSchema,
    workspaceRoleSchema
} from './domain/workspaceRole';
export type {
    ExternalFeatureId,
    FeatureAccess,
    FeatureId,
    ItemGrantOverride,
    WorkspaceCapability,
    WorkspaceFeatureGrant,
    WorkspaceFeatureId,
    WorkspacePermissions,
    WorkspaceRole,
    WorkspaceRoleRow
} from './domain/workspaceRole';
export type {
    Workspace,
    WorkspaceInvitationRow,
    WorkspaceKind,
    WorkspaceMemberRow,
    WorkspaceRow
} from './domain/workspace';
export {
    DEFAULT_METRIC_INTERVAL_SECONDS,
    DEFAULT_PROCESS_CAPTURE,
    DEFAULT_RETENTION_DAYS,
    devicePlatformSchema,
    devicePublicKeySchema,
    deviceSchema,
    deviceStatusSchema,
    terminalUser
} from './domain/device';
export type { Device, DevicePlatform, DeviceRow, DeviceStatus } from './domain/device';
export {
    isManagedPackageManager,
    packageManagerIdSchema,
    packageManagerSchema,
    pendingCountSchema,
    unmanagedUpdaterIdSchema
} from './domain/packages';
export type { PackageManager, PackageManagerId, UnmanagedUpdaterId } from './domain/packages';
export {
    agentInfoSchema,
    agentPolicySchema,
    AGENT_LINK_ALLOW_PROBE,
    agentServiceScopeSchema,
    AUTH_LOGIN_LIMIT,
    AUTH_SOURCE_LIMIT,
    authLoginSchema,
    authSourceSchema,
    authWindowSchema,
    cpuInfoSchema,
    deviceHardwareSchema,
    deviceReportSchema,
    deviceSecuritySchema,
    integrityReportSchema,
    mandatoryAccessControlSchema,
    netInterfaceKindSchema,
    netInterfaceSchema,
    openPortSchema,
    PERSISTENCE_ENTRY_LIMIT,
    persistenceEntrySchema,
    processCaptureSchema,
    processKindSchema,
    processSampleSchema,
    reportDiskSchema,
    reportProcessSchema,
    tcpConnectionSchema
} from './domain/report';
export type {
    AgentInfo,
    AgentPolicy,
    AgentServiceScope,
    AuthLogin,
    AuthSource,
    AuthWindow,
    CpuInfo,
    DeviceHardware,
    DeviceReport,
    DeviceSecurity,
    IntegrityReport,
    MandatoryAccessControl,
    NetInterface,
    NetInterfaceKind,
    OpenPort,
    PersistenceEntry,
    ProcessCapture,
    ProcessKind,
    ProcessSample,
    ReportDisk,
    ReportProcess,
    TcpConnection
} from './domain/report';
export {
    NOTIFICATION_CHANNEL_KINDS,
    NOTIFICATION_EMAIL_MAX,
    NOTIFICATION_LABEL_MAX,
    NOTIFICATION_TARGET_MAX,
    SYSTEM_NOTIFICATION_INFO,
    SYSTEM_NOTIFICATION_TARGET,
    systemNotificationTargetSchema,
    notificationChannelInputSchema,
    notificationChannelKindSchema,
    notificationChannelSchema,
    notificationChannelUsageSchema,
    notificationFeatureSchema,
    nativeNotificationFeatureSchema,
    notificationRouteInputSchema,
    notificationRouteSchema,
    notificationRouteTargetSchema,
    notificationTestSchema
} from './domain/notifications';
export type {
    NotificationChannel,
    NotificationChannelInput,
    NotificationChannelKind,
    NotificationChannelRow,
    NotificationChannelUsage,
    NotificationFeature,
    NativeNotificationFeature,
    NotificationRoute,
    NotificationRouteInput,
    NotificationRouteRow,
    NotificationRouteTarget,
    NotificationTest,
    SystemNotificationTarget
} from './domain/notifications';

export {
    FEATURE_REGISTRY,
    NOTIFYING_FEATURES,
    allFeatureDescriptors,
    featureDescriptor,
    featureNotifiesItself,
    featureLabel,
    itemNounForms,
    maybeFeatureDescriptor,
    registerExternalFeature
} from './domain/featureRegistry';
export type { FeatureDescriptor } from './domain/featureRegistry';
export {
    foreignRefSchema,
    itemAccessSchema,
    itemExtraOverridesSchema,
    itemGrantStateSchema,
    itemMoveDependencySchema,
    ITEM_COPY_CHUNK_CHARS,
    itemCopyCellSchema,
    itemCopyManifestSchema,
    itemCopyPlanSchema,
    itemCopyTargetSchema,
    itemMovePreviewSchema,
    itemTierSchema,
    itemRefSchema,
    itemRoleGrantSchema,
    itemRoleGrantViewSchema,
    itemShareSchema,
    itemShareStateSchema,
    shareBlockerSchema
} from './domain/sharing';
export type {
    ForeignRef,
    ItemAccess,
    ItemExtraOverrides,
    ItemGrantState,
    ItemMoveDependency,
    ItemCopyCell,
    ItemCopyManifest,
    ItemCopyPlan,
    ItemCopyTarget,
    ItemMovePreview,
    ItemRef,
    ItemRoleGrant,
    ItemRoleGrantRow,
    ItemRoleGrantView,
    ItemShare,
    ItemShareRow,
    ItemShareState,
    ShareBlocker
} from './domain/sharing';
export {
    itemGrantList,
    itemGrantSet,
    itemMove,
    itemCopyBegin,
    itemCopyChunk,
    itemCopyCommit,
    itemCopyExport,
    itemCopyPlan,
    itemCopyPut,
    itemCopyTarget,
    itemMovePreview,
    shareGet,
    shareSet,
    sharingCommands
} from './features/sharing';
export { linksCommands, projectLinksGet, projectLinksSet } from './features/links';
export { PROJECT_LINKED_FEATURES, SHAREABLE_FEATURES } from './domain/featureRegistry';
export {
    DNS_RECORD_TYPES,
    FEATURE_DOMAIN_HOST_MAX,
    dnsRecordSchema,
    domainStateSchema,
    featureDomainSchema
} from './domain/featureDomain';
export type { DnsRecord, DomainState, FeatureDomain } from './domain/featureDomain';
export {
    domainAdd,
    domainCommands,
    domainList,
    domainRemove,
    domainVerify
} from './features/domain';
export {
    metricSeriesPointSchema,
    metricSnapshotSchema,
    metricsBatchSchema,
    metricsResolutionSchema
} from './domain/metrics';
export type {
    MetricRow,
    MetricSeriesPoint,
    MetricSnapshot,
    MetricsBatch,
    MetricsResolution
} from './domain/metrics';
export { twoFactorSetupSchema, twoFactorStatusSchema } from './domain/twoFactor';
export {
    STEP_UP_MINUTES_DEFAULT,
    STEP_UP_MINUTES_MAX,
    STEP_UP_MINUTES_MIN,
    STEP_UP_STRICT_MINUTES,
    stepUpRequiredDetailsSchema,
    stepUpStatusSchema
} from './domain/stepUp';
export type { StepUpRequiredDetails, StepUpStatus } from './domain/stepUp';
export {
    LOGIN_HISTORY_DAYS,
    LOGIN_HISTORY_WINDOW_DAYS,
    loginChecksStatusSchema,
    loginEntrySchema,
    TRUSTED_BROWSER_DAYS,
    TRUSTED_BROWSERS_MAX,
    trustedBrowserSchema
} from './domain/loginChecks';
export type { LoginChecksStatus, LoginEntry, TrustedBrowser } from './domain/loginChecks';
export type {
    BackupCodeRow,
    TwoFactorRow,
    TwoFactorSetup,
    TwoFactorStatus
} from './domain/twoFactor';

export { homeCommands, homeSetLayout, homeShortcutPreview } from './features/home';
export {
    featureCommandRegistry,
    featureCommands,
    registerFeatureCommands
} from './features/registry';
export type {
    CommandInput,
    CommandOutput,
    FeatureCommandDescriptor,
    FeatureCommandName
} from './features/registry';
export {
    adminCommands,
    adminDeleteUser,
    adminExternalServices,
    adminExternalServicesSchema,
    adminFeatureFactSchema,
    adminFeatureStats,
    adminFeatureStatsSchema,
    adminMaintenanceDismissNotice,
    adminMaintenanceFeature,
    adminMaintenanceGet,
    adminMaintenancePriority,
    adminMaintenanceSchema,
    adminMaintenanceSeats,
    adminMaintenanceSignups,
    adminMaintenanceSite,
    adminPending,
    adminPendingSchema,
    adminSetUserRole,
    adminSetUserStatus,
    adminUserList,
    adminUserSchema
} from './features/admin';
export type {
    AdminExternalServices,
    AdminFeatureFact,
    AdminFeatureStats,
    AdminMaintenance,
    AdminPending,
    AdminUser
} from './features/admin';
export {
    debugBenchCatalog,
    debugBenchContextSchema,
    debugBenchProfileSchema,
    debugBenchReportSchema,
    debugBenchStart,
    debugCommands,
    debugE2eCatalog,
    debugE2eReportSchema,
    debugE2eScenarioReportSchema,
    debugE2eScenarioSchema,
    debugE2eStart,
    debugE2eStepSchema,
    debugE2eSweep,
    debugInstanceSchema,
    debugLoadFeatureSchema,
    debugLoadPhaseSchema,
    debugLoadReportSchema,
    debugLoadSampleSchema,
    debugLoadStart,
    debugMailCatalog,
    debugMailPreview,
    debugMailPreviewSchema,
    debugMailSampleSchema,
    debugMailSend,
    debugMailSenderKindSchema,
    debugOverview,
    debugPing,
    debugProbeResultSchema,
    debugProbeSchema,
    debugRunAbort,
    debugRunGet,
    debugRunKindSchema,
    debugRunList,
    debugRunSchema,
    debugRunStatusSchema,
    debugTaskSample,
    debugStepStatusSchema,
    debugTrackingClear,
    debugTrackingCompanionSchema,
    debugTrackingCreate,
    debugTrackingGet,
    debugTrackingSchema,
    debugTrackingSet,
    debugTrackingUse,
    debugWorkspaceSenderSchema
} from './features/debug';
export type {
    DebugBenchContext,
    DebugBenchProfile,
    DebugBenchReport,
    DebugE2eReport,
    DebugE2eScenario,
    DebugE2eScenarioReport,
    DebugE2eStep,
    DebugLoadFeature,
    DebugLoadPhase,
    DebugLoadReport,
    DebugLoadSample,
    DebugMailPreview,
    DebugMailSample,
    DebugProbe,
    DebugProbeResult,
    DebugRun,
    DebugRunKind,
    DebugStepStatus,
    DebugTracking,
    DebugTrackingCompanion,
    DebugWorkspaceSender
} from './features/debug';
export {
    workspaceActivate,
    workspaceAdd,
    workspaceCommands,
    workspaceDelete,
    workspaceLeave,
    workspaceMemberShares,
    workspaceRemoveMember,
    workspaceInvite,
    workspaceInvitations,
    workspaceCancelInvite,
    workspaceAcceptInvite,
    workspaceDeclineInvite,
    workspaceAssignRole,
    workspaceFeatureAccessSet,
    workspaceRename,
    workspaceRoleCreate,
    workspaceRoleDelete,
    workspaceRoleList,
    workspaceRoleSetDefault,
    workspaceRoleUpdate,
    workspaceSetFavorite
} from './features/workspace';
export {
    remoteAdd,
    remoteCommands,
    remoteList,
    remoteRemove,
    remoteRename,
    remoteReorder
} from './features/remote';
export {
    AVATAR_MAX_LENGTH,
    THEME_IMAGE_MAX_LENGTH,
    THEME_SLOT_COUNT,
    THEME_SLOT_IMAGE_MAX_LENGTH,
    themeStateSchema,
    accountPlanSchema,
    userCommands,
    userDeleteAccount,
    userExportPartSchema,
    userExportPrepare,
    userExportPreview,
    userInvitations,
    userPlan,
    userSetAvatar,
    userSetColor,
    userSetSetting,
    userSetTheme,
    userSetUsername
} from './features/user';
export type { ThemeStateDTO, UserExportPart } from './features/user';
export {
    agentCollect,
    agentDeviceKey,
    agentCommands,
    agentDropPrivileges,
    agentElevate,
    agentFilesAnalyze,
    agentFilesDownload,
    agentFilesList,
    agentFilesMutate,
    agentFilesSearch,
    agentFilesPut,
    agentDockerAction,
    agentDockerInventory,
    agentDockerStats,
    agentLifecycle,
    agentListPackages,
    agentLogQuery,
    agentLogSources,
    agentPower,
    agentSetAutostart,
    agentSubscribe,
    agentTermOpen,
    agentUnsubscribe,
    agentUpdate,
    agentUpgradePackages
} from './features/agent';
export {
    notifyChannelAdd,
    notifyChannelDelete,
    notifyChannelList,
    notifyChannelReorder,
    notifyChannelTest,
    notifyChannelUpdate,
    notifyChannelUsage,
    notifyCommands,
    notifyNoticeCount,
    notifyNoticeGet,
    notifyNoticeHide,
    notifyNoticeReset,
    notifyRouteGet,
    notifyRouteSet,
    notifyRouteTest
} from './features/notify';
export { stepUpCommands, stepUpConfirm, stepUpSetInterval, stepUpStatus } from './features/stepUp';
export { taskAttach, taskCancel, taskCommands, taskDismiss } from './features/task';
export {
    loginChecksCommands,
    loginChecksForgetBrowser,
    loginChecksForgetBrowsers,
    loginChecksHistory,
    loginChecksLogoutOthers,
    loginChecksPhoneConfirm,
    loginChecksPhoneRemove,
    loginChecksPhoneStart,
    loginChecksSetEmail,
    loginChecksSetSms,
    loginChecksStatus
} from './features/loginChecks';
export {
    twoFactorCommands,
    twoFactorDisable,
    twoFactorEnable,
    twoFactorGetStatus,
    twoFactorRegenBackup,
    twoFactorSetup
} from './features/twoFactor';
export {
    secrecyCommands,
    secrecyDisable,
    secrecyEnable,
    secrecyHold,
    secrecyLock,
    secrecyRegenerateRecovery,
    secrecySetReauth,
    secrecyStatus,
    secrecyTouch,
    secrecyUnlock
} from './features/secrecy';
export {
    LOGS_PAGE_DEFAULT,
    LOGS_PAGE_MAX,
    logFilterSchema,
    logsCommands,
    logsFacetSchema,
    logsFacetUserSchema,
    logsFacets,
    logsList
} from './features/logs';
export type { LogFilter } from './features/logs';
export {
    FEEDBACK_PAGE_DEFAULT,
    FEEDBACK_PAGE_MAX,
    feedbackCommands,
    feedbackDelete,
    feedbackFilterSchema,
    feedbackList,
    feedbackSetStatus,
    feedbackSubmit
} from './features/feedback';
export type { FeedbackFilter } from './features/feedback';

export { authKeySchema, passwordProofSchema } from './domain/auth';
export type { PasswordProof } from './domain/auth';
export {
    authParamsResponseSchema,
    changePasswordRequestSchema,
    changePasswordResponseSchema,
    loginChallengeRequestSchema,
    loginPendingSchema,
    loginRequestSchema,
    loginResponseSchema,
    loginStepSchema,
    loginVerifyRequestSchema,
    meResponseSchema,
    passwordResetCompleteRequestSchema,
    passwordResetCompleteResponseSchema,
    passwordResetStartRequestSchema,
    passwordResetVerifyRequestSchema,
    passwordResetVerifyResponseSchema,
    passwordSchema,
    refreshRequestSchema,
    refreshResponseSchema,
    sessionBundleSchema,
    sessionTokensSchema,
    signupAvailabilitySchema,
    signupCompleteRequestSchema,
    signupCompleteResponseSchema,
    signupStartRequestSchema,
    signupStartResponseSchema,
    signupStatusSchema,
    signupVerifyRequestSchema,
    signupVerifyResponseSchema,
    wsTicketResponseSchema
} from './http/auth';
export type {
    AuthParamsResponse,
    ChangePasswordRequest,
    ChangePasswordResponse,
    LoginChallengeRequest,
    LoginPending,
    LoginRequest,
    LoginResponse,
    LoginStep,
    LoginVerifyRequest,
    MeResponse,
    PasswordResetCompleteRequest,
    PasswordResetCompleteResponse,
    PasswordResetStartRequest,
    PasswordResetVerifyRequest,
    PasswordResetVerifyResponse,
    RefreshRequest,
    RefreshResponse,
    SessionBundle,
    SessionTokens,
    SignupAvailability,
    SignupCompleteRequest,
    SignupCompleteResponse,
    SignupStartRequest,
    SignupStartResponse,
    SignupStatus,
    SignupVerifyRequest,
    SignupVerifyResponse,
    WsTicketResponse
} from './http/auth';
export {
    AGENT_TARGETS,
    agentManifestSchema,
    agentManifestTargetSchema,
    agentTargetSchema,
    agentTargetsResponseSchema,
    agentTargetStatusSchema,
    enrollDeviceRequestSchema,
    enrollDeviceResponseSchema,
    LINK_CODE_MAX_USES,
    LINK_CODE_TTL_MAX_SECONDS,
    linkCodeRequestSchema,
    linkCodeResponseSchema,
    linkCodesListResponseSchema
} from './http/device';
export type {
    AgentManifest,
    AgentManifestTarget,
    AgentOs,
    AgentTarget,
    AgentTargetMeta,
    AgentTargetsResponse,
    AgentTargetStatus,
    EnrollDeviceRequest,
    EnrollDeviceResponse,
    LinkCodeRequest,
    LinkCodeResponse,
    LinkCodesListResponse
} from './http/device';
export {
    BUILD_MANIFEST_PATH,
    bootTaskSchema,
    bootTaskStateSchema,
    buildManifestSchema,
    serverStatusSchema
} from './http/status';
export type { BootTask, BootTaskState, BuildManifest, ServerStatus } from './http/status';

export { compareVersions, isNewerVersion } from './utils/version';
