/**
 * Client-side single-flight compliance prompt coordinator & API helpers.
 * Zero `node:*` imports — safe for Web, Windows Desktop, and Android SPA.
 */

import { rawApiFetch } from "@/lib/api-client";
import type {
  AiConsentEndpointInfo,
  AiConsentRequiredReason,
  ComplianceStatusSummary,
} from "@/types/domain";

export const COMPLIANCE_UPDATED_EVENT = "seecue:compliance-updated";

export interface PrivacyPolicyPromptRequest {
  code: "privacy_policy_required";
  error: string;
  requiredVersion: number;
}

export interface AiConsentPromptRequest {
  code: "ai_consent_required";
  error: string;
  reason?: AiConsentRequiredReason;
  requiredVersion: number;
  missingOrigins: string[];
  endpoints: AiConsentEndpointInfo[];
}

export interface ComplianceUiHandlers {
  onPromptPrivacyPolicy?: (
    request: PrivacyPolicyPromptRequest
  ) => Promise<boolean>;
  onPromptAiConsent?: (
    request: AiConsentPromptRequest
  ) => Promise<boolean>;
  onAiConsentPromptMerged?: (request: AiConsentPromptRequest) => void;
  onComplianceUpdated?: (summary: ComplianceStatusSummary) => void;
}

export type ComplianceActionPayload =
  | { action: "accept_privacy_policy"; version?: number }
  | { action: "decline_privacy_policy" }
  | { action: "grant_ai_consent"; version?: number; origins: string[] }
  | { action: "revoke_ai_consent"; origins?: string[] }
  | { action: "revoke_privacy_policy" }
  | { action: "accept_social_collect_notice"; version?: number }
  | { action: "accept_desktop_capture" }
  | { action: "revoke_desktop_capture" };

let registeredHandlers: ComplianceUiHandlers | null = null;
let activePrivacyFlight: Promise<boolean> | null = null;
let activeAiConsentFlight: Promise<boolean> | null = null;
let activeAiConsentRequest: AiConsentPromptRequest | null = null;

export function registerComplianceUiHandlers(
  handlers: ComplianceUiHandlers | null
): () => void {
  registeredHandlers = handlers;
  return () => {
    if (registeredHandlers === handlers) {
      registeredHandlers = null;
    }
  };
}

function mergeAiConsentEndpoints(
  existing: AiConsentEndpointInfo[],
  incoming: AiConsentEndpointInfo[]
): AiConsentEndpointInfo[] {
  const byOrigin = new Map<string, AiConsentEndpointInfo>();
  for (const ep of existing) {
    byOrigin.set(ep.origin, {
      ...ep,
      roles: [...ep.roles],
      models: [...ep.models],
    });
  }
  for (const ep of incoming) {
    const prev = byOrigin.get(ep.origin);
    if (!prev) {
      byOrigin.set(ep.origin, {
        ...ep,
        roles: [...ep.roles],
        models: [...ep.models],
      });
      continue;
    }
    for (const role of ep.roles) {
      if (!prev.roles.includes(role)) prev.roles.push(role);
    }
    for (const model of ep.models) {
      if (!prev.models.includes(model)) prev.models.push(model);
    }
    prev.crossBorderRisk = prev.crossBorderRisk || ep.crossBorderRisk;
  }
  return Array.from(byOrigin.values());
}

function mergeAiConsentRequest(
  base: AiConsentPromptRequest,
  incoming: AiConsentPromptRequest
): AiConsentPromptRequest {
  const mergedOrigins = Array.from(
    new Set([...base.missingOrigins, ...incoming.missingOrigins])
  );
  const mergedEndpoints = mergeAiConsentEndpoints(
    base.endpoints,
    incoming.endpoints
  );
  return {
    ...base,
    requiredVersion: Math.max(base.requiredVersion, incoming.requiredVersion),
    missingOrigins: mergedOrigins,
    endpoints: mergedEndpoints,
    reason: base.reason ?? incoming.reason,
  };
}

