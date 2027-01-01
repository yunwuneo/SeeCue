export const RELATIONSHIP_STAGES = [
  { value: "initial", label: "刚认识", desc: "刚加好友/刚认识，还在建立初步好感与安全感" },
  { value: "warming", label: "聊得还行", desc: "能自然接话，开始共享日常与兴趣话题" },
  { value: "flirting", label: "有点暧昧", desc: "有来有回的情绪张力，适合适度试探与推进邀约" },
  { value: "cooling", label: "有点冷场", desc: "回复变慢、话题变浅或有轻微冷战/误会" },
  { value: "dating", label: "在一起了", desc: "恋爱/亲密关系期，关注深度沟通与情绪价值" },
  { value: "work", label: "工作往来", desc: "边界清晰、注重分寸感与专业得体" },
  { value: "friend", label: "普通朋友", desc: "轻松松弛、不过度越界的日常社交" },
] as const;

export type RelationshipStage = (typeof RELATIONSHIP_STAGES)[number]["value"];

export const TRAIT_CATEGORIES = [
  { value: "interest", label: "兴趣喜好" },
  { value: "aesthetic", label: "审美氛围" },
  { value: "personality", label: "性格底色" },
  { value: "comm_style", label: "沟通节奏" },
  { value: "boundary", label: "雷区与边界" },
  { value: "background", label: "生活背景" },
] as const;

export type TraitCategory = (typeof TRAIT_CATEGORIES)[number]["value"];
export type TraitSourceType = "cold_start_social" | "real_chat" | "user_manual";
export type ConfidenceLevel = "low" | "medium" | "high";
export type TraitStatus = "hypothesis" | "verified" | "contradicted" | "archived";

export type SimulationMode = "coach" | "sandbox" | "postmortem";
export type SimulationFeedback = "adopted" | "ooc" | "too_cringey" | "worked" | "backfired";

export interface SurfaceStyle {
  sentenceLength: string;      // 如：短句为主，习惯把一句话拆成 2-3 条发
  punctuationHabit: string;    // 如：句尾少用句号和感叹号，常用空格或直接换行
  catchphrases: string[];      // 口癖/高频语气词，如：笑死、有一说一、行吧
  emojiHabit: string;          // 表情包/Emoji 倾向
  chunkingHabit: string;       // 分条发送习惯
}

export interface CorePersona {
  humorStyle: string;          // 幽默类型：冷幽默/轻微自嘲/吐槽
  expressionBoundary: string;  // 表达边界：克制、不讨好、不急于证明自己
  socialVibe: string;          // 整体气质关键词
}

export interface SelfLifeProfile {
  interests: string[];            // 最多 12 项
  lifestyle: string;              // <= 200 字
  appearanceAndStyle: string;     // <= 200 字（外在形象、穿搭审美与气质）
  publicExpressionStyle: string;  // <= 160 字（公开社媒表达特点）
  publicImpression: string;       // <= 200 字（主页第一印象与反差感）
  valueHighlights: string[];      // 最多 8 项
  selfBioSummary: string;         // <= 120 字
  sourceSummary?: {
    lastMergedAt?: number;
    mergedSnapshotIds?: string[];
  };
}

export interface SelfProfileRecord {
  id: string;
  name: string;
  surfaceStyle: SurfaceStyle;
  corePersona: CorePersona;
  antiPatterns: string[];      // 绝对雷区，如：禁用“宝/亲爱的”、禁用油腻土味情话、不写说教小作文
  lifeProfile: SelfLifeProfile;
  updatedAt: number;
}

export interface StyleSampleRecord {
  id: string;
  profileId: string;
  scenarioTag: string;
  contextPrompt: string;
  myActualReply: string;
  whyItWorks: string | null;
  createdAt: number;
}

export interface ContactRecord {
  id: string;
  nickname: string;
  avatarAssetId: string | null;
  relationshipStage: RelationshipStage;
  currentGoal: string | null;
  summaryNote: string | null;
  createdAt: number;
  updatedAt: number;
  // Computed counts for list views
  pendingProposalsCount?: number;
  sessionsCount?: number;
  traitsCount?: number;
}

