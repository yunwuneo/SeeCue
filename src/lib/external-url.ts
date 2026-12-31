export function parseExternalHttpUrl(url: string): URL | null {
  if (!/^https?:\/\/[^/?#]+/i.test(url) || /[\s\u0000-\u001f\u007f-\u009f\\]/u.test(url) ||
      /^[^/]+\/\/[^/?#]*@/.test(url)) return null;
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      !parsed.username && !parsed.password ? parsed : null;
  } catch {
    return null;
  }
}

declare const __NEWMEET_RUNTIME__: string | undefined;

export async function openExternalUrl(url: string): Promise<void> {
  const parsed = parseExternalHttpUrl(url);
  if (!parsed || typeof window === "undefined") return;
  const safeUrl = parsed.href;

  if (!(typeof __NEWMEET_RUNTIME__ !== "undefined" && __NEWMEET_RUNTIME__ === "web-public")) {
    const native = window.__TAURI_INTERNALS__ as {
      invoke?: (command: string, args: { url: string }) => Promise<unknown>;
    } | undefined;
    if (native?.invoke) {
      try {
        await native.invoke("plugin:opener|open_url", { url: safeUrl });
        return;
      } catch {
        // The native opener may be unavailable in a normal browser.
      }
    }
  }
  window.open(safeUrl, "_blank", "noopener,noreferrer");
}
