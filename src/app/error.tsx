"use client";

import { useEffect, useState } from "react";
import { ErrorFallbackView } from "@/components/ErrorFallbackView";

const NEXT_ERROR_RETRY_KEY = "newmeet:next-error-retry";
const RETRY_WINDOW_MS = 10_000;

export default function NextErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [loopDetected, setLoopDetected] = useState(false);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(NEXT_ERROR_RETRY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { count?: number; ts?: number };
        if (
          typeof parsed.ts === "number" &&
          Date.now() - parsed.ts <= RETRY_WINDOW_MS &&
          (parsed.count ?? 0) >= 2
        ) {
          setLoopDetected(true);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleReload = () => {
    if (typeof window === "undefined") {
      reset();
      return;
    }
    try {
      const now = Date.now();
      const raw = window.sessionStorage.getItem(NEXT_ERROR_RETRY_KEY);
      let count = 0;
      if (raw) {
        const parsed = JSON.parse(raw) as { count?: number; ts?: number };
        if (typeof parsed.ts === "number" && now - parsed.ts <= RETRY_WINDOW_MS) {
          count = Number(parsed.count || 0);
        }
      }
      const nextCount = count + 1;
      if (nextCount >= 2) {
        window.sessionStorage.removeItem(NEXT_ERROR_RETRY_KEY);
        window.location.reload();
        return;
      }
      window.sessionStorage.setItem(
        NEXT_ERROR_RETRY_KEY,
        JSON.stringify({ count: nextCount, ts: now })
      );
    } catch {
      // Fall through to reset
    }
    reset();
  };

  return (
    <ErrorFallbackView
      error={error}
      scope="next"
      digest={error.digest}
      loopDetected={loopDetected}
      onReload={handleReload}
    />
  );
}
