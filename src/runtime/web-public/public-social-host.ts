import {
  PUBLIC_SOCIAL_UNAVAILABLE_MESSAGE,
  type AgentHostAdapter,
} from "@/lib/agent/types";
import { RuntimeConfigError } from "@/lib/runtime-config";
import { defaultSocialLoginHints } from "@/lib/social/session-hints";
import type { LocalApiRouterHost } from "@/runtime/local-api-router";
import type { SocialBrowserRuntimeStatus } from "@/types/domain";

export const PUBLIC_BROWSER_STATUS: SocialBrowserRuntimeStatus = {
  available: false,
  dataDir: "",
  browserRunning: false,
  windowVisible: false,
  windowOpen: false,
  hint: PUBLIC_SOCIAL_UNAVAILABLE_MESSAGE,
};

function unavailable(): never {
  throw Object.assign(new RuntimeConfigError(PUBLIC_SOCIAL_UNAVAILABLE_MESSAGE, 501), {
    code: "social_collect_unsupported",
  });
}

function getStatus() {
  return {
    browser: PUBLIC_BROWSER_STATUS,
    activeJob: null,
    job: null,
    busyWithOtherContact: null,
  };
}

export function createPublicWebAgentHost(sanitizeErrorMessage: (err: unknown) => string): AgentHostAdapter {
  return {
    deploymentMode: "public-web",
    supportsSocialCollect: false,
    sanitizeErrorMessage,
    getRuntimePlatform: () => "web",
    getBrowserStatus: () => PUBLIC_BROWSER_STATUS,
    getSocialCollectStatus: getStatus,
    async startSocialCollect() {
      return unavailable();
    },
  };
}

export function createPublicSocialHost(agentHost: AgentHostAdapter): LocalApiRouterHost["social"] {
  return {
    supported: false,
    agentHost,
    async getStatus() { return getStatus(); },
    async startJob() { return unavailable(); },
    async action() { return unavailable(); },
    async closeBrowser() { return { closed: false, browser: PUBLIC_BROWSER_STATUS }; },
    async openDebugBrowser() { return unavailable(); },
    async getSessions() {
      return {
        browser: PUBLIC_BROWSER_STATUS,
        busy: false,
        activeLoginPlatform: null,
        canDetectStatus: false,
        platforms: defaultSocialLoginHints(),
      };
    },
    async sessionAction() { return unavailable(); },
    async clearAllSessions() {},
  };
}
