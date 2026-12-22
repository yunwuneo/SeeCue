export const ONBOARDING_STORAGE_KEY = "newmeet:onboarding";
export const CURRENT_ONBOARDING_VERSION = 1;

export type OnboardingStatus = "completed" | "skipped";

export interface OnboardingRecord {
  status: OnboardingStatus;
  version: number;
  updatedAt: number;
}

function isOnboardingStatus(value: unknown): value is OnboardingStatus {
  return value === "completed" || value === "skipped";
}

function parseOnboardingRecord(raw: string | null): OnboardingRecord | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const candidate = parsed as Record<string, unknown>;
    if (
      !isOnboardingStatus(candidate.status) ||
      typeof candidate.version !== "number" ||
      !Number.isFinite(candidate.version) ||
      typeof candidate.updatedAt !== "number" ||
      !Number.isFinite(candidate.updatedAt)
    ) {
      return null;
    }
    return {
      status: candidate.status,
      version: candidate.version,
      updatedAt: candidate.updatedAt,
    };
  } catch {
    return null;
  }
}

export function readOnboardingRecord(): OnboardingRecord | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return parseOnboardingRecord(window.localStorage.getItem(ONBOARDING_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function shouldAutoStartOnboarding(): boolean {
  const record = readOnboardingRecord();
  return record === null || record.version < CURRENT_ONBOARDING_VERSION;
}

export function saveOnboardingRecord(status: OnboardingStatus): OnboardingRecord {
  const record: OnboardingRecord = {
    status,
    version: CURRENT_ONBOARDING_VERSION,
    updatedAt: Date.now(),
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage access errors (e.g., restricted/private mode)
    }
  }
  return record;
}

export function clearOnboardingRecord(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}
