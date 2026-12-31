import { markPublicWebRuntime } from "@/lib/api-client";

markPublicWebRuntime();

async function mount() {
  const [{ StrictMode }, { createRoot }, { bootstrapPublicWebRuntime }, { MultiTabLockError }, { BrowserStorageError }] =
    await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("@/runtime/web-public/bootstrap"),
      import("@/runtime/web-public/browser-sqlite"),
      import("@/runtime/web-public/browser-idb"),
    ]);
  const element = document.getElementById("root");
  if (!element) return;
  const root = createRoot(element);
  async function start() {
    root.render(
      <main className="grid h-full place-items-center p-6 text-sm text-fg-muted" role="status">
        正在打开浏览器工作区…
      </main>
    );
    try {
      await bootstrapPublicWebRuntime();
      const { AppShell } = await import("@/components/AppShell");
      root.render(<StrictMode><AppShell /></StrictMode>);
    } catch (error) {
      const lock = error instanceof MultiTabLockError;
      root.render(
        <main className="grid h-full place-items-center p-6">
          <section className="w-full max-w-sm space-y-4 border border-line bg-surface p-5">
            <h1 className="text-base font-medium">{lock ? "已在另一个标签页打开" : "无法打开浏览器工作区"}</h1>
            <p className="text-sm text-fg-muted" role="alert">
              {lock ? "请关闭已打开的 SeeCue 标签页，再点重试。" : error instanceof BrowserStorageError
                ? error.message
                : "请检查此网站能否使用浏览器存储，然后重试。"}
            </p>
            <button
              type="button"
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent"
              onClick={() => { void start(); }}
            >
              重试
            </button>
          </section>
        </main>
      );
    }
  }
  await start();
}

void mount().catch(() => {
  const root = document.getElementById("root");
  if (root) root.textContent = "无法加载 SeeCue，请刷新页面后重试。";
});
