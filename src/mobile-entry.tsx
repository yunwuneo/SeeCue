import "@/app/globals.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "@/components/AppShell";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { bootstrapMobileRuntime } from "@/runtime/mobile/bootstrap";

declare global {
  interface Window {
    __newMeetHandleBack?: () => boolean;
  }
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root mount element in mobile/index.html");
}

const root = createRoot(rootElement);

function renderLoading() {
  root.render(
    <div className="flex h-full w-full items-center justify-center bg-canvas px-6 text-fg">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-line-strong border-t-accent" />
        <p className="text-xs text-fg-muted">正在启动本地工作区…</p>
      </div>
    </div>
  );
}

function renderBootstrapError(err: unknown) {
  const detail = err instanceof Error ? err.message : String(err);
  root.render(
    <div className="flex h-full w-full items-center justify-center bg-canvas px-6 text-fg">
      <div className="w-full max-w-sm space-y-4 border border-line bg-surface p-5">
        <div className="space-y-1.5">
          <h1 className="text-sm font-medium text-fg">本地存储初始化失败</h1>
          <p className="text-xs leading-relaxed text-fg-muted">{detail}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            void startApp();
          }}
          className="inline-flex h-9 w-full items-center justify-center bg-accent px-4 text-xs font-medium text-on-accent transition-opacity active:opacity-85"
        >
          重试启动
        </button>
      </div>
    </div>
  );
}

// Install safe fallback hook before AppShell mounts its interactive back handler
if (typeof window !== "undefined" && typeof window.__newMeetHandleBack !== "function") {
  window.__newMeetHandleBack = () => false;
}

async function startApp() {
  renderLoading();
  try {
    await bootstrapMobileRuntime();
    root.render(
      <StrictMode>
        <ErrorBoundary scope="app">
          <AppShell />
        </ErrorBoundary>
      </StrictMode>
    );
  } catch (err) {
    renderBootstrapError(err);
  }
}

void startApp();
