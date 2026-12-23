/**
 * Pure JS privacy lock, PBKDF2 PIN hashing, exponential backoff,
 * and system file-picker auto-lock grace window.
 * Zero `node:*` imports — safe for Node.js, Web, Desktop, and Android/iOS WebViews.
 */

import { base64ToBytes, bytesToBase64 } from "@/lib/bytes";

export const PRIVACY_LOCK_SETTING_KEY = "privacy_lock";
export const PRIVACY_LOCK_FLAG_STORAGE_KEY = "newmeet:lock:enabled";
export const PRIVACY_BLUR_STORAGE_KEY = "newmeet:privacy-blur";
export const PRIVACY_SCREEN_STORAGE_KEY = "newmeet:privacy-screen";

export const PIN_PBKDF2_ITERATIONS = 200_000;
export const PIN_SALT_BYTES = 16;
export const PIN_HASH_BYTES = 32;
export const PIN_RE = /^\d{4,6}$/;

export type AutoLockPolicy = "immediate" | "60s" | "300s" | "never";

export interface PrivacyLockStoredConfig {
  enabled: boolean;
  salt: string | null;
  pinHash: string | null;
  iterations: number;
  autoLockPolicy: AutoLockPolicy;
  privacyScreenEnabled: boolean;
  failedAttempts: number;
  lockoutUntil: number;
  updatedAt: number;
}

export interface PrivacyLockPublicState {
  enabled: boolean;
  hasPin: boolean;
  autoLockPolicy: AutoLockPolicy;
  privacyScreenEnabled: boolean;
  failedAttempts: number;
  lockoutUntil: number;
  updatedAt: number | null;
}

export const DEFAULT_PRIVACY_LOCK_STORED: PrivacyLockStoredConfig = {
  enabled: false,
  salt: null,
  pinHash: null,
  iterations: PIN_PBKDF2_ITERATIONS,
  autoLockPolicy: "60s",
  privacyScreenEnabled: true,
  failedAttempts: 0,
  lockoutUntil: 0,
  updatedAt: 0,
};

export function toPublicPrivacyLockState(
  cfg: PrivacyLockStoredConfig
): PrivacyLockPublicState {
  return {
    enabled: Boolean(cfg.enabled && cfg.pinHash && cfg.salt),
    hasPin: Boolean(cfg.pinHash && cfg.salt),
    autoLockPolicy: cfg.autoLockPolicy,
    privacyScreenEnabled: cfg.privacyScreenEnabled !== false,
    failedAttempts: Math.max(0, Math.trunc(cfg.failedAttempts || 0)),
    lockoutUntil: Math.max(0, Math.trunc(cfg.lockoutUntil || 0)),
    updatedAt: cfg.updatedAt > 0 ? cfg.updatedAt : null,
  };
}

export function isValidPinFormat(pin: string): boolean {
  return typeof pin === "string" && PIN_RE.test(pin);
}

/**
 * Exponential lockout backoff after 5 consecutive failures:
 * 5th -> 30s, 6th -> 60s, 7th+ -> 300s.
 */
export function computeLockoutUntilMs(failedAttempts: number, now = Date.now()): number {
  if (failedAttempts < 5) return 0;
  if (failedAttempts === 5) return now + 30_000;
  if (failedAttempts === 6) return now + 60_000;
  return now + 300_000;
}

export function autoLockPolicyToMs(policy: AutoLockPolicy): number | null {
  switch (policy) {
    case "immediate":
      return 0;
    case "60s":
      return 60_000;
    case "300s":
      return 300_000;
    case "never":
      return null;
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i++) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

export async function hashPin(
  pin: string,
  saltBase64?: string,
  iterations: number = PIN_PBKDF2_ITERATIONS
): Promise<{ salt: string; pinHash: string; iterations: number }> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("当前运行环境不支持 Web Crypto 安全哈希");
  }
  let saltBytes: Uint8Array;
  if (saltBase64) {
    saltBytes = base64ToBytes(saltBase64);
  } else {
    saltBytes = new Uint8Array(PIN_SALT_BYTES);
    globalThis.crypto.getRandomValues(saltBytes);
  }
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey(
    "raw",
    encoder.encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(saltBytes),
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    PIN_HASH_BYTES * 8
  );
  return {
    salt: bytesToBase64(saltBytes),
    pinHash: bytesToBase64(new Uint8Array(bits)),
    iterations,
  };
}

export async function verifyPinHash(
  pin: string,
  saltBase64: string,
  expectedHashBase64: string,
  iterations: number = PIN_PBKDF2_ITERATIONS
): Promise<boolean> {
  if (!pin || !saltBase64 || !expectedHashBase64) return false;
  try {
    const derived = await hashPin(pin, saltBase64, iterations);
    return constantTimeEqual(
      base64ToBytes(derived.pinHash),
      base64ToBytes(expectedHashBase64)
    );
  } catch {
    return false;
  }
}

// ==========================================
// System File Picker Auto-Lock Grace Window
// ==========================================

const PICKER_GRACE_MAX_MS = 5 * 60 * 1000;
let pickerGraceCount = 0;
let pickerGraceExpiresAt = 0;

export function beginSystemPickerGrace(): void {
  pickerGraceCount += 1;
  pickerGraceExpiresAt = Date.now() + PICKER_GRACE_MAX_MS;
}

export function endSystemPickerGrace(): void {
  pickerGraceCount = Math.max(0, pickerGraceCount - 1);
  if (pickerGraceCount === 0) {
    // Keep a tiny 1.5s grace so immediate resume event after picker close won't flash lock
    pickerGraceExpiresAt = Date.now() + 1500;
  }
}

export function isSystemPickerGraceActive(): boolean {
  if (pickerGraceCount > 0 && Date.now() < pickerGraceExpiresAt) {
    return true;
  }
  if (pickerGraceCount === 0 && Date.now() < pickerGraceExpiresAt) {
    return true;
  }
  return false;
}

// ==========================================
// First-frame localStorage caches
// ==========================================

export function readCachedLockEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(PRIVACY_LOCK_FLAG_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeCachedLockEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (enabled) {
      window.localStorage.setItem(PRIVACY_LOCK_FLAG_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(PRIVACY_LOCK_FLAG_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function readCachedPrivacyBlur(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(PRIVACY_BLUR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeCachedPrivacyBlur(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (enabled) {
      window.localStorage.setItem(PRIVACY_BLUR_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(PRIVACY_BLUR_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function applyPrivacyBlurAttribute(enabled: boolean): void {
  if (typeof document === "undefined") return;
  if (enabled) {
    document.documentElement.setAttribute("data-privacy-blur", "true");
  } else {
    document.documentElement.removeAttribute("data-privacy-blur");
  }
}

export async function syncAndroidPrivacyScreen(enabled: boolean): Promise<void> {
  if (typeof window === "undefined") return;
  const invokeFn = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
    }
  ).__TAURI_INTERNALS__?.invoke;
  if (typeof invokeFn !== "function") return;
  try {
    await invokeFn("plugin:social-collector|set_privacy_screen", {
      request: { enabled },
    });
  } catch {
    // Ignore on non-Android targets
  }
}
