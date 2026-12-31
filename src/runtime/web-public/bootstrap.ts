import { setDefaultDbAdapter, setDefaultMediaStoreAdapter } from "@/db/adapter";
import {
  MEDIA_ASSET_URLS_REVOKED_EVENT,
  registerLocalApiHandler,
  revokeCachedMediaUrls,
} from "@/lib/api-client";
import { PUBLIC_WEB_BACKUP_LIMITS } from "@/lib/public-web-config";
import { setRuntimeConfigProvider } from "@/lib/runtime-config";
import { createLocalApiRouter } from "@/runtime/local-api-router";
import {
  BrowserRuntimeConfigProvider,
  buildPublicWebEnvSettingsResponse,
  clearBrowserAiKeys,
  getBrowserStorageSummary,
  sanitizePublicWebError,
  testBrowserAiConnection,
  updateBrowserAiConfig,
} from "./browser-ai-config";
import { openBrowserDatabase } from "./browser-idb";
import { BrowserMediaStoreAdapter } from "./browser-media";
import { BrowserSqliteAdapter } from "./browser-sqlite";
import { createPublicSocialHost, createPublicWebAgentHost } from "./public-social-host";

let bootstrapPromise: Promise<void> | undefined;

async function bootstrap(): Promise<void> {
  const idb = await openBrowserDatabase();
  let db: BrowserSqliteAdapter | undefined;
  let channel: BroadcastChannel | undefined;
  try {
    const sqlite = await BrowserSqliteAdapter.open(idb);
    db = sqlite;
    const media = new BrowserMediaStoreAdapter(idb);
    const agentHost = createPublicWebAgentHost(sanitizePublicWebError);
    channel = new BroadcastChannel("seecue-public-web-events");
    const events = channel;
    const onDataChanged = (event: "reset" | "restore") => {
      revokeCachedMediaUrls();
      events.postMessage(event);
    };
    events.onmessage = ({ data }) => {
      if (data === "reset" || data === "restore") revokeCachedMediaUrls();
    };

    const handler = createLocalApiRouter({
      platform: "web",
      deploymentMode: "public-web",
      settings: {
        read: buildPublicWebEnvSettingsResponse,
        update: updateBrowserAiConfig,
        test: testBrowserAiConnection,
        clearKeys: clearBrowserAiKeys,
      },
      storage: {
        getStatus: getBrowserStorageSummary,
        compact: () => sqlite.compact(),
        clearMedia: () => media.clear(),
        clearSafetyBackups: () => sqlite.clearSafetyBackups(),
        createPreRestoreBackup: () => sqlite.createPreRestoreBackup(),
        onDataChanged,
      },
      social: createPublicSocialHost(agentHost),
      backupLimits: PUBLIC_WEB_BACKUP_LIMITS,
      sanitizeErrorMessage: sanitizePublicWebError,
    });

    setDefaultDbAdapter(sqlite);
    setDefaultMediaStoreAdapter(media);
    setRuntimeConfigProvider(new BrowserRuntimeConfigProvider());
    registerLocalApiHandler({
      handler,
      platform: "web",
      deploymentMode: "public-web",
      mediaUrlResolver: () => "",
      mediaBlobLoader: (id) => media.loadObjectUrlByAssetId(id),
      revokeCachedMediaUrls: () => {
        media.revokeAllObjectUrls();
        window.dispatchEvent(new Event(MEDIA_ASSET_URLS_REVOKED_EVENT));
      },
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") void sqlite.flush();
    });
    window.addEventListener("pagehide", (event) => {
      void sqlite.flush().finally(() => {
        if (event.persisted) {
          media.revokeAllObjectUrls();
          sqlite.close();
          idb.close();
          events.close();
        }
      });
    });
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) window.location.reload();
    });
  } catch (error) {
    channel?.close();
    db?.close();
    idb.close();
    throw error;
  }
}

export function bootstrapPublicWebRuntime(): Promise<void> {
  bootstrapPromise ??= bootstrap().catch((error) => {
    bootstrapPromise = undefined;
    throw error;
  });
  return bootstrapPromise;
}
