import { parseExternalHttpUrl } from "./external-url";

export const PUBLIC_WEB_BACKUP_LIMITS = {
  maxArchiveBytes: 100 * 1024 * 1024,
  maxExtractedBytes: 250 * 1024 * 1024,
} as const;

declare const __SEECUE_PUBLIC_DOWNLOAD_URL__: string | undefined;
declare const __SEECUE_PUBLIC_SELF_HOST_URL__: string | undefined;

export function getPublicWebLinks(): { downloadUrl: string; selfHostUrl: string } {
  const download = typeof __SEECUE_PUBLIC_DOWNLOAD_URL__ === "undefined" ? "" : __SEECUE_PUBLIC_DOWNLOAD_URL__;
  const selfHost = typeof __SEECUE_PUBLIC_SELF_HOST_URL__ === "undefined" ? "" : __SEECUE_PUBLIC_SELF_HOST_URL__;
  return {
    downloadUrl: parseExternalHttpUrl(download)?.href ?? "https://github.com/yunwuneo/SeeCue/releases",
    selfHostUrl: parseExternalHttpUrl(selfHost)?.href ?? "https://github.com/yunwuneo/SeeCue#快速启动",
  };
}