export interface ContactTraitRecord {
  id: string;
  contactId: string;
  category: TraitCategory;
  traitKey: string;
  traitValue: string;
  sourceType: TraitSourceType;
  confidence: ConfidenceLevel;
  status: TraitStatus;
  evidenceRef: string | null;
  supersedesTraitId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface MediaAssetRecord {
  id: string;
  contactId: string | null;
  assetType:
    | "social_profile"
    | "moments"
    | "chat_screenshot"
    | "social_item_image"
    | "social_video_frame"
    | "agent_attachment";
  filePath: string;
  sha256: string;
  vlmRawJson: string | null;
  createdAt: number;
}

export interface ChatSessionRecord {
  id: string;
  contactId: string;
  source: "screenshot" | "text_paste" | "csv";
  title: string | null;
  summary: string | null;
  moodArc: string | null;
  occurredAt: number | null;
  extractionStatus: "pending" | "done" | "failed";
  createdAt: number;
  messageCount?: number;
}

export interface ChatMessageRecord {
  id: string;
  sessionId: string;
  contactId: string;
  sender: "self" | "target" | "system";
  msgType: "text" | "sticker" | "image_desc" | "quote";
  content: string;
  quotedContent: string | null;
  seqOrder: number;
  sentAtLabel: string | null;
}

export interface MemoryFactRecord {
  id: string;
  contactId: string;
  category: "preference" | "event" | "schedule" | "person" | "taboo";
  factText: string;
  importance: number;
  isActive: boolean;
  sourceSessionId: string | null;
  createdAt: number;
}

export interface EpisodicLessonRecord {
  id: string;
  contactId: string;
  polarity: "positive" | "negative";
  scenarioTag: string;
  triggerAction: string;
  targetReaction: string;
  actionableRule: string;
  evidenceCount: number;
  sourceSessionId: string | null;
  createdAt: number;
}

export interface ProposalPayload {
  category: TraitCategory;
  traitKey: string;
  traitValue: string;
  confidence: ConfidenceLevel;
  status: TraitStatus;
  evidenceSnippet?: string;
}

export type ProposalAction = "add" | "verify" | "override" | "contradict";

export interface ProfileChangeProposalRecord {
  id: string;
  contactId: string;
  sourceSessionId: string | null;
  action: ProposalAction;
  targetTraitId: string | null;
  proposedPayload: ProposalPayload;
  reasoning: string;
  status: "pending" | "accepted" | "rejected";
  createdAt: number;
}

export interface CoachStrategyOption {
  riskLevel: "conservative" | "balanced" | "bold";
  riskLabel: string;
  strategyName: string;
  strategicIntent: string;
  pitfallCheck: string;
  messages: string[]; // 分条发送的拟真参考台词
  toneNotes: string;
}

export interface CoachRefinementMeta {
  rootSimulationId: string;
  parentSimulationId: string;
  instruction: string;
  version: number; // >= 2
}

export interface CoachSimulationOutput {
  mode: "coach";
  situationAnalysis: {
    surfaceMeaning: string;
    subtext: string;
    emotionalTemperature: string;
    confidenceCaveat: string;
  };
  antiPitfallAlerts: string[];
  options: CoachStrategyOption[];
  refinementSummary?: string;
  refinement?: CoachRefinementMeta;
}

export interface SandboxReactionBranch {
  moodBaseline: "high_interest" | "neutral" | "guarded_or_sensitive";
  moodLabel: string;
  probability: string;
  likelyReplies: string[];
  innerThought: string;
  riskWarning: string;
  followUpTip: string;
}

export interface SandboxSimulationOutput {
  mode: "sandbox";
  draftDiagnosis: {
    overallRisk: "low" | "medium" | "high";
    oocCheck: string;
    strengths: string[];
    risks: string[];
  };
  branches: SandboxReactionBranch[];
  saferRewrite?: string[];
}

export interface PostmortemTurningPoint {
  quote: string;
  speaker: "self" | "target";
  impact: "positive" | "negative" | "missed_opportunity";
  analysis: string;
  betterAlternative?: string[];
}

export interface PostmortemSuggestedLesson {
  polarity: "positive" | "negative";
  scenarioTag: string;
  triggerAction: string;
  targetReaction: string;
  actionableRule: string;
}

export interface PostmortemSimulationOutput {
  mode: "postmortem";
  overallVerdict: string;
  moodTrajectory: string;
  turningPoints: PostmortemTurningPoint[];
  extractedTakeaways: string[];
  suggestedLessons?: PostmortemSuggestedLesson[];
  nextStepAdvice: string;
}

export type SimulationOutput =
  | CoachSimulationOutput
  | SandboxSimulationOutput
  | PostmortemSimulationOutput;

export interface SimulationRecord {
  id: string;
  contactId: string;
  mode: SimulationMode;
  stageSnapshot: string;
  userGoal: string | null;
  inputContext: string;
  retrievedRefs: {
    factIds: string[];
    lessonIds: string[];
    sampleIds: string[];
    traitIds: string[];
  } | null;
  outputJson: SimulationOutput;
  selectedOptionIdx: number | null;
  userFeedback: SimulationFeedback | null;
  feedbackNote: string | null;
  createdAt: number;
}

// ==========================================
// Social Profile Collection & Quick Build
// ==========================================

export type SocialPlatform = "douyin" | "xiaohongshu" | "weibo";
export type SocialSectionKey = "posts" | "recommends" | "likes" | "favorites";
export const ALL_SOCIAL_SECTION_KEYS: SocialSectionKey[] = [
  "posts",
  "recommends",
  "likes",
  "favorites",
];
export type SocialSourceSection =
  | "profile"
  | "posts"
  | "recommends"
  | "likes"
  | "favorites"
  | "mixed"
  | "manual";
export type SocialSectionStatus =
  | "collected"
  | "partial"
  | "private"
  | "login_required"
  | "empty"
  | "unsupported"
  | "skipped"
  | "failed";

export interface SocialProfileInfo {
  nickname?: string;
  handle?: string;
  uid?: string;
  bio?: string;
  ipLocation?: string;
  gender?: string;
  verifiedText?: string;
  stats: Array<{ label: string; value: string }>;
  tags: string[];
}

export type SocialCollectOwnerType = "contact" | "self";
export type SocialItemMediaType = "text" | "image" | "image_set" | "video";
export type SocialMediaSelectionReason = "high_value" | "low_text_info";
export type SocialMediaCaptureStatus =
  | "not_selected"
  | "captured"
  | "degraded_cover_only"
  | "failed";

export interface SocialCapturedMediaRef {
  assetId: string;
  kind: "image" | "cover" | "video_frame";
  timestampSec?: number;
}

export interface SocialItemMediaMeta {
  mediaType: SocialItemMediaType;
  imageCount?: number;
  durationSec?: number;
  isPinned?: boolean;
  selectedForDeepDive: boolean;
  selectionReason?: SocialMediaSelectionReason;
  selectionReasons?: SocialMediaSelectionReason[];
  selectionNote?: string;
  captureStatus: SocialMediaCaptureStatus;
  capturedAssetIds: string[];
  capturedMedia?: SocialCapturedMediaRef[];
  captureError?: string;
}

export interface SocialItemVisualInsight {
  visualSummary: string;
  sceneAndSetting: string;
  subjectPresentation?: string;
  aestheticAndVibe: string[];
  lifestyleClues: string[];
  textInImage?: string;
  personaRelevance: "high" | "medium" | "low";
}

export interface CachedSocialItemVisualInsight {
  itemId: string;
  section: SocialSectionKey;
  assetIds: string[];
  visionModel: string;
  analyzedAt: number;
  insight: SocialItemVisualInsight;
}

export interface VisualAnalysisStats {
  analyzedCount: number;
  cachedCount: number;
  failedCount: number;
  skippedReason?: string;
}

export interface SelfSocialFusionSuggestionItem {
  field:
    | "lifeProfile.interests"
    | "lifeProfile.lifestyle"
    | "lifeProfile.appearanceAndStyle"
    | "lifeProfile.publicExpressionStyle"
    | "lifeProfile.publicImpression"
    | "lifeProfile.valueHighlights"
    | "lifeProfile.selfBioSummary"
    | "corePersona.humorStyle"
    | "corePersona.expressionBoundary"
    | "corePersona.socialVibe"
    | "antiPatterns";
  label: string;
  changeType: "add" | "supplement" | "conflict";
  confidence: "high" | "medium" | "low";
  currentValue: string | string[];
  suggestedValue: string | string[];
  reason: string;
  usedVisualDeepDive?: boolean;
  evidenceItemIds?: string[];
  evidenceQuotes?: string[];
  evidenceAssetIds?: string[];
}

export interface SelfSocialFusionDraft {
  status: "pending" | "merged" | "dismissed";
  generatedAt: number;
  mergedAt?: number;
  mergedCount?: number;
  personaSummaryNote: string;
  mergedLifeProfile: SelfLifeProfile;
  suggestions: SelfSocialFusionSuggestionItem[];
  visualAnalysisStats?: VisualAnalysisStats;
}

export interface SocialSectionItem {
  id: string;
  title?: string;
  text: string;
  publishedAt?: string;
  likesText?: string;
  tags: string[];
  isRepost?: boolean;
  url?: string;
  media?: SocialItemMediaMeta;
}

export interface SocialSectionResult {
  key: SocialSectionKey;
  status: SocialSectionStatus;
  statusMessage?: string;
  items: SocialSectionItem[];
}

export interface SocialProfileCollection {
  platform: SocialPlatform;
  inputUrl: string;
  resolvedUrl: string;
  collectedAt: number;
  profile: SocialProfileInfo;
  sections: Record<SocialSectionKey, SocialSectionResult>;
}

export interface SocialArchiveBatchDigest {
  periodLabel: string;
  recurringThemes: string[];
  interestSignals: string[];
  aestheticAndTone: string;
  notableChangesOrContrast: string;
  representativeEvidence: Array<{
    itemId: string;
    quote: string;
  }>;
}

export interface CachedSocialArchiveBatchDigest {
  cacheKey: string;
  section: SocialSectionKey;
  model: string;
  itemCount: number;
  createdAt: number;
  digest: SocialArchiveBatchDigest;
}

export interface SocialArchiveDigestCache {
  version: 1;
  entries: Record<string, CachedSocialArchiveBatchDigest>;
}

export interface SocialArchiveDigestStats {
  mode: "direct" | "tiered_map_reduce";
  totalItems: number;
  recentFocusCount: number;
  archiveItemCount: number;
  sampledArchiveCount: number;
  batchCount: number;
  cachedBatchCount: number;
  failedBatchCount: number;
}

export interface SocialSnapshotSummary {
  summaryKind?: "contact_cold_start" | "self_merge";
  personaCautionNote: string;
  suggestedIcebreakers: Array<{
    angle: string;
    openerIdea: string;
    whyLowRisk: string;
  }>;
  createdTraitIds: string[];
  builtAt: number;
  includedSections: SocialSectionKey[];
  supplementaryNote?: string;
  selfFusion?: SelfSocialFusionDraft;
  visualAnalysisStats?: VisualAnalysisStats;
  archiveDigestStats?: SocialArchiveDigestStats;
}

export interface SocialSnapshotRecord {
  id: string;
  ownerType: SocialCollectOwnerType;
  contactId: string | null;
  selfProfileId: string | null;
  platform: SocialPlatform;
  sourceUrl: string;
  resolvedUrl: string;
  profile: SocialProfileInfo;
  sections: Record<SocialSectionKey, SocialSectionResult>;
  summary: SocialSnapshotSummary | null;
  visualInsights: Record<string, CachedSocialItemVisualInsight>;
  archiveDigestCache?: SocialArchiveDigestCache | null;
  status: "collected" | "partial" | "built";
  createdAt: number;
  updatedAt: number;
}

export type SocialCollectPhase =
  | "launching"
  | "navigating"
  | "profile"
  | "posts"
  | "recommends"
  | "likes"
  | "favorites"
  | "selecting_media"
  | "capturing_media";

export type SocialCollectJobStatus =
  | "launching"
  | "navigating"
  | "waiting_for_user"
  | "collecting"
  | "completed"
  | "failed"
  | "cancelled";

export type SocialCollectWaitReason =
  | "login"
  | "captcha"
  | "single_post"
  | "unknown";

export interface SocialCollectLogEntry {
  ts: number;
  level: "info" | "warn" | "error";
  text: string;
}

export interface SocialCollectSectionProgress {
  status: SocialSectionStatus | "pending" | "collecting";
  count: number;
  message?: string;
}

export type RuntimePlatform = "web" | "desktop" | "android" | "ios";

export type RuntimeDeploymentMode = "self-hosted" | "public-web" | "desktop" | "mobile";

export interface RuntimeStorageSummary {
  kind: "browser" | "local";
  usageBytes?: number;
  quotaBytes?: number;
  label?: string;
}

export interface RuntimeInfo {
  platform: RuntimePlatform;
  deploymentMode?: RuntimeDeploymentMode;
  storage?: RuntimeStorageSummary;
}

export interface SocialCollectJobState {
  jobId: string;
  ownerType: SocialCollectOwnerType;
  ownerId: string;
  ownerLabel: string;
  contactId: string;
  contactNickname: string;
  platform: SocialPlatform;
  inputUrl: string;
  resolvedUrl?: string;
  requestedSections: Record<SocialSectionKey, boolean>;
  status: SocialCollectJobStatus;
  phase: SocialCollectPhase;
  browserMode: "headless" | "visible";
  windowVisible: boolean;
  escalatingToVisible?: boolean;
  browserTransition?: "to_visible" | "to_headless";
  maxItemsPerSection?: number | null;
  finishEarlyRequested?: boolean;
  finishedEarly?: boolean;
  waitUrl?: string;
  waitReason?: SocialCollectWaitReason;
  waitMessage?: string;
  waitRetryNotice?: string;
  currentUrl?: string;
  pageHint?: string;
  sectionProgress: Record<SocialSectionKey, SocialCollectSectionProgress>;
  mediaCaptureProgress?: {
    status: "pending" | "selecting" | "capturing" | "done" | "degraded" | "skipped";
    total: number;
    captured: number;
    framesCaptured: number;
    degradedCount: number;
    failedCount: number;
    currentItemTitle?: string;
    skipReason?: "disabled" | "limit_zero" | "no_candidates" | "user_skipped";
  };
  logs: SocialCollectLogEntry[];
  snapshotId?: string;
  snapshotMeta?: {
    id: string;
    platform: SocialPlatform;
    nickname?: string;
    sectionCounts: Record<SocialSectionKey, number>;
    totalItems: number;
    status: SocialSnapshotRecord["status"];
    finishedEarly?: boolean;
  };
  snapshot?: SocialSnapshotRecord;
  errorCode?: string;
  errorMessage?: string;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
}

export interface SocialBusyJobSummary {
  ownerType: SocialCollectOwnerType;
  ownerId: string;
  contactId: string;
  contactNickname: string;
  platform: SocialPlatform;
  status: SocialCollectJobStatus;
  startedAt: number;
}

export interface SocialBrowserRuntimeStatus {
  available: boolean;
  browserName?: string;
  executablePath?: string;
  webviewVersion?: string | null;
  source?: "env" | "chrome" | "edge" | "chromium" | "playwright" | "android_webview" | "ios_wkwebview";
  dataDir: string;
  browserRunning: boolean;
  windowVisible: boolean;
  windowOpen: boolean;
  mode?: "headless" | "visible";
  hint?: string;
}

export interface TraitEvidenceRef {
  snapshotId?: string;
  platform?: SocialPlatform;
  sourceSection?: SocialSourceSection;
  assetIds?: string[];
  sessionId?: string;
  snippet?: string;
}

export interface ContactBundle {
  contact: ContactRecord;
  traits: ContactTraitRecord[];
  proposals: ProfileChangeProposalRecord[];
  sessions: ChatSessionRecord[];
  facts: MemoryFactRecord[];
  lessons: EpisodicLessonRecord[];
  simulations: SimulationRecord[];
  socialSnapshots: SocialSnapshotRecord[];
}

// ==========================================
// App Settings (SQLite-backed)
// ==========================================

export interface SocialMediaAnalysisSettings {
  enabled: boolean;                 // 默认 true
  maxItemsPerSnapshot: number;      // 默认 4，范围 0..10（0 等效关闭）
  maxImagesPerItem: number;         // 默认 2，范围 1..4
  enableVideoFrameCapture: boolean; // 默认 true
  maxFramesPerVideo: number;        // 默认 3，范围 1..4
  useAiSelection: boolean;          // 默认 true
}

export interface AppSettingsSnapshot {
  socialMediaAnalysis: SocialMediaAnalysisSettings;
  debugMode: boolean;
  lastBackupExportAt?: string | null;
  defaults: SocialMediaAnalysisSettings;
  aiVisionAvailable: boolean;
  visionModel: string;
  updatedAt: number | null;
  runtime?: RuntimeInfo;
  compliance: ComplianceStatusSummary;
}

// ==========================================
// Mainland China Privacy & AI Compliance
// ==========================================

export const COMPLIANCE_SETTINGS_KEY = "compliance_consent" as const;
export const CURRENT_PRIVACY_POLICY_VERSION = 1 as const;
export const CURRENT_AI_CONSENT_VERSION = 1 as const;
export const CURRENT_SOCIAL_COLLECT_NOTICE_VERSION = 1 as const;
export const DESKTOP_CAPTURE_CONSENT_VERSION = 1 as const;

export interface ComplianceConsentRecord {
  schemaVersion: 1;
  policyVersion: number | null;
  privacyPolicyAcceptedAt: number | null;
  privacyPolicyDeclinedAt: number | null;
  aiConsentVersion: number | null;
  aiConsentGrantedAt: number | null;
  aiConsentedOrigins: string[];
  aiConsentedOriginTimestamps?: Record<string, number>;
  aiConsentRevokedAt: number | null;
  socialCollectNoticeVersion: number | null;
  socialCollectNoticeAcceptedAt: number | null;
  desktopCaptureConsentVersion: number;
  desktopCaptureConsentedAt: string | null;
  desktopCaptureRevokedAt: string | null;
  updatedAt: number;
}

export interface AiConsentEndpointInfo {
  origin: string;
  roles: Array<"chat" | "vision">;
  models: string[];
  providerLabel: string; // "DeepSeek 官方" | "本机/局域网自建服务" | "自定义第三方服务"
  isDefaultOfficial: boolean;
  isLocalOrLan: boolean;
  crossBorderRisk: boolean; // 非 DeepSeek 官方且非本机/内网时 true
}

export type AiConsentRequiredReason =
  | "never_granted"
  | "version_outdated"
  | "new_origin"
  | "revoked";

export interface AuthorizedAiEndpointInfo {
  origin: string;
  providerLabel: string;
  isDefaultOfficial: boolean;
  consentedAt: number | null;
}

export interface ComplianceStatusSummary {
  consent: ComplianceConsentRecord;
  requiredVersions: {
    privacyPolicy: number;
    aiConsent: number;
    socialCollectNotice: number;
    desktopCaptureConsent: number;
  };
  privacyPolicyAccepted: boolean;
  privacyPolicyDeclined: boolean;
  socialCollectNoticeAccepted: boolean;
  desktopCaptureConsented: boolean;
  aiConsentState: "granted" | "needs_consent" | "privacy_required";
  configuredEndpoints: AiConsentEndpointInfo[];
  missingOrigins: string[];
  authorizedEndpoints: AuthorizedAiEndpointInfo[];
}

export interface ComplianceErrorPayload {
  error: string;
  code: "privacy_policy_required" | "ai_consent_required";
  reason?: AiConsentRequiredReason;
  requiredVersion: number;
  missingOrigins?: string[];
  endpoints?: AiConsentEndpointInfo[];
}

// ==========================================
// Local Environment Settings (.env.local)
// ==========================================

export interface AiRuntimeStatus {
  deepseekConfigured: boolean;
  deepseekBaseUrl: string;
  chatModel: string;
  reasonerModel: string;
  visionConfigured: boolean;
  visionBaseUrl: string;
  visionModel: string;
}

export type EnvSecretKey = "DEEPSEEK_API_KEY" | "VISION_API_KEY";

export type EnvPlainKey =
  | "DEEPSEEK_BASE_URL"
  | "DEEPSEEK_CHAT_MODEL"
  | "DEEPSEEK_REASONER_MODEL"
  | "DEEPSEEK_VISION_MODEL"
  | "VISION_BASE_URL"
  | "VISION_MODEL"
  | "DATABASE_PATH"
  | "UPLOAD_DIR"
  | "SOCIAL_BROWSER_EXECUTABLE_PATH"
  | "SOCIAL_BROWSER_DATA_DIR";

type EnvPathKey = "DATABASE_PATH" | "UPLOAD_DIR" | "SOCIAL_BROWSER_EXECUTABLE_PATH" | "SOCIAL_BROWSER_DATA_DIR";

export type EnvSettingKey = EnvSecretKey | EnvPlainKey;

export type EnvValueSource = "browser" | "env.local" | "env" | "process" | "default";

export interface EnvSecretFieldState {
  configured: boolean;
  maskedValue: string | null;
  isPlaceholder: boolean;
  source: EnvValueSource;
}

export interface EnvPlainFieldState {
  value: string;
  effectiveValue: string;
  defaultValue: string;
  source: EnvValueSource;
}

export interface EnvSettingsResponse {
  targetFile?: string;
  targetFileExists: boolean;
  editable: boolean;
  accessContext: {
    isLoopbackHost: boolean;
    isBrowserLocal?: boolean;
  };
  deploymentMode?: RuntimeDeploymentMode;
  storage?: RuntimeStorageSummary;
  runtime?: RuntimeInfo;
  dataRootDir?: string;
  secrets: Record<EnvSecretKey, EnvSecretFieldState>;
  values: Record<Exclude<EnvPlainKey, EnvPathKey>, EnvPlainFieldState> &
    Partial<Record<EnvPathKey, EnvPlainFieldState>>;
  aiStatus: AiRuntimeStatus;
  browserStatus: SocialBrowserRuntimeStatus;
  resolvedPaths?: {
    databasePath: string;
    activeDatabasePath: string | null;
    uploadDir: string;
    socialBrowserDataDir: string;
  };
  requiresRestart: boolean;
  restartReasons: string[];
  requiresBrowserRestart: boolean;
  browserRestartReasons: string[];
  warnings: string[];
  updatedKeys?: EnvSettingKey[];
}

export type EnvSecretFieldUpdate =
  | { mode: "keep" }
  | { mode: "set"; value: string }
  | { mode: "clear" };

export interface EnvSettingsUpdatePayload {
  secrets?: Partial<Record<EnvSecretKey, EnvSecretFieldUpdate>>;
  values?: Partial<Record<EnvPlainKey, string | null>>;
}

export type EnvConnectionTestErrorCode =
  | "not_configured"
  | "blocked_host"
  | "auth_failed"
  | "model_not_found"
  | "timeout"
  | "redirect_blocked"
  | "network_error"
  | "upstream_error";

export interface EnvConnectionTestTargetResult {
  configured: boolean;
  ok: boolean;
  baseUrl: string;
  model: string;
  method?: "models" | "chat_completion";
  latencyMs?: number;
  modelFoundInList?: boolean | null;
  errorCode?: EnvConnectionTestErrorCode;
  message: string;
  reusedDeepseek?: boolean;
}

export interface EnvConnectionTestResponse {
  deepseek?: EnvConnectionTestTargetResult;
  vision?: EnvConnectionTestTargetResult;
}

// ==========================================
// Workspace Overview (Landing Dashboard)
// ==========================================

export type OverviewActivityKind =
  | "simulation"
  | "chat_session"
  | "proposal"
  | "social_snapshot";

export interface OverviewActivityItem {
  id: string;
  kind: OverviewActivityKind;
  ownerType: "contact" | "self";
  contactId: string | null;
  contactNickname: string | null;
  title: string;
  summary: string;
  meta?: string;
  createdAt: number;
}

export interface OverviewPendingProposal {
  id: string;
  contactId: string;
  contactNickname: string;
  relationshipStage: RelationshipStage;
  action: ProposalAction;
  traitKey: string | null;
  reasoning: string;
  createdAt: number;
}

export interface OverviewContactSummary {
  id: string;
  nickname: string;
  relationshipStage: RelationshipStage;
  pendingProposalsCount: number;
  sessionsCount: number;
  traitsCount: number;
  lastActivityAt: number;
}

export interface WorkspaceReadiness {
  aiConfigured: boolean;
  visionConfigured: boolean;
  selfProfileCustomized: boolean;
  selfStyleSampleCount: number;
  selfSocialSnapshotCount: number;
  hasContacts: boolean;
  hasSimulation: boolean;
}

export interface WorkspaceOverviewStats {
  contactsCount: number;
  simulationsTotal: number;
  simulationsLast7Days: number;
  pendingProposalsCount: number;
  traitsVerifiedCount: number;
  traitsHypothesisCount: number;
  memoryFactsActiveCount: number;
  episodicLessonsCount: number;
  chatSessionsCount: number;
  styleSamplesCount: number;
}

export interface WorkspaceOverview {
  stats: WorkspaceOverviewStats;
  readiness: WorkspaceReadiness;
  ai: AiRuntimeStatus;
  pendingProposals: OverviewPendingProposal[];
  recentContacts: OverviewContactSummary[];
  recentActivities: OverviewActivityItem[];
  generatedAt: number;
}

// ==========================================
// Portable Backup & Restore (Milestone 2)
// ==========================================

export interface BackupManifest {
  formatVersion: 1;
  schemaVersion: number;
  appVersion: string;
  appBuild?: string;
  sourcePlatform: RuntimePlatform;
  exportedAt: string;
  includeMediaAssets: boolean;
  counts: Record<string, number>;
  totalMediaBytes: number;
  mediaCount: number;
  databaseSha256: string;
  mediaChecksums: Record<string, string>;
}

export interface BackupInspectResult {
  valid: boolean;
  manifest: BackupManifest;
  errors?: string[];
  warnings?: string[];
  existingCounts?: Record<string, number>;
}

export interface BackupImportResult {
  ok: boolean;
  importedAt: string;
  mode: "replace";
  manifest: BackupManifest;
  counts: Record<string, number>;
  restoredMediaCount: number;
  missingMediaCount: number;
  safetyBackupPath?: string;
  warnings?: string[];
}

// ==========================================
// Quick Cue (Instant Ear-Piece Mode)
// ==========================================

export interface QuickCueResultData {
  mode: SimulationMode;
  stageSnapshot: RelationshipStage;
  userGoal: string | null;
  resolvedInputContext: string;
  parsedTranscript: string | null;
  detectedDraft?: string | null;
  outputJson: SimulationOutput;
  meta: {
    usedVision: boolean;
    selfStyleApplied: boolean;
    latencyMs: number;
    generatedAt: number;
  };
}

export interface QuickCueResponse {
  quickCue: QuickCueResultData;
}

export interface SaveQuickCueResponse {
  contact: ContactRecord;
  simulation: SimulationRecord;
  simulations: SimulationRecord[];
  createdContact: boolean;
}

// ==========================================
// Agent Conversations & Messages (Schema v4)
// ==========================================

export type AgentMessageRole = "user" | "assistant" | "system";
export type AgentMessageStatus = "streaming" | "completed" | "aborted" | "error";

export interface AgentConversationRecord {
  id: string;
  title: string;
  lastContactId: string | null;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AgentConversationSummary extends AgentConversationRecord {
  messageCount: number;
  lastMessagePreview: string | null;
  lastContactNickname: string | null;
}

export interface AgentMessageAttachment {
  assetId: string;
  mimeType: string;
}

export interface AgentMessageStoredRecord {
  id: string;
  conversationId: string;
  role: AgentMessageRole;
  content: string;
  status: AgentMessageStatus;
  attachments: AgentMessageAttachment[];
  toolCallsJson: string | null;
  artifactsJson: string | null;
  linksJson: string | null;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
}