function awaitWithAbortSignal(
  flight: Promise<boolean>,
  signal?: AbortSignal | null
): Promise<boolean> {
  if (!signal) return flight;
  if (signal.aborted) {
    return Promise.reject(
      new DOMException("The operation was aborted.", "AbortError")
    );
  }
  return new Promise<boolean>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException("The operation was aborted.", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    flight.then(
      (result) => {
        signal.removeEventListener("abort", onAbort);
        resolve(result);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}

export function requestPrivacyPolicySingleFlight(
  payload: PrivacyPolicyPromptRequest,
  signal?: AbortSignal | null
): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.reject(
      new DOMException("The operation was aborted.", "AbortError")
    );
  }
  const handler = registeredHandlers?.onPromptPrivacyPolicy;
  if (!handler) {
    return Promise.resolve(false);
  }
  if (!activePrivacyFlight) {
    activePrivacyFlight = Promise.resolve()
      .then(() => handler(payload))
      .catch(() => false)
      .finally(() => {
        activePrivacyFlight = null;
      });
  }
  return awaitWithAbortSignal(activePrivacyFlight, signal);
}

export function requestAiConsentSingleFlight(
  payload: AiConsentPromptRequest,
  signal?: AbortSignal | null
): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.reject(
      new DOMException("The operation was aborted.", "AbortError")
    );
  }
  const handler = registeredHandlers?.onPromptAiConsent;
  if (!handler) {
    return Promise.resolve(false);
  }

  if (activeAiConsentFlight && activeAiConsentRequest) {
    const nextMerged = mergeAiConsentRequest(activeAiConsentRequest, payload);
    const prevByOrigin = new Map(
      activeAiConsentRequest.endpoints.map((ep) => [ep.origin, ep])
    );
    const endpointDetailsChanged = nextMerged.endpoints.some((ep) => {
      const prev = prevByOrigin.get(ep.origin);
      if (!prev) return true;
      return (
        ep.roles.length !== prev.roles.length ||
        ep.models.length !== prev.models.length ||
        ep.crossBorderRisk !== prev.crossBorderRisk
      );
    });
    const changed =
      nextMerged.missingOrigins.length !==
        activeAiConsentRequest.missingOrigins.length ||
      nextMerged.endpoints.length !== activeAiConsentRequest.endpoints.length ||
      endpointDetailsChanged;
    activeAiConsentRequest = nextMerged;
    if (changed) {
      registeredHandlers?.onAiConsentPromptMerged?.(nextMerged);
    }
    return awaitWithAbortSignal(activeAiConsentFlight, signal);
  }

  const initial: AiConsentPromptRequest = {
    ...payload,
    missingOrigins: Array.from(new Set(payload.missingOrigins)),
    endpoints: mergeAiConsentEndpoints([], payload.endpoints),
  };
  activeAiConsentRequest = initial;
  activeAiConsentFlight = Promise.resolve()
    .then(() => handler(initial))
    .catch(() => false)
    .finally(() => {
      activeAiConsentFlight = null;
      activeAiConsentRequest = null;
    });
  return awaitWithAbortSignal(activeAiConsentFlight, signal);
}

export function getActiveAiConsentPrompt(): AiConsentPromptRequest | null {
  return activeAiConsentRequest;
}

export function emitComplianceUpdated(summary: ComplianceStatusSummary): void {
  registeredHandlers?.onComplianceUpdated?.(summary);
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(
        new CustomEvent<ComplianceStatusSummary>(COMPLIANCE_UPDATED_EVENT, {
          detail: summary,
        })
      );
    } catch {
      // Ignore environments without CustomEvent support
    }
  }
}

export async function fetchComplianceStatus(): Promise<ComplianceStatusSummary> {
  const res = await rawApiFetch("/api/settings/compliance", {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || "获取合规授权状态失败");
  }
  const summary = (await res.json()) as ComplianceStatusSummary;
  emitComplianceUpdated(summary);
  return summary;
}

export async function postComplianceAction(
  payload: ComplianceActionPayload
): Promise<ComplianceStatusSummary> {
  const res = await rawApiFetch("/api/settings/compliance", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || "更新合规授权状态失败");
  }
  const summary = (await res.json()) as ComplianceStatusSummary;
  emitComplianceUpdated(summary);
  return summary;
}
