import type {
  SocialBrowserRuntimeStatus,
  SocialBusyJobSummary,
  SocialCollectJobState,
  SocialCollectOwnerType,
  SocialSectionKey,
} from "@/types/domain";

export interface MobileCollectorStatusResult {
  browser: SocialBrowserRuntimeStatus;
  activeJob: SocialCollectJobState | null;
  job: SocialCollectJobState | null;
  busyWithOtherContact: SocialBusyJobSummary | null;
}

export interface MobileStartCollectParams {
  ownerType: SocialCollectOwnerType;
  contactId?: string;
  contactNickname?: string;
  selfProfileId?: string;
  ownerLabel?: string;
  inputText: string;
  selectedIndex?: number;
  sections?: Partial<Record<SocialSectionKey, boolean>>;
  forceVisible?: boolean;
}

const NOT_READY_MESSAGE =
  "当前版本暂未接入 Android 内置网页采集组件（将在 Milestone 4B 启用），你仍可直接粘贴文字、上传截图，或基于已有快照生成画像。";

/**
 * Clean stub interface for Android native WebView collector (Milestone 4B).
 * `build` routes run directly in TS against saved SQLite snapshots and already work.
 */
export const mobileSocialCollector = {
  getBrowserStatus(): SocialBrowserRuntimeStatus {
    return {
      available: true,
      browserName: "系统内置网页",
      source: "chrome",
      dataDir: "app_data/social-webview",
      browserRunning: false,
      windowVisible: false,
      windowOpen: false,
      hint: NOT_READY_MESSAGE,
    };
  },

  getStatus(
    _contactId?: string,
    _jobId?: string,
    _ownerType?: SocialCollectOwnerType
  ): MobileCollectorStatusResult {
    return {
      browser: this.getBrowserStatus(),
      activeJob: null,
      job: null,
      busyWithOtherContact: null,
    };
  },

  async startJob(_params: MobileStartCollectParams): Promise<never> {
    const err = new Error(NOT_READY_MESSAGE) as Error & {
      statusCode: number;
      code: string;
    };
    err.statusCode = 501;
    err.code = "mobile_collector_pending";
    throw err;
  },

  async performAction(
    _jobId: string,
    _action: string,
    _ownerId: string,
    _ownerType: SocialCollectOwnerType
  ): Promise<never> {
    const err = new Error(NOT_READY_MESSAGE) as Error & {
      statusCode: number;
      code: string;
    };
    err.statusCode = 501;
    err.code = "mobile_collector_pending";
    throw err;
  },

  async closeBrowser(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: "当前没有运行中的内置网页窗口" };
  },

  async openDebugBrowser(_url?: string): Promise<{ ok: boolean; message: string }> {
    return { ok: false, message: NOT_READY_MESSAGE };
  },
};
