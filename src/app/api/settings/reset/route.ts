import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import "@/db/node-bootstrap";
import { resolveSocialBrowserDataDirPath } from "@/db";
import { getDefaultMediaStoreAdapter } from "@/db/adapter";
import { resetWorkspaceDatabase } from "@/db/repositories";
import {
  clearNodeBackupsDir,
  withDataMaintenanceLock,
} from "@/lib/backup/node-service";
import { updateEnvSettings } from "@/lib/env-config";
import { AppHttpError, handleApiError } from "@/lib/http";
import {
  assertSettingsWriteAllowed,
  isLoopbackHostHeader,
  isWebEnvEditEnabled,
} from "@/lib/settings-guard";
import {
  clearAllSocialJobs,
  closeSocialBrowser,
} from "@/lib/social/browser-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

const ResetBodySchema = z
  .object({
    confirmPhrase: z.literal("DELETE_ALL_DATA"),
    clearApiKeys: z.boolean().default(false),
    clearSocialSession: z.boolean().default(true),
  })
  .strict();

function clearDirectoryContents(dir: string): { failed: boolean } {
  if (!fs.existsSync(dir)) return { failed: false };
  let failed = false;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return { failed: true };
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    try {
      fs.rmSync(full, { recursive: true, force: true });
    } catch {
      failed = true;
    }
  }
  return { failed };
}

export async function POST(request: Request) {
  try {
    assertSettingsWriteAllowed(request, { checkEditable: false });
    const raw = await request.json();
    const parsed = ResetBodySchema.parse(raw);

    if (parsed.clearApiKeys && !isWebEnvEditEnabled()) {
      throw new AppHttpError(
        403,
        "当前服务已通过 NEWMEET_WEB_ENV_EDIT=false 锁定 Web 端环境配置修改，无法同时清除 AI 钥匙。",
        "env_edit_disabled"
      );
    }

    const result = await withDataMaintenanceLock(async () => {
      const warnings: string[] = [];
      let clearedSocialSession = false;
      let clearedApiKeys = false;

      // 1. Stop collector & optionally clear social browser profile dir
      if (parsed.clearSocialSession) {
        clearAllSocialJobs();
        try {
          await closeSocialBrowser();
        } catch (err) {
          warnings.push(
            `关闭采集浏览器时出错：${err instanceof Error ? err.message : String(err)}`
          );
        }
        const browserDir = resolveSocialBrowserDataDirPath();
        const { failed } = clearDirectoryContents(browserDir);
        if (failed) {
          warnings.push("部分社媒登录会话文件正在被占用，请关闭浏览器后手动清理。");
        } else {
          clearedSocialSession = true;
        }
      }

      // 2. Wipe database tables + reseed default self profile + VACUUM + WAL checkpoint
      await resetWorkspaceDatabase();

      // 3. Clear upload media directory & pre-restore backups
      const mediaResult = await getDefaultMediaStoreAdapter().clearAllFiles();
      const deletedBackupFiles = clearNodeBackupsDir();

      // 4. Optionally clear API keys and custom service config
      if (parsed.clearApiKeys) {
        await updateEnvSettings(
          {
            secrets: {
              DEEPSEEK_API_KEY: { mode: "clear" },
              VISION_API_KEY: { mode: "clear" },
            },
            values: {
              DEEPSEEK_BASE_URL: null,
              DEEPSEEK_CHAT_MODEL: null,
              DEEPSEEK_REASONER_MODEL: null,
              DEEPSEEK_VISION_MODEL: null,
              VISION_BASE_URL: null,
              VISION_MODEL: null,
            },
          },
          { isLoopbackHost: isLoopbackHostHeader(request) }
        );
        clearedApiKeys = true;
      }

      return {
        ok: true,
        clearedAt: new Date().toISOString(),
        deletedMediaFiles: mediaResult.deletedFiles,
        deletedBackupFiles,
        clearedSocialSession,
        clearedApiKeys,
        ...(warnings.length > 0 ? { warnings } : {}),
      };
    });

    return NextResponse.json(result, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    const resp = handleApiError(err);
    resp.headers.set("Cache-Control", "no-store, max-age=0");
    return resp;
  }
}
