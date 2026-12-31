import { isSameOriginUrl } from "@/lib/ai/client";
import {
  DEFAULT_CHAT_MODEL,
  DEFAULT_DEEPSEEK_BASE_URL,
  DEFAULT_REASONER_MODEL,
  DEFAULT_VISION_MODEL,
} from "@/lib/runtime-config";
import { createLocalApiRouter, type LocalApiRouterHost } from "@/runtime/local-api-router";
import type { EnvSettingsResponse } from "@/types/domain";
import { createMobileAgentHost } from "./mobile-agent-host";
import { mobileSocialCollector } from "./mobile-collector";
import {
  clearMobileConfig,
  getMobilePublicConfig,
  testMobileAiConnection,
  updateMobileConfig,
  type RustPublicConfigResponse,
} from "./tauri-ai-fetch";
import {
  clearMobileBackupsAll,
  clearMobileUploadsAll,
  createMobilePreRestoreBackup,
  getMobileStorageStats,
  vacuumAndTruncateMobileDb,
} from "./tauri-sqlite";

export function detectMobilePlatform(): "android" {
  return "android";
}

function buildEnvSettingsResponse(
  cfg: RustPublicConfigResponse,
  updatedKeys?: EnvSettingsResponse["updatedKeys"]
): EnvSettingsResponse {
  const platform = detectMobilePlatform();
  const browserStatus = mobileSocialCollector.getBrowserStatus();
  const ai = cfg.aiStatus;
  const warnings: string[] = [];

  if (cfg.secrets.DEEPSEEK_API_KEY.isPlaceholder) {
    warnings.push(
      "DEEPSEEK_API_KEY 当前仍是示例占位值，请替换为真实 API Key。"
    );
  }
  if (cfg.secrets.VISION_API_KEY.isPlaceholder) {
    warnings.push(
      "VISION_API_KEY 当前仍是示例占位值，请替换为真实 API Key。"
    );
  }
  if (
    !cfg.secrets.VISION_API_KEY.configured &&
    !isSameOriginUrl(ai.visionBaseUrl, ai.deepseekBaseUrl)
  ) {
    warnings.push(
      "VISION_BASE_URL 与 DEEPSEEK_BASE_URL 不同源且未配置 VISION_API_KEY，出于安全考虑已禁止回退使用 DEEPSEEK_API_KEY。"
    );
  }

  return {
    targetFile: "config.json",
    targetFileExists: cfg.configFileExists,
    editable: true,
    accessContext: { isLoopbackHost: true },
    runtime: { platform },
    dataRootDir: "app_data",
    secrets: {
      DEEPSEEK_API_KEY: {
        configured: cfg.secrets.DEEPSEEK_API_KEY.configured,
        maskedValue: cfg.secrets.DEEPSEEK_API_KEY.maskedValue,
        isPlaceholder: cfg.secrets.DEEPSEEK_API_KEY.isPlaceholder,
        source: cfg.secrets.DEEPSEEK_API_KEY.configured ? "env.local" : "default",
      },
      VISION_API_KEY: {
        configured: cfg.secrets.VISION_API_KEY.configured,
        maskedValue: cfg.secrets.VISION_API_KEY.maskedValue,
        isPlaceholder: cfg.secrets.VISION_API_KEY.isPlaceholder,
        source: cfg.secrets.VISION_API_KEY.configured ? "env.local" : "default",
      },
    },
    values: {
      DEEPSEEK_BASE_URL: {
        value: cfg.values.DEEPSEEK_BASE_URL,
        effectiveValue: ai.deepseekBaseUrl,
        defaultValue: DEFAULT_DEEPSEEK_BASE_URL,
        source: cfg.values.DEEPSEEK_BASE_URL ? "env.local" : "default",
      },
      DEEPSEEK_CHAT_MODEL: {
        value: cfg.values.DEEPSEEK_CHAT_MODEL,
        effectiveValue: ai.chatModel,
        defaultValue: DEFAULT_CHAT_MODEL,
        source: cfg.values.DEEPSEEK_CHAT_MODEL ? "env.local" : "default",
      },
      DEEPSEEK_REASONER_MODEL: {
        value: cfg.values.DEEPSEEK_REASONER_MODEL,
        effectiveValue: ai.reasonerModel,
        defaultValue: DEFAULT_REASONER_MODEL,
        source: cfg.values.DEEPSEEK_REASONER_MODEL ? "env.local" : "default",
      },
      DEEPSEEK_VISION_MODEL: {
        value: cfg.values.DEEPSEEK_VISION_MODEL,
        effectiveValue: ai.visionModel,
        defaultValue: DEFAULT_VISION_MODEL,
        source: cfg.values.DEEPSEEK_VISION_MODEL ? "env.local" : "default",
      },
      VISION_BASE_URL: {
        value: cfg.values.VISION_BASE_URL,
        effectiveValue: ai.visionBaseUrl,
        defaultValue: "",
        source: cfg.values.VISION_BASE_URL ? "env.local" : "default",
      },
      VISION_MODEL: {
        value: cfg.values.VISION_MODEL,
        effectiveValue: ai.visionModel,
        defaultValue: "",
        source: cfg.values.VISION_MODEL ? "env.local" : "default",
      },
      DATABASE_PATH: {
        value: "",
        effectiveValue: "app_data/social-crm.db",
        defaultValue: "app_data/social-crm.db",
        source: "default",
      },
      UPLOAD_DIR: {
        value: "",
        effectiveValue: "app_data/uploads",
        defaultValue: "app_data/uploads",
        source: "default",
      },
      SOCIAL_BROWSER_EXECUTABLE_PATH: {
        value: "",
        effectiveValue: "",
        defaultValue: "",
        source: "default",
      },
      SOCIAL_BROWSER_DATA_DIR: {
        value: "",
        effectiveValue: "app_data/social-webview",
        defaultValue: "app_data/social-webview",
        source: "default",
      },
    },
    aiStatus: ai,
    browserStatus,
    resolvedPaths: {
      databasePath: "app_data/social-crm.db",
      activeDatabasePath: "app_data/social-crm.db",
      uploadDir: "app_data/uploads",
      socialBrowserDataDir: "app_data/social-webview",
    },
    requiresRestart: false,
    restartReasons: [],
    requiresBrowserRestart: false,
    browserRestartReasons: [],
    warnings,
    ...(updatedKeys ? { updatedKeys } : {}),
  };
}

