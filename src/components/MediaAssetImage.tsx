"use client";

import { useEffect, useRef, useState, type ComponentProps, type SyntheticEvent } from "react";
import {
  isPublicWebRuntime,
  loadMediaAssetUrl,
  MEDIA_ASSET_URLS_REVOKED_EVENT,
  resolveMediaAssetUrl,
} from "@/lib/api-client";

export function useMediaAssetUrls(ids: string[]): string[] {
  const publicWeb = isPublicWebRuntime();
  const key = JSON.stringify(ids);
  const [loaded, setLoaded] = useState<{ key: string; urls: string[] }>();
  useEffect(() => {
    if (!publicWeb || key === "[]") return;
    const assetIds: string[] = JSON.parse(key);
    let generation = 0;
    const load = () => {
      const request = ++generation;
      void Promise.all(assetIds.map((id) => loadMediaAssetUrl(id).catch(() => null)))
        .then((urls) => {
          if (request === generation) setLoaded({ key, urls: urls.filter((url): url is string => Boolean(url)) });
        });
    };
    load();
    window.addEventListener(MEDIA_ASSET_URLS_REVOKED_EVENT, load);
    return () => {
      generation += 1;
      window.removeEventListener(MEDIA_ASSET_URLS_REVOKED_EVENT, load);
    };
  }, [publicWeb, key]);

  if (!publicWeb) return ids.map(resolveMediaAssetUrl);
  return loaded?.key === key ? loaded.urls : [];
}

function usePublicMediaAssetState(assetId: string): {
  status: "loading" | "ready" | "missing";
  url: string | null;
  revision: number;
} {
  const publicWeb = isPublicWebRuntime();
  const [state, setState] = useState<{
    assetId: string;
    status: "loading" | "ready" | "missing";
    url: string | null;
    revision: number;
  }>({ assetId, status: "loading", url: null, revision: 0 });

  useEffect(() => {
    if (!publicWeb) return;
    let generation = 0;
    const load = () => {
      const request = ++generation;
      void loadMediaAssetUrl(assetId)
        .catch(() => null)
        .then((url) => {
          if (request !== generation) return;
          setState({
            assetId,
            status: url ? "ready" : "missing",
            url: url ?? null,
            revision: request,
          });
        });
    };
    load();
    window.addEventListener(MEDIA_ASSET_URLS_REVOKED_EVENT, load);
    return () => {
      generation += 1;
      window.removeEventListener(MEDIA_ASSET_URLS_REVOKED_EVENT, load);
    };
  }, [publicWeb, assetId]);

  if (!publicWeb) {
    return { status: "ready", url: resolveMediaAssetUrl(assetId), revision: 0 };
  }
  if (state.assetId !== assetId) {
    return { status: "loading", url: null, revision: 0 };
  }
  return { status: state.status, url: state.url, revision: state.revision };
}

export function MediaAssetImage({
  assetId,
  onError,
  ...props
}: Omit<ComponentProps<"img">, "src"> & { assetId: string }) {
  const publicWeb = isPublicWebRuntime();
  const { status, url, revision } = usePublicMediaAssetState(assetId);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!publicWeb || status !== "missing") return;
    onErrorRef.current?.({} as SyntheticEvent<HTMLImageElement>);
  }, [publicWeb, status, assetId, revision]);

  if (!publicWeb) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...props} src={url ?? undefined} onError={onError} />;
  }
  if (status === "missing") return null;
  if (status === "loading" || !url) {
    return <span className={props.className} aria-hidden="true" />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...props} src={url} onError={onError} />;
}
