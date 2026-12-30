"use client";

import { useRef } from "react";
import { AlertCircle, Lock, ShieldCheck, UserCheck } from "lucide-react";
import { Button, Modal } from "@/components/ui";

export interface SocialCollectNoticeModalProps {
  open: boolean;
  isSelf?: boolean;
  submitting?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function SocialCollectNoticeModal({
  open,
  isSelf = false,
  submitting = false,
  error = null,
  onConfirm,
  onCancel,
}: SocialCollectNoticeModalProps) {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!submitting) onCancel();
      }}
      onBeforeClose={() => !submitting}
      initialFocusRef={cancelBtnRef}
      title="读取社交主页须知"
      panelClassName="max-w-[400px]"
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
            onClick={onConfirm}
          >
            知悉并开始读取
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-fg-secondary">
          {isSelf
            ? "即将打开并读取你填写的社交主页公开内容，请先确认以下事项："
            : "即将打开并读取你填写的对方社交主页公开内容，请先确认以下事项："}
        </p>

        <ul className="divide-y divide-line border-y border-line">
          <li className="flex items-start gap-2.5 py-2.5">
            <UserCheck
              className="mt-0.5 size-4 shrink-0 text-fg-subtle"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="min-w-0 space-y-0.5">
              <div className="text-[13px] font-medium text-fg">
                仅限个人合理使用
              </div>
              <p className="text-[11px] leading-relaxed text-fg-muted">
                请勿用于批量抓取、骚扰他人或商业转售。
              </p>
            </div>
          </li>
          <li className="flex items-start gap-2.5 py-2.5">
            <ShieldCheck
              className="mt-0.5 size-4 shrink-0 text-fg-subtle"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="min-w-0 space-y-0.5">
              <div className="text-[13px] font-medium text-fg">
                遵守对应平台规范
              </div>
              <p className="text-[11px] leading-relaxed text-fg-muted">
                只读取公开或你账号可见的内容；遇到验证需由你本人手动完成。
              </p>
            </div>
          </li>
          <li className="flex items-start gap-2.5 py-2.5">
            <Lock
              className="mt-0.5 size-4 shrink-0 text-fg-subtle"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="min-w-0 space-y-0.5">
              <div className="text-[13px] font-medium text-fg">
                登录态仅留本机
              </div>
              <p className="text-[11px] leading-relaxed text-fg-muted">
                与日常浏览器隔离，不上传账号密码，也不随数据包导出。
              </p>
            </div>
          </li>
        </ul>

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
