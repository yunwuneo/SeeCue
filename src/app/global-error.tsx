"use client";

import { useState } from "react";
import { buildSafeCrashReport } from "@/lib/error-diagnostics";

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const report = buildSafeCrashReport({
    error,
    scope: "global",
    digest: error.digest,
  });

  const handleCopy = async () => {
    const ok = await copyTextWithFallback(report);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <html lang="zh-CN">
      <body
        style={{
          margin: 0,
          height: "100dvh",
          width: "100vw",
          overflow: "hidden",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#0c0d10",
          color: "#f4f4f5",
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
          padding: "24px",
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: "420px",
            border: "1px solid rgba(255,255,255,0.1)",
            backgroundColor: "#111317",
            borderRadius: "6px",
            padding: "24px",
          }}
        >
          <h1 style={{ margin: 0, fontSize: "14px", fontWeight: 500 }}>
            应用遇到严重错误
          </h1>
          <p
            style={{
              margin: "8px 0 18px",
              fontSize: "12px",
              lineHeight: 1.6,
              color: "#a1a1aa",
            }}
          >
            本地数据未受影响。请尝试重新加载页面；若持续出现，可复制已隐藏隐私内容的诊断信息。
          </p>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.location.reload();
                } else {
                  reset();
                }
              }}
              style={{
                height: "32px",
                padding: "0 12px",
                borderRadius: "6px",
                border: "none",
                backgroundColor: "#8ea4c8",
                color: "#0c0d10",
                fontSize: "12px",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              重新加载
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              style={{
                height: "32px",
                padding: "0 12px",
                borderRadius: "6px",
                border: "1px solid rgba(255,255,255,0.14)",
                backgroundColor: "transparent",
                color: "#d4d4d8",
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              {copied ? "已复制" : "复制诊断信息"}
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
