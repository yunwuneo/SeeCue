import { ExternalLink } from "lucide-react";
import { openExternalUrl } from "@/lib/external-url";
import { getPublicWebLinks } from "@/lib/public-web-config";

export function PublicWebMigrationLinks() {
  const { downloadUrl, selfHostUrl } = getPublicWebLinks();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {[
        { label: "下载 App", url: downloadUrl },
        { label: "自部署网页版", url: selfHostUrl },
      ].map(({ label, url }) => (
        <a
          key={label}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(event) => {
            event.preventDefault();
            void openExternalUrl(url);
          }}
          className="inline-flex min-h-7 items-center gap-1 rounded-sm text-xs text-fg-secondary underline-offset-2 hover:text-fg hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
        >
          {label}
          <ExternalLink className="size-3" strokeWidth={1.75} aria-hidden="true" />
        </a>
      ))}
    </div>
  );
}
