/**
 * Node.js-only Agent host adapter (Next.js Web / Windows Desktop sidecar).
 * Explicitly banned in `vite.mobile.config.ts` so mobile bundles never pull Playwright / Node code.
 */

import { getRuntimePlatform } from "@/db";
import {
  detectSocialBrowser,
  getCollectorStatus,
  startSocialCollectJob,
} from "@/lib/social/browser-manager";
import type { AgentHostAdapter } from "./types";

export function createNodeAgentHost(): AgentHostAdapter {
  return {
    getRuntimePlatform() {
      return getRuntimePlatform();
    },
    getBrowserStatus() {
      return detectSocialBrowser();
    },
    getSocialCollectStatus({ ownerType, contactId, jobId }) {
      return getCollectorStatus(contactId, jobId, ownerType);
    },
    async startSocialCollect(params) {
      if (params.ownerType === "self") {
        return startSocialCollectJob({
          ownerType: "self",
          selfProfileId: params.selfProfileId || "default",
          ownerLabel: params.ownerLabel || "我的画像",
          inputText: params.inputText,
          selectedIndex: params.selectedIndex,
          sections: params.sections,
          maxItemsPerSection: params.maxItemsPerSection,
          forceVisible: params.forceVisible,
        });
      }
      return startSocialCollectJob({
        ownerType: "contact",
        contactId: params.contactId!,
        contactNickname: params.contactNickname || "联系人",
        inputText: params.inputText,
        selectedIndex: params.selectedIndex,
        sections: params.sections,
        maxItemsPerSection: params.maxItemsPerSection,
        forceVisible: params.forceVisible,
      });
    },
  };
}
