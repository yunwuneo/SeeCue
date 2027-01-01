"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Cpu,
  Hand,
  Scan,
  Send,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Button, Modal } from "@/components/ui";
import { postComplianceAction } from "@/lib/compliance-client";
import {
  listenPetEvent,
  PET_EVENTS,
  petBroadcastSync,
  petFinishConsent,
  petGetConsentContext,
  petOpenMainWindow,
  type ConsentContextPayload,
} from "@/lib/desktop-pet-bridge";

const CONSENT_PROMISES = [
  {
    icon: Scan,
    title: "仅在你主动触发时拍一次",
    detail:
      "点击黑猫、托盘菜单「截屏召唤」、按 Alt+Shift+C 或点「重截」时只拍一次。桌宠不会在后台录屏或定时截屏。",
  },
  {
    icon: Cpu,
    title: "只暂留内存，不落盘保存",
    detail:
      "截图只在本次查看期间暂留内存，不写入硬盘、图片文件夹或备份。结束查看、撤回授权或退出应用后即释放。",
  },
  {
    icon: Send,
    title: "点选模式后才发往你配置的 AI",
    detail:
      "截屏本身不会上传。点选「帮我回」「发前看看」或「事后复盘」并完成 AI 发送授权后，截图才会发往你配置的看图服务。",
  },
  {
    icon: Hand,
    title: "随时可一键撤回授权",
    detail:
      "随时可在「设置 → 存储与更多 → 隐私与授权」一键撤回截屏授权，撤回后会立即停止桌面截屏并清空暂存画面。",
  },
] as const;