const platform = detectMobilePlatform();

const androidHost: LocalApiRouterHost = {
  platform,
  deploymentMode: "mobile",
  settings: {
    async read() {
      return buildEnvSettingsResponse(await getMobilePublicConfig());
    },
    async update(raw) {
      const cfg = await updateMobileConfig(raw);
      const updatedKeys: EnvSettingsResponse["updatedKeys"] = [];
      if (raw.secrets) {
        if (raw.secrets.DEEPSEEK_API_KEY && raw.secrets.DEEPSEEK_API_KEY.mode !== "keep") {
          updatedKeys.push("DEEPSEEK_API_KEY");
        }
        if (raw.secrets.VISION_API_KEY && raw.secrets.VISION_API_KEY.mode !== "keep") {
          updatedKeys.push("VISION_API_KEY");
        }
      }
      if (raw.values) {
        for (const key of Object.keys(raw.values) as Array<keyof typeof raw.values>) {
          if (raw.values[key] !== undefined) {
            updatedKeys.push(key);
          }
        }
      }
      return buildEnvSettingsResponse(cfg, updatedKeys);
    },
    test: testMobileAiConnection,
    async clearKeys() {
      await clearMobileConfig();
    },
  },
  storage: {
    async getStatus() {
      const storage = await getMobileStorageStats();
      return { dbPath: "app_data/social-crm.db", usageBytes: storage.usedBytes };
    },
    compact: vacuumAndTruncateMobileDb,
    clearMedia: clearMobileUploadsAll,
    clearSafetyBackups: clearMobileBackupsAll,
    createPreRestoreBackup: createMobilePreRestoreBackup,
  },
  social: {
    supported: true,
    agentHost: createMobileAgentHost(platform),
    async getStatus(contactId, jobId, ownerType) {
      await mobileSocialCollector.refreshBrowserStatus();
      return mobileSocialCollector.getStatus(contactId, jobId, ownerType);
    },
    startJob: (params) => mobileSocialCollector.startJob(params),
    action: (...args) => mobileSocialCollector.performAction(...args),
    closeBrowser: () => mobileSocialCollector.closeBrowser(),
    openDebugBrowser: (url) => mobileSocialCollector.openDebugBrowser(url),
    getSessions: () => mobileSocialCollector.getSessionsStatus(),
    sessionAction(action) {
      switch (action.type) {
        case "login": return mobileSocialCollector.openLoginSession(action.platform);
        case "close": return mobileSocialCollector.closeLoginSession();
        case "clear": return mobileSocialCollector.clearLoginSession(action.platform);
      }
    },
    async clearAllSessions() {
      await mobileSocialCollector.clearLoginSession("all");
    },
  },
};

export const handleMobileApiRequest = createLocalApiRouter(androidHost);
