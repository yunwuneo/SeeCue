/**
 * Mobile (Android / iOS Tauri WebView) Agent host adapter.
 * Delegates social collection to `mobileSocialCollector` with ZERO `node:*` imports.
 */

import type { AgentHostAdapter } from "@/lib/agent/types";
import { mobileSocialCollector } from "./mobile-collector";

export function createMobileAgentHost(
  platform: "android" | "ios"
): AgentHostAdapter {
  return {
    getRuntimePlatform() {
      return platform;
    },
    getBrowserStatus() {
      return mobileSocialCollector.getBrowserStatus();
    },
    getSocialCollectStatus({ ownerType, contactId, jobId }) {
      return mobileSocialCollector.getStatus(contactId, jobId, ownerType);
    },
    async startSocialCollect(params) {
      return mobileSocialCollector.startJob({
        ownerType: params.ownerType,
        ...(params.ownerType === "self"
          ? {
              selfProfileId: params.selfProfileId || "default",
              ownerLabel: params.ownerLabel || "我的画像",
            }
          : {
              contactId: params.contactId,
              contactNickname: params.contactNickname || "联系人",
            }),
        inputText: params.inputText,
        selectedIndex: params.selectedIndex,
        sections: params.sections,
        maxItemsPerSection: params.maxItemsPerSection,
        forceVisible: params.forceVisible,
      });
    },
  };
}
