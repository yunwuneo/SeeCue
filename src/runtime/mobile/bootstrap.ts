import {
  setDefaultDbAdapter,
  setDefaultMediaStoreAdapter,
} from "@/db/adapter";
import { registerMobileApiHandler } from "@/lib/api-client";
import { setRuntimeConfigProvider } from "@/lib/runtime-config";
import {
  detectMobilePlatform,
  handleMobileApiRequest,
} from "./local-router";
import { mobileSocialCollector } from "./android-collector";
import {
  createMobileRuntimeConfigProvider,
  refreshMobileAiStatus,
} from "./tauri-ai-fetch";
import { TauriMediaStoreAdapter } from "./tauri-media";
import {
  registerActiveTauriSqliteAdapter,
  TauriSqliteAdapter,
} from "./tauri-sqlite";

let bootstrapPromise: Promise<void> | null = null;

export function resolveMobileMediaUrl(assetId: string): string {
  const platform = detectMobilePlatform();
  const encoded = encodeURIComponent(assetId);
  if (platform === "ios") {
    return `nmmedia://localhost/${encoded}`;
  }
  const protocol =
    typeof window !== "undefined" && window.location?.protocol === "https:"
      ? "https:"
      : "http:";
  return `${protocol}//nmmedia.localhost/${encoded}`;
}

export function bootstrapMobileRuntime(): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      const platform = detectMobilePlatform();
      const sqliteAdapter = new TauriSqliteAdapter();
      registerActiveTauriSqliteAdapter(sqliteAdapter);
      setDefaultDbAdapter(sqliteAdapter);
      setDefaultMediaStoreAdapter(new TauriMediaStoreAdapter());
      setRuntimeConfigProvider(createMobileRuntimeConfigProvider());
      registerMobileApiHandler(
        handleMobileApiRequest,
        resolveMobileMediaUrl,
        platform
      );
      await refreshMobileAiStatus();
      void mobileSocialCollector.refreshBrowserStatus();
    })().catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }
  return bootstrapPromise;
}
