/**
 * Safe external URL opener for Web, Windows/macOS Desktop (Tauri), and Android/iOS (Tauri).
 * Prevents mobile WebViews from replacing the main app page with an external link.
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return;
  }
  const safeUrl = parsed.toString();

  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    try {
      const opener = await import("@tauri-apps/plugin-opener");
      if (typeof opener.openUrl === "function") {
        await opener.openUrl(safeUrl);
        return;
      }
    } catch {
      // Fall back to window.open if opener plugin is unavailable
    }
  }

  if (typeof window !== "undefined") {
    window.open(safeUrl, "_blank", "noopener,noreferrer");
  }
}
