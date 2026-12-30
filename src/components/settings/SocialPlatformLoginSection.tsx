"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, LogOut } from "lucide-react";
import { apiFetch, isMobilePlatform } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { ActionMenu, Button, ConfirmModal } from "@/components/ui";
import { getPlatformDotClass } from "@/components/social-ui";
import type { RuntimePlatform, SocialPlatform } from "@/types/domain";

export interface SocialPlatformSessionInfo {
  status: "logged_in" | "logged_out" | "unknown";
  checkedAt: number | null;
}

export interface SocialSessionsStatusResponse {
  browser: {
    available: boolean;
    browserName?: string | null;
    executablePath?: string | null;
    mode?: string;
    [k: string]: unknown;
  };
  busy: boolean;
  busyReason?: "collect_job" | "transitioning" | "closing";
  activeLoginPlatform: SocialPlatform | null;
  canDetectStatus: boolean;
  platforms: Record<SocialPlatform, SocialPlatformSessionInfo>;
}

const PLATFORMS: Array<{
  key: SocialPlatform;
  label: string;
}> = [
  { key: "douyin", label: "抖音" },
  { key: "xiaohongshu", label: "小红书" },
  { key: "weibo", label: "微博" },
];

function getPlatformLabel(platform: SocialPlatform): string {
  return PLATFORMS.find((p) => p.key === platform)?.label ?? platform;
}

export interface SocialPlatformLoginSectionProps {
  runtimePlatform: RuntimePlatform;
  browserAvailable?: boolean;
  isVisible?: boolean;
  onToast?: (message: string) => void;
}

