"use client";

import { isPublicWebRuntime } from "@/lib/api-client";
import { useRef } from "react";
import {
  AlertCircle,
  Globe,
  Image as ImageIcon,
  MessageSquareText,
  UserRound,
} from "lucide-react";
import { Button, Modal } from "@/components/ui";
import type { AiConsentPromptRequest } from "@/lib/compliance-client";
import type { AiConsentEndpointInfo } from "@/types/domain";

export interface AiPrivacyConsentModalProps {
  request: AiConsentPromptRequest | null;
  submitting?: boolean;
  error?: string | null;
  onApprove: (origins: string[], version: number) => void;
  onCancel: () => void;
}

function formatHost(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin.replace(/^https?:\/\//i, "");
  }
}

function getEndpointRoleLabel(ep: AiConsentEndpointInfo, hasMultiple: boolean): string | null {
  if (!hasMultiple) return null;
  const hasChat = ep.roles.includes("chat");
  const hasVision = ep.roles.includes("vision");
  if (hasChat && hasVision) return "文字与看图接口";
  if (hasVision) return "图片识别接口";
  if (hasChat) return "文字分析接口";
  return null;
}

export function AiPrivacyConsentModal({
  request,
  submitting = false,
  error = null,
  onApprove,
  onCancel,
}: AiPrivacyConsentModalProps) {
  const publicWeb = isPublicWebRuntime();
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  if (!request) return null;

  const isNewOrigin = request.reason === "new_origin";
  const endpoints = request.endpoints ?? [];
  const missingSet = new Set(request.missingOrigins ?? []);
  const hasMultipleEndpoints = endpoints.length > 1;
  const hasCustomOrCrossBorder = endpoints.some(
    (ep) => !ep.isDefaultOfficial || ep.crossBorderRisk
  );

  const allTargetOrigins = Array.from(
    new Set([
      ...endpoints.map((ep) => ep.origin),
      ...(request.missingOrigins ?? []),
    ])
  );

  return (
    <Modal
      open={Boolean(request)}
      onClose={() => {
        if (!submitting) onCancel();
      }}
      onBeforeClose={() => !submitting}
      initialFocusRef={cancelBtnRef}
      title={isNewOrigin ? "确认发送至新 AI 服务" : "确认发送内容至 AI 服务"}
      panelClassName="max-w-[460px]"
      footer={
        <>
          <Button
            ref={cancelBtnRef}
            variant="ghost"
            disabled={submitting}
            onClick={onCancel}
          >
            取消
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            onClick={() => onApprove(allTargetOrigins, request.requiredVersion)}
          >
            知悉并同意发送
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-fg-secondary">
          {publicWeb
            ? isNewOrigin
              ? "你更换了 AI 服务。本次内容将由浏览器直接发送至以下服务商。"
              : "本次内容将由浏览器直接发送至你设置的 AI 服务，SeeCue 网站不会收到内容。"
            : isNewOrigin
              ? "你配置了新的 AI 接口地址。继续操作将把本次内容直接发送至以下提供商，不经过 SeeCue 服务器。"
              : "即将把本次内容直接发送至你设置的 AI 提供商，不经过 SeeCue 服务器。"}
        </p>

        {/* Recipient Endpoints Box */}
        <div className="overflow-hidden rounded-xl border border-line-strong bg-surface divide-y divide-line">
          {endpoints.length > 0 ? (
            endpoints.map((ep) => {
              const roleLabel = getEndpointRoleLabel(ep, hasMultipleEndpoints);
              const isNew = missingSet.has(ep.origin) && isNewOrigin;
              const host = formatHost(ep.origin);
              return (
                <div
                  key={ep.origin}
                  className="flex items-start justify-between gap-2.5 px-3.5 py-2.5"
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <Globe
                      className="mt-0.5 size-4 shrink-0 text-fg-subtle"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-0.5">
                      {roleLabel && (
                        <div className="text-[11px] font-medium text-fg-muted">
                          {roleLabel}
                        </div>
                      )}
                      <div className="break-all text-[13px] font-medium text-fg">
                        {ep.providerLabel}
                        <span className="mx-1.5 text-fg-subtle">·</span>
                        <span className="font-mono text-xs font-normal text-fg-secondary">
                          {host}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 pt-0.5">
                    {isNew && (
                      <span className="rounded-full border border-warning-border bg-warning-bg px-1.5 py-0.5 text-[10px] font-medium leading-none text-warning-fg">
                        新接口
                      </span>
                    )}
                    <span
                      className={
                        ep.isDefaultOfficial
                          ? "rounded-full border border-line bg-elevated px-1.5 py-0.5 text-[10px] font-medium leading-none text-fg-muted"
                          : "rounded-full border border-warning-border bg-warning-bg px-1.5 py-0.5 text-[10px] font-medium leading-none text-warning-fg"
                      }
                    >
                      {ep.isDefaultOfficial ? "官方" : "自定义"}
                    </span>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="flex items-center gap-2 px-3.5 py-2.5 text-xs text-fg-secondary">
              <Globe
                className="size-4 shrink-0 text-fg-subtle"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>当前已配置的 AI 服务商</span>
            </div>
          )}

          {hasCustomOrCrossBorder && (
            <div className="flex items-start gap-2 bg-warning-bg/50 px-3.5 py-2.5 text-[11px] leading-relaxed text-warning-fg">
              <AlertCircle
                className="mt-0.5 size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>
                包含你自定义的第三方接口，请自行确认该服务商的隐私条款与合规要求（如涉及境外接口，数据将直接出境）。
              </span>
            </div>
          )}
        </div>

        {/* Data Scope Checklist */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-fg-subtle">
            本次会发送的数据
          </div>
          <ul className="divide-y divide-line border-y border-line">
            <li className="flex items-start gap-2.5 py-2.5">
              <MessageSquareText
                className="mt-0.5 size-4 shrink-0 text-fg-subtle"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-0.5">
                <div className="text-[13px] font-medium text-fg">
                  本次提问与聊天内容
                </div>
                <p className="text-[11px] leading-relaxed text-fg-muted">
                  你输入的文字、待发草稿或粘贴的对话上下文
                </p>
              </div>
            </li>
            <li className="flex items-start gap-2.5 py-2.5">
              <UserRound
                className="mt-0.5 size-4 shrink-0 text-fg-subtle"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-0.5">
                <div className="text-[13px] font-medium text-fg">
                  关联联系人印象与自我风格
                </div>
                <p className="text-[11px] leading-relaxed text-fg-muted">
                  用于贴合语境的对应档案与口吻摘要
                </p>
              </div>
            </li>
            <li className="flex items-start gap-2.5 py-2.5">
              <ImageIcon
                className="mt-0.5 size-4 shrink-0 text-fg-subtle"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-0.5">
                <div className="text-[13px] font-medium text-fg">
                  你主动附带的截图或图片
                </div>
                <p className="text-[11px] leading-relaxed text-fg-muted">
                  {publicWeb ? "本次分析需要时，浏览器将附带你选择的图片。" : "仅在你上传截图或开启主页看图时发送，仅用于当次生成"}
                </p>
              </div>
            </li>
          </ul>
        </div>

        {/* Rights & Sensitive Info Weak Notes */}
        <div className="space-y-1 text-[11px] leading-relaxed text-fg-subtle">
          <p>
            发送后的数据由所选 AI 提供商按其隐私政策处理；你随时可在「设置 → 存储与更多 → 隐私与授权」撤回授权。
          </p>
          <p>请避免发送身份证号、密码、银行卡号等高度敏感信息。</p>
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
    </Modal>
  );
}
