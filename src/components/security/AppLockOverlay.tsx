"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Delete, Lock, RotateCcw } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { writeCachedLockEnabled } from "@/lib/privacy-lock";
import { Button, Modal } from "@/components/ui";

export interface AppLockOverlayProps {
  open: boolean;
  initialLockoutUntil?: number;
  onUnlocked: () => void;
  onWorkspaceReset?: () => void;
}

const KEYPAD_ROWS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
] as const;

const RESET_CONFIRM_WORD = "清空全部";

export function AppLockOverlay({
  open,
  initialLockoutUntil = 0,
  onUnlocked,
  onWorkspaceReset,
}: AppLockOverlayProps) {
  const [pin, setPin] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [lockoutUntil, setLockoutUntil] = useState(initialLockoutUntil);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Forgot PIN -> full reset modal
  const [resetOpen, setResetOpen] = useState(false);
  const [resetText, setResetText] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const resetInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setPin("");
      setError(null);
      setLockoutUntil((prev) => Math.max(prev, initialLockoutUntil));
      setNowMs(Date.now());
    }
  }, [open, initialLockoutUntil]);

  const remainingSec =
    lockoutUntil > nowMs ? Math.ceil((lockoutUntil - nowMs) / 1000) : 0;
  const isLockedOut = remainingSec > 0;

  useEffect(() => {
    if (!open || lockoutUntil <= Date.now()) return;
    const timer = window.setInterval(() => {
      const next = Date.now();
      setNowMs(next);
      if (next >= lockoutUntil) {
        setLockoutUntil(0);
        setError(null);
        window.clearInterval(timer);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [open, lockoutUntil]);

  const triggerShake = useCallback(() => {
    setShaking(false);
    window.requestAnimationFrame(() => {
      setShaking(true);
      window.setTimeout(() => setShaking(false), 400);
    });
  }, []);

  const submitPin = useCallback(
    async (candidate: string) => {
      if (verifying || isLockedOut || candidate.length < 4) return;
      setVerifying(true);
      setError(null);
      try {
        const res = await apiFetch("/api/settings/lock/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin: candidate }),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok && body.ok) {
          setPin("");
          setError(null);
          setLockoutUntil(0);
          onUnlocked();
          return;
        }
        setPin("");
        if (typeof body.lockoutUntil === "number" && body.lockoutUntil > Date.now()) {
          setLockoutUntil(body.lockoutUntil);
          setNowMs(Date.now());
          setError("输错次数过多，请等待倒计时结束");
        } else {
          setError(body.error || "密码不正确");
        }
        triggerShake();
      } catch {
        setError("校验失败，请重试");
      } finally {
        setVerifying(false);
      }
    },
    [verifying, isLockedOut, onUnlocked, triggerShake]
  );

  const appendDigit = useCallback(
    (digit: string) => {
      if (verifying || isLockedOut) return;
      setError(null);
      setPin((prev) => {
        if (prev.length >= 6) return prev;
        return prev + digit;
      });
    },
    [verifying, isLockedOut]
  );

  const removeDigit = useCallback(() => {
    if (verifying || isLockedOut) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  }, [verifying, isLockedOut]);

  useEffect(() => {
    if (!open || resetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key >= "0" && e.key <= "9") {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        removeDigit();
      } else if (e.key === "Enter" && pin.length >= 4) {
        e.preventDefault();
        void submitPin(pin);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, resetOpen, appendDigit, removeDigit, pin, submitPin]);

  const handleConfirmReset = async () => {
    if (resetting || resetText.trim() !== RESET_CONFIRM_WORD) return;
    setResetting(true);
    setResetError(null);
    try {
      const res = await apiFetch("/api/settings/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmPhrase: "DELETE_ALL_DATA",
          clearApiKeys: false,
          clearSocialSession: true,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || "清空失败，请稍后再试");
      }
      writeCachedLockEnabled(false);
      try {
        window.localStorage.clear();
        window.sessionStorage.clear();
      } catch {
        // Ignore storage errors
      }
      setResetOpen(false);
      setResetText("");
      onUnlocked();
      onWorkspaceReset?.();
    } catch (err) {
      setResetError(err instanceof Error ? err.message : "清空失败，请稍后再试");
    } finally {
      setResetting(false);
    }
  };

  if (!open) return null;

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="应用已锁定"
        className="fixed inset-0 z-[100] flex flex-col items-center overflow-y-auto bg-canvas px-6 py-6 pt-safe pb-safe text-fg"
      >
        <div className="my-auto flex w-full max-w-[280px] flex-col items-center">
          <div className="mb-3 flex size-10 items-center justify-center rounded-full border border-line bg-surface">
            <Lock className="size-4 text-fg-secondary" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <h1 className="text-sm font-medium text-fg">输入解锁密码</h1>
          <p className="mt-1 text-xs text-fg-subtle">4–6 位数字</p>

          {/* PIN Dots */}
          <div
            className={cn(
              "mt-6 flex h-6 items-center justify-center gap-3",
              shaking && "motion-safe:animate-shake"
            )}
            aria-label={`已输入 ${pin.length} 位数字`}
          >
            {[0, 1, 2, 3, 4, 5].map((idx) => {
              const filled = idx < pin.length;
              const visibleSlot = idx < 4 || filled;
              if (!visibleSlot) return null;
              return (
                <span
                  key={idx}
                  className={cn(
                    "size-2.5 rounded-full border transition-colors",
                    filled
                      ? "border-accent bg-accent"
                      : "border-line-strong bg-transparent"
                  )}
                />
              );
            })}
          </div>

          <div className="mt-3 h-5 text-center text-xs tabular-nums">
            {isLockedOut ? (
              <span className="text-warning-fg">
                请 {remainingSec} 秒后再试
              </span>
            ) : error ? (
              <span className="text-danger-fg">{error}</span>
            ) : null}
          </div>

          {/* Numeric Keypad */}
          <div className="mt-5 grid w-full grid-cols-3 gap-2.5">
            {KEYPAD_ROWS.map((row) =>
              row.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  disabled={verifying || isLockedOut}
                  onClick={() => appendDigit(digit)}
                  className="flex h-12 items-center justify-center rounded-md border border-line bg-surface text-base font-medium tabular-nums text-fg transition-colors hover:bg-hover active:bg-hover-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:opacity-45"
                >
                  {digit}
                </button>
              ))
            )}
            <button
              type="button"
              disabled={verifying || isLockedOut || pin.length === 0}
              onClick={removeDigit}
              aria-label="删除一位"
              className="flex h-12 items-center justify-center rounded-md border border-transparent text-fg-muted transition-colors hover:bg-hover hover:text-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:opacity-35"
            >
              <Delete className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={verifying || isLockedOut}
              onClick={() => appendDigit("0")}
              className="flex h-12 items-center justify-center rounded-md border border-line bg-surface text-base font-medium tabular-nums text-fg transition-colors hover:bg-hover active:bg-hover-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 disabled:opacity-45"
            >
              0
            </button>
            <Button
              variant="primary"
              disabled={verifying || isLockedOut || pin.length < 4}
              loading={verifying}
              onClick={() => void submitPin(pin)}
              className="h-12 text-xs"
            >
              解锁
            </Button>
          </div>

          <button
            type="button"
            onClick={() => {
              setResetError(null);
              setResetText("");
              setResetOpen(true);
            }}
            className="mt-7 inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs text-fg-subtle transition-colors hover:text-fg-secondary"
          >
            <RotateCcw className="size-3" strokeWidth={1.75} aria-hidden="true" />
            <span>忘记密码？</span>
          </button>
        </div>
      </div>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onBeforeClose={() => !resetting}
        initialFocusRef={resetInputRef}
        elevated
        title="清空本机全部数据以重置"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              disabled={resetting}
              onClick={() => setResetOpen(false)}
            >
              取消
            </Button>
            <Button
              variant="danger"
              loading={resetting}
              disabled={resetText.trim() !== RESET_CONFIRM_WORD}
              onClick={() => void handleConfirmReset()}
            >
              确认清空并重置
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-fg-muted">
            密码仅保存在本机且无法找回。清空后会删除所有联系人、聊天记录、图片与锁屏密码，且无法撤销。
          </p>
          <div className="space-y-1.5">
            <label
              htmlFor="lock-reset-confirm"
              className="block text-xs text-fg-secondary"
            >
              请输入「{RESET_CONFIRM_WORD}」确认
            </label>
            <input
              ref={resetInputRef}
              id="lock-reset-confirm"
              type="text"
              value={resetText}
              disabled={resetting}
              onChange={(e) => setResetText(e.target.value)}
              placeholder={RESET_CONFIRM_WORD}
              autoComplete="off"
              className="h-9 w-full rounded-md border border-line-strong bg-canvas px-3 text-sm text-fg placeholder:text-fg-subtle focus:border-accent/60 focus:outline-none"
            />
          </div>
          {resetError && (
            <p role="alert" className="text-xs text-danger-fg">
              {resetError}
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}
