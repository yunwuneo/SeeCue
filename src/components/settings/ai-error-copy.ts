import { isPublicWebRuntime } from "@/lib/api-client";
import type { EnvConnectionTestTargetResult } from "@/types/domain";

export function formatLatencySec(latencyMs?: number): string | null {
  if (typeof latencyMs !== "number" || !Number.isFinite(latencyMs)) return null;
  if (latencyMs < 100) return "0.1 秒";
  return `${(latencyMs / 1000).toFixed(1)} 秒`;
}

export function getPlainConnectionError(
  result: Pick<EnvConnectionTestTargetResult, "errorCode" | "message">
): string {
  const msg = result.message || "";
  if (isPublicWebRuntime() && result.errorCode === "network_error") {
    return "浏览器无法连接 AI 服务。请核对服务地址，或联系服务商允许本站连入（CORS）。也可以试用 DeepSeek 官方 API，或放到 App 或自部署网页版中使用。";
  }
  if (/insufficient|balance|quota|402|余额|欠费/i.test(msg)) {
    return "账户余额不足，请到服务商处充值";
  }
  switch (result.errorCode) {
    case "not_configured":
      return "还没填写 API Key";
    case "auth_failed":
      return "API Key 无效，检查是否复制完整";
    case "model_not_found":
      return "没找到对应的模型名称，请检查「模型与服务地址」里的模型设置";
    case "timeout":
      return "连接超时，检查网络后再试";
    case "network_error":
    case "redirect_blocked":
      return "连不上服务，检查网络后再试";
    case "blocked_host":
      return "这个服务地址不可用，请换成安全的 HTTPS 地址";
    case "upstream_error":
      if (/402/.test(msg)) {
        return "账户余额不足，请到服务商处充值";
      }
      return "服务暂时没回应，稍后再试";
    default:
      return "连不上服务，检查网络和 API Key 后再试";
  }
}

export function getPlainBackupError(
  code?: string,
  fallbackMessage?: string,
  operation: "export" | "inspect" | "import" = "inspect"
): string {
  const defaultMessage =
    operation === "export"
      ? "导出没成功，稍后再试"
      : operation === "import"
        ? "导入没成功，当前数据未受影响"
        : "这个文件不是 SeeCue 数据包（支持 .seecue / .newmeet / .zip）";

  switch (code) {
    case "newer_version":
      return "数据包来自更新的版本，请先升级应用";
    case "invalid_archive":
    case "invalid_manifest":
    case "unexpected_entry":
    case "duplicate_entry":
    case "zip_slip":
    case "invalid_database":
    case "fk_violation":
      return "这个文件不是 SeeCue 数据包（支持 .seecue / .newmeet / .zip）";
    case "checksum_mismatch":
    case "invalid_media":
    case "zip_bomb":
      return "文件已损坏，无法读取";
    case "too_large":
      return "文件太大，暂时无法读取";
    case "busy":
    case "backup_busy":
      return "正在处理另一项备份或恢复，请稍后再试";
    default:
      if (fallbackMessage && /更新的版本/.test(fallbackMessage)) {
        return "数据包来自更新的版本，请先升级应用";
      }
      if (fallbackMessage && /损坏|校验失败/.test(fallbackMessage)) {
        return "文件已损坏，无法读取";
      }
      if (fallbackMessage && /manifest|zip|格式/i.test(fallbackMessage)) {
        return "这个文件不是 SeeCue 数据包（支持 .seecue / .newmeet / .zip）";
      }
      return fallbackMessage?.includes("浏览器存储空间不足") ? fallbackMessage : defaultMessage;
  }
}