function ConsentBodyContent() {
  return (
    <div className="space-y-3.5">
      <div className="flex items-start gap-3 rounded-xl border border-warning-border bg-warning-bg px-3.5 py-2.5">
        <AlertTriangle
          className="mt-0.5 size-4 shrink-0 text-warning-fg"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-0.5">
          <p className="text-[13px] font-semibold text-fg">
            截屏会拍下当前整块屏幕，而不只是聊天窗口
          </p>
          <p className="text-[11.5px] leading-relaxed text-fg-muted">
            密码、验证码、银行财务页面、工作机密或他人隐私内容也可能一并进入画面。请确认当前屏幕内容安全后再召唤桌宠。
          </p>
        </div>
      </div>

      <div className="divide-y divide-line rounded-xl border border-line bg-surface px-3.5">
        {CONSENT_PROMISES.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="flex items-start gap-3 py-2.5">
              <Icon
                className="mt-0.5 size-4 shrink-0 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-[13px] font-semibold text-fg">{item.title}</p>
                <p className="text-[11.5px] leading-relaxed text-fg-muted">
                  {item.detail}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface DesktopCaptureConsentModalProps {
  open: boolean;
  readOnly?: boolean;
  onClose: () => void;
  onAccepted?: () => void;
}

/**
 * In-window Modal wrapper used by EnvSettingsView (readOnly view).
 */
export function DesktopCaptureConsentModal({
  open,
  readOnly = true,
  onClose,
  onAccepted,
}: DesktopCaptureConsentModalProps) {
  const [hasAcknowledged, setHasAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) {
      setHasAcknowledged(false);
      setSubmitting(false);
      setError(null);
    }
  }, [open]);

  const handleConfirm = async () => {
    if (!hasAcknowledged || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await postComplianceAction({ action: "accept_desktop_capture" });
      await petBroadcastSync("compliance_changed");
      onAccepted?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存授权失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      onBeforeClose={() => !submitting}
      initialFocusRef={readOnly ? undefined : cancelBtnRef}
      title="桌面浮窗截屏须知"
      panelClassName="max-w-[480px]"
      footer={
        readOnly ? (
          <Button variant="primary" onClick={onClose}>
            知道了
          </Button>
        ) : (
          <div className="flex w-full flex-col gap-3">
            <label className="flex cursor-pointer items-start gap-2.5 select-none">
              <input
                type="checkbox"
                checked={hasAcknowledged}
                onChange={(e) => setHasAcknowledged(e.target.checked)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors",
                  hasAcknowledged
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line-strong bg-elevated text-transparent"
                )}
              >
                <Check className="size-3" strokeWidth={2.5} />
              </span>
              <span className="text-[12.5px] leading-snug text-fg">
                我已了解会截取当前整块屏幕，并确认仅在核对桌面内容后主动触发
              </span>
            </label>
            {error && (
              <div className="flex items-center gap-1.5 text-xs text-danger-fg">
                <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span>{error}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <Button
                ref={cancelBtnRef}
                variant="ghost"
                disabled={submitting}
                onClick={onClose}
              >
                暂不开启
              </Button>
              <Button
                variant="primary"
                loading={submitting}
                disabled={!hasAcknowledged || submitting}
                onClick={() => void handleConfirm()}
              >
                知悉并开启截屏
              </Button>
            </div>
          </div>
        )
      }
    >
      <ConsentBodyContent />
    </Modal>
  );
}

/**
 * Standalone window view rendered inside `/desktop-pet/consent` (480x560).
 */
export function DesktopCaptureConsentWindow() {
  const [context, setContext] = useState<ConsentContextPayload>({
    readOnly: false,
    pendingSummon: false,
    reason: "desktop_capture_required",
  });
  const [hasAcknowledged, setHasAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let active = true;
    void petGetConsentContext().then((ctx) => {
      if (!active || !ctx) return;
      setContext(ctx);
      setHasAcknowledged(false);
      setSubmitting(false);
      setError(null);
    });

    let unlisten: (() => void) | null = null;
    void listenPetEvent<ConsentContextPayload>(
      PET_EVENTS.consentContext,
      (ctx) => {
        if (!active || !ctx) return;
        setContext(ctx);
        setHasAcknowledged(false);
        setSubmitting(false);
        setError(null);
      }
    ).then((fn) => {
      if (!active) {
        fn();
        return;
      }
      unlisten = fn;
    });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!context.readOnly) {
      window.requestAnimationFrame(() => {
        cancelBtnRef.current?.focus();
      });
    }
  }, [context.readOnly, context.reason]);

  const handleDecline = async () => {
    if (submitting) return;
    await petFinishConsent(false);
  };

  const handleAccept = async () => {
    if (!hasAcknowledged || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await postComplianceAction({ action: "accept_desktop_capture" });
      await petBroadcastSync("compliance_changed");
      await petFinishConsent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存授权失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoMainPrivacy = async () => {
    await petOpenMainWindow({ type: "open_settings_privacy" });
    await petFinishConsent(false);
  };

  const needsPrivacyPolicy = context.reason === "privacy_policy_required";

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-elevated text-fg">
      <div className="flex h-12 shrink-0 items-center border-b border-line px-5">
        <h1 className="text-[14px] font-semibold text-fg">
          {needsPrivacyPolicy ? "请先同意隐私政策" : "桌面浮窗截屏须知"}
        </h1>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {needsPrivacyPolicy ? (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-warning-border bg-warning-bg px-3.5 py-3">
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0 text-warning-fg"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="text-[13px] font-semibold text-fg">
                  当前尚未同意《隐私政策》
                </p>
                <p className="text-[12px] leading-relaxed text-fg-muted">
                  桌面浮窗截屏需要你先在 SeeCue 主窗口阅读并同意《隐私政策》，之后才能继续勾选开启桌面截屏须知。
                </p>
              </div>
            </div>
            <ConsentBodyContent />
          </div>
        ) : (
          <ConsentBodyContent />
        )}
      </div>

      <div className="shrink-0 border-t border-line bg-elevated px-5 py-3.5">
        {needsPrivacyPolicy ? (
          <div className="flex items-center justify-between gap-3">
            <Button ref={cancelBtnRef} variant="ghost" onClick={() => void handleDecline()}>
              暂不开启
            </Button>
            <Button variant="primary" onClick={() => void handleGoMainPrivacy()}>
              前往主窗口同意
            </Button>
          </div>
        ) : context.readOnly ? (
          <div className="flex justify-end">
            <Button variant="primary" onClick={() => void handleDecline()}>
              知道了
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <label className="flex cursor-pointer items-start gap-2.5 select-none">
              <input
                type="checkbox"
                checked={hasAcknowledged}
                onChange={(e) => setHasAcknowledged(e.target.checked)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors",
                  hasAcknowledged
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line-strong bg-elevated text-transparent"
                )}
              >
                <Check className="size-3" strokeWidth={2.5} />
              </span>
              <span className="text-[12.5px] leading-snug text-fg">
                我已了解会截取当前整块屏幕，并确认仅在核对桌面内容后主动触发
              </span>
            </label>

            {error && (
              <div className="flex items-center gap-1.5 text-xs text-danger-fg">
                <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <Button
                ref={cancelBtnRef}
                variant="ghost"
                disabled={submitting}
                onClick={() => void handleDecline()}
              >
                暂不开启
              </Button>
              <Button
                variant="primary"
                loading={submitting}
                disabled={!hasAcknowledged || submitting}
                onClick={() => void handleAccept()}
              >
                知悉并开启截屏
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