export function SocialPlatformLoginSection({
  runtimePlatform,
  browserAvailable = true,
  isVisible = true,
  onToast,
}: SocialPlatformLoginSectionProps) {
  const isMobile = isMobilePlatform(runtimePlatform);
  const [statusData, setStatusData] =
    useState<SocialSessionsStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [openingPlatform, setOpeningPlatform] = useState<SocialPlatform | null>(
    null
  );
  const [closingWindow, setClosingWindow] = useState(false);
  const [clearingTarget, setClearingTarget] = useState<
    SocialPlatform | "all" | null
  >(null);
  const [confirmClearAllOpen, setConfirmClearAllOpen] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const lastLoginToastRef = useRef<{ platform: SocialPlatform; at: number } | null>(null);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchSessions = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const res = await apiFetch("/api/social-collect/sessions", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const body = (await res.json()) as SocialSessionsStatusResponse;
      if (!mountedRef.current) return;
      setStatusData(body);
    } catch {
      // keep previous status quietly on transient failure
    } finally {
      if (mountedRef.current && !opts?.silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    void fetchSessions();
  }, [isVisible, fetchSessions]);

  // Listen for native Android login-closed event if dispatched by bridge
  useEffect(() => {
    const handleFocus = () => {
      void fetchSessions({ silent: true });
    };
    const handleSessionsUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<{ platform?: SocialPlatform; loggedIn?: boolean }>
      ).detail;
      if (detail?.loggedIn === true && detail.platform) {
        const now = Date.now();
        const prev = lastLoginToastRef.current;
        if (!prev || prev.platform !== detail.platform || now - prev.at > 3000) {
          lastLoginToastRef.current = { platform: detail.platform, at: now };
          onToastRef.current?.(`${getPlatformLabel(detail.platform)}已登录`);
        }
      }
      void fetchSessions({ silent: true });
    };
    window.addEventListener("focus", handleFocus);
    window.addEventListener(
      "newmeet:social-sessions-updated",
      handleSessionsUpdated
    );
    return () => {
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener(
        "newmeet:social-sessions-updated",
        handleSessionsUpdated
      );
    };
  }, [fetchSessions]);

  const effectiveBrowserAvailable =
    isMobile || (statusData ? statusData.browser.available : browserAvailable);
  const activeLoginPlatform = statusData?.activeLoginPlatform ?? null;
  const isBusy = Boolean(statusData?.busy);
  const canDetectStatus = Boolean(statusData?.canDetectStatus);

  const handleOpenLogin = async (platform: SocialPlatform) => {
    if (!effectiveBrowserAvailable || openingPlatform || closingWindow) return;
    setInlineError(null);
    setOpeningPlatform(platform);
    try {
      const res = await apiFetch("/api/social-collect/sessions/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform }),
      });
      if (res.status === 428) {
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (!mountedRef.current) return;
      if (res.status === 409) {
        setInlineError("当前正在读取 TA 的主页，完成后再登录。");
        void fetchSessions({ silent: true });
        return;
      }
      if (!res.ok) {
        setInlineError(
          typeof body?.error === "string" && body.error.trim()
            ? body.error
            : `未能打开${getPlatformLabel(platform)}登录窗口，请稍后再试。`
        );
        return;
      }
      if (
        body?.status &&
        typeof body.status === "object" &&
        "platforms" in body.status &&
        "browser" in body.status
      ) {
        setStatusData(body.status as SocialSessionsStatusResponse);
      } else {
        await fetchSessions({ silent: true });
      }
    } catch {
      if (mountedRef.current) {
        setInlineError(`未能打开${getPlatformLabel(platform)}登录窗口，请稍后再试。`);
      }
    } finally {
      if (mountedRef.current) {
        setOpeningPlatform(null);
      }
    }
  };

  const handleCloseWindow = async () => {
    const prevPlatform = activeLoginPlatform;
    setInlineError(null);
    setClosingWindow(true);
    try {
      const res = await apiFetch("/api/social-collect/sessions/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = await res.json().catch(() => ({}));
      if (!mountedRef.current) return;
      if (!res.ok) {
        setInlineError("未能关闭登录窗口，你可以直接手动关闭浏览器窗口。");
        return;
      }
      setStatusData(body as SocialSessionsStatusResponse);
      if (prevPlatform) {
        onToast?.(`已保存${getPlatformLabel(prevPlatform)}登录状态`);
      }
    } catch {
      if (mountedRef.current) {
        setInlineError("未能关闭登录窗口，你可以直接手动关闭浏览器窗口。");
      }
    } finally {
      if (mountedRef.current) {
        setClosingWindow(false);
      }
    }
  };

  const handleClear = async (target: SocialPlatform | "all") => {
    setInlineError(null);
    setClearingTarget(target);
    try {
      const res = await apiFetch("/api/social-collect/sessions/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform: target }),
      });
      const body = await res.json().catch(() => ({}));
      if (!mountedRef.current) return;
      if (res.status === 409) {
        setInlineError("当前正在读取 TA 的主页，完成后再清除。");
        return;
      }
      if (!res.ok) {
        setInlineError("清除登录状态失败，请稍后再试。");
        return;
      }
      setStatusData(body as SocialSessionsStatusResponse);
      setConfirmClearAllOpen(false);
      onToast?.(
        target === "all"
          ? "已清除全部社交平台登录状态"
          : `已清除${getPlatformLabel(target)}登录状态`
      );
    } catch {
      if (mountedRef.current) {
        setInlineError("清除登录状态失败，请稍后再试。");
      }
    } finally {
      if (mountedRef.current) {
        setClearingTarget(null);
      }
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="px-1 text-[11px] font-medium text-fg-subtle">平台登录</div>

      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-elevated shadow-[0_1px_2px_rgb(42_35_28/0.03)] dark:shadow-none">
        {PLATFORMS.map((platform) => {
          const info = statusData?.platforms?.[platform.key];
          const isThisWindowOpen = activeLoginPlatform === platform.key;
          const isLoggedIn = canDetectStatus && info?.status === "logged_in";
          const isLoggedOut = canDetectStatus && info?.status === "logged_out";
          const isOpeningThis = openingPlatform === platform.key;
          const isClearingThis = clearingTarget === platform.key;
          const actionDisabled =
            !effectiveBrowserAvailable ||
            isBusy ||
            closingWindow ||
            clearingTarget !== null ||
            (openingPlatform !== null && !isOpeningThis);

          return (
            <div
              key={platform.key}
              className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 max-md:min-h-[52px]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    getPlatformDotClass(platform.key)
                  )}
                  aria-hidden="true"
                />
                <span className="text-[13px] font-medium text-fg">
                  {platform.label}
                </span>
              </div>

              <div className="flex min-w-0 flex-1 items-center justify-end gap-3 sm:justify-between sm:pl-6">
                <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
                  {isThisWindowOpen ? (
                    <>
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-warning-fg"
                        aria-hidden="true"
                      />
                      <span className="truncate text-warning-fg">
                        登录窗口已打开
                      </span>
                    </>
                  ) : loading && !statusData ? (
                    <span className="text-fg-subtle">检查中…</span>
                  ) : isLoggedIn ? (
                    <>
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-success-fg"
                        aria-hidden="true"
                      />
                      <span className="text-fg-secondary">已登录</span>
                    </>
                  ) : isLoggedOut ? (
                    <>
                      <span
                        className="size-1.5 shrink-0 rounded-full border border-fg-subtle/50 bg-transparent"
                        aria-hidden="true"
                      />
                      <span className="text-fg-subtle">未登录</span>
                    </>
                  ) : (
                    <span className="truncate text-fg-subtle">
                      在浏览器内保持登录
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={isOpeningThis}
                    disabled={actionDisabled}
                    onClick={() => void handleOpenLogin(platform.key)}
                    className="h-7 rounded-lg border border-line-strong bg-surface px-2.5 text-xs font-medium text-fg hover:bg-surface-2 disabled:opacity-50"
                  >
                    {isOpeningThis
                      ? "打开中…"
                      : isLoggedIn
                        ? "重新登录"
                        : "去登录"}
                  </Button>

                  {isLoggedIn && (
                    <ActionMenu
                      label={`${platform.label}更多操作`}
                      items={[
                        {
                          key: "clear",
                          label: isClearingThis ? "正在清除…" : "清除登录状态",
                          icon: LogOut,
                          tone: "danger",
                          onSelect: () => {
                            if (clearingTarget) return;
                            void handleClear(platform.key);
                          },
                        },
                      ]}
                    />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {!isMobile && activeLoginPlatform && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-border bg-warning-bg px-3.5 py-2.5 text-[11px] text-warning-fg"
        >
          <span className="min-w-0 flex-1 leading-relaxed">
            已在独立浏览器窗口打开{getPlatformLabel(activeLoginPlatform)}
            。完成登录后关闭窗口即可，登录状态会自动保留。
          </span>
          <Button
            variant="ghost"
            size="sm"
            loading={closingWindow}
            onClick={() => void handleCloseWindow()}
            className="h-7 shrink-0 rounded-lg border border-warning-border bg-elevated/80 px-2.5 text-[11px] font-medium text-warning-fg hover:bg-elevated"
          >
            完成并关闭窗口
          </Button>
        </div>
      )}

      {inlineError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-danger-border bg-danger-bg px-3 py-2 text-[11px] text-danger-fg"
        >
          <AlertCircle
            className="mt-0.5 size-3.5 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="break-words [overflow-wrap:anywhere]">
            {inlineError}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5 text-[11px]">
        <span className="text-fg-subtle">
          登录状态仅保存在本机，不会随备份导出。
        </span>
        <button
          type="button"
          disabled={clearingTarget !== null || isBusy || closingWindow}
          onClick={() => setConfirmClearAllOpen(true)}
          className="shrink-0 text-danger-fg underline-offset-2 transition-opacity hover:underline disabled:opacity-45"
        >
          清除全部登录状态
        </button>
      </div>

      <ConfirmModal
        open={confirmClearAllOpen}
        onCancel={() => {
          if (clearingTarget === "all") return;
          setConfirmClearAllOpen(false);
        }}
        onConfirm={() => handleClear("all")}
        title="清除全部社交平台登录状态？"
        description="将清除抖音、小红书和微博在本机的登录信息，下次读 TA 主页时需要重新登录。"
        confirmLabel="清除"
        cancelLabel="取消"
        tone="danger"
      />
    </div>
  );
}
