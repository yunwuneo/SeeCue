"use client";

import { isPublicWebRuntime } from "@/lib/api-client";
import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  HardDrive,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Button, Modal } from "@/components/ui";
import { PRIVACY_POLICY, USER_TERMS } from "@/content/about-privacy";

export interface PrivacyPolicyModalProps {
  open: boolean;
  requiredVersion: number;
  submitting?: boolean;
  error?: string | null;
  onAccept: (version: number) => void;
  onDecline: () => void;
}

type ReadingMode = "summary" | "privacy" | "terms";

export function PrivacyPolicyModal({
  open,
  requiredVersion,
  submitting = false,
  error = null,
  onAccept,
  onDecline,
}: PrivacyPolicyModalProps) {
  const publicWeb = isPublicWebRuntime();
  const [mode, setMode] = useState<ReadingMode>("summary");
  const declineBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) {
      setMode("summary");
    }
  }, [open]);

  const title =
    mode === "privacy"
      ? "隐私政策"
      : mode === "terms"
        ? "用户须知"
        : "隐私与使用说明";

  const footer =
    mode === "summary" ? (
      <>
        <Button
          ref={declineBtnRef}
          variant="ghost"
          disabled={submitting}
          onClick={onDecline}
        >
          暂不同意
        </Button>
        <Button
          variant="primary"
          loading={submitting}
          onClick={() => onAccept(requiredVersion)}
        >
          同意并进入
        </Button>
      </>
    ) : (
      <Button variant="primary" onClick={() => setMode("summary")}>
        返回确认
      </Button>
    );

  return (
    <Modal
      open={open}
      onClose={() => {
        // Blocked until user explicitly accepts or declines
      }}
      onBeforeClose={() => false}
      hideCloseButton
      initialFocusRef={declineBtnRef}
      title={title}
      panelClassName="max-w-[440px]"
      headerActions={
        mode !== "summary" ? (
          <Button
            variant="ghost"
            size="sm"
            icon={ArrowLeft}
            onClick={() => setMode("summary")}
          >
            返回
          </Button>
        ) : undefined
      }
      footer={footer}
    >
      {mode === "summary" ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <BrandMark variant="badge" size={38} className="mt-0.5 shrink-0" />
            <div className="min-w-0 space-y-1">
              <div className="text-[15px] font-semibold leading-snug text-fg">
                {publicWeb ? "SeeCue 公开网页体验版" : "欢迎使用 SeeCue"}
              </div>
              <p className="text-xs leading-relaxed text-fg-muted">
                {publicWeb ? "查看记录和 API Key 如何保存。" : "开始前，花 10 秒确认你的数据如何保存与使用"}
              </p>
            </div>
          </div>

          <ul className="divide-y divide-line border-y border-line">
            <li className="flex items-start gap-3 py-3">
              <HardDrive
                className="mt-0.5 size-4 shrink-0 text-fg-subtle"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-0.5">
                <div className="text-[13px] font-medium text-fg">
                  {publicWeb ? "记录和 API Key 只存当前浏览器" : "数据默认只存这台设备"}
                </div>
                <p className="text-xs leading-relaxed text-fg-muted">
                  {publicWeb ? "SeeCue 网站仅提供页面。清除本站数据前，可导出 .seecue 文件留底。" : "没有开发者服务器，也没有统计、广告或崩溃上报。"}
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3 py-3">
              <ShieldCheck
                className="mt-0.5 size-4 shrink-0 text-fg-subtle"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-0.5">
                <div className="text-[13px] font-medium text-fg">
                  调用 AI 前会再次请你确认
                </div>
                <p className="text-xs leading-relaxed text-fg-muted">
                  {publicWeb ? "同意后，分析请求从浏览器直接发给你设置的 AI 服务。" : "只有你主动使用 AI 并单独同意后，才会直连你配置的服务商。"}
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3 py-3">
              <SlidersHorizontal
                className="mt-0.5 size-4 shrink-0 text-fg-subtle"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-0.5">
                <div className="text-[13px] font-medium text-fg">
                  随时导出、撤回或彻底清空
                </div>
                <p className="text-xs leading-relaxed text-fg-muted">
                  可随时在「设置 → 存储与更多 → 隐私与授权」管理或撤回。
                </p>
              </div>
            </li>
          </ul>

          <div className="space-y-1.5 text-xs leading-relaxed text-fg-muted">
            <p>
              点击「同意并进入」即表示你已阅读并同意
              <button
                type="button"
                onClick={() => setMode("privacy")}
                className="mx-0.5 font-medium text-accent-fg underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                《隐私政策》
              </button>
              与
              <button
                type="button"
                onClick={() => setMode("terms")}
                className="mx-0.5 font-medium text-accent-fg underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                《用户须知》
              </button>
              。
            </p>
            <p className="text-[11px] text-fg-subtle">
              本工具主要面向 18 岁及以上成年人；未满 18 岁请在监护人同意与指导下使用。
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
            >
              <AlertCircle
                className="mt-0.5 size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          )}
        </div>
      ) : mode === "privacy" ? (
        <div className="space-y-5 text-xs leading-relaxed">
          <div className="rounded-lg border border-line bg-surface px-3.5 py-2.5 text-fg-secondary">
            <div className="mb-1.5 font-medium text-fg">3 句话看懂</div>
            <ol className="space-y-1 text-fg-muted">
              {PRIVACY_POLICY.tldr.map((line, idx) => (
                <li key={line} className="flex items-start gap-1.5">
                  <span className="shrink-0 tabular-nums text-fg-subtle">
                    {idx + 1}.
                  </span>
                  <span>{line}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="divide-y divide-line border-t border-line">
            {PRIVACY_POLICY.sections.map((section) => (
              <section key={section.id} className="space-y-2 py-4">
                <h3 className="text-[13px] font-medium text-fg">
                  {section.title}
                </h3>
                {section.paragraphs.map((p) => (
                  <p key={p} className="text-fg-secondary">
                    {p}
                  </p>
                ))}
                {section.bullets && section.bullets.length > 0 && (
                  <ul className="space-y-1 text-fg-muted">
                    {section.bullets.map((b) => (
                      <li key={b} className="flex items-start gap-2">
                        <span
                          aria-hidden="true"
                          className="mt-2 size-1 shrink-0 rounded-full bg-fg-subtle"
                        />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

          <p className="border-t border-line pt-3 text-[11px] tabular-nums text-fg-subtle">
            更新日期：{PRIVACY_POLICY.updatedAt}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-line text-xs leading-relaxed">
          {USER_TERMS.map((term) => (
            <section key={term.id} className="space-y-1.5 py-4 first:pt-1">
              <h3 className="text-[13px] font-medium text-fg">{term.title}</h3>
              {term.paragraphs.map((p) => (
                <p key={p} className="text-fg-secondary">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}
