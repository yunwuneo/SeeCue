"use client";

import { isPublicWebRuntime } from "@/lib/api-client";
import { PublicWebMigrationLinks } from "@/components/PublicWebMigrationLinks";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArchiveRestore,
  BookOpen,
  BookUser,
  Check,
  ChevronLeft,
  Copy,
  FileText,
  Globe,
  HardDrive,
  Layers,
  MessageSquare,
  RotateCcw,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SunMoon,
  Trash2,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Button, IconButton, SegmentedControl, type TabItem } from "@/components/ui";
import {
  ABOUT_INFO,
  EXTERNAL_SERVICE_CHECKLIST,
  PERSONAL_INFO_CHECKLIST,
  PRIVACY_POLICY,
  USER_TERMS,
} from "@/content/about-privacy";
import { cn } from "@/lib/cn";
import {
  APP_BUILD,
  APP_VERSION,
  formatVersionClipboard,
} from "@/lib/app-version";
import type { AboutTabKey } from "@/lib/app-nav";
import type { SettingsSectionId } from "@/lib/settings-nav";

export interface AboutViewProps {
  initialTab?: AboutTabKey;
  onOpenMobileNav?: () => void;
  onBack?: () => void;
  onOpenGuide: () => void;
  onReplayTour: () => void;
  onOpenSettings: (section?: SettingsSectionId) => void;
}

const ABOUT_TABS: Array<TabItem<AboutTabKey>> = [
  { value: "about", label: "关于 SeeCue" },
  { value: "privacy", label: "隐私政策" },
  { value: "terms", label: "须知与清单" },
];

const FEATURE_ICONS: LucideIcon[] = [
  MessageSquare,
  Zap,
  BookUser,
  Layers,
  HardDrive,
  SunMoon,
];

const PRIVACY_SECTION_ICONS: Record<string, LucideIcon> = {
  storage: HardDrive,
  network: Globe,
  "ai-boundary": AlertCircle,
  backup: ArchiveRestore,
  rights: Trash2,
  updates: FileText,
};

export function AboutView({
  initialTab = "about",
  onOpenMobileNav,
  onBack,
  onOpenGuide,
  onReplayTour,
  onOpenSettings,
}: AboutViewProps) {
  const publicWeb = isPublicWebRuntime();
  const [tab, setTab] = useState<AboutTabKey>(initialTab);
  const [versionCopied, setVersionCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyVersion = useCallback(async () => {
    const text = formatVersionClipboard();
    let ok = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok && typeof document !== "undefined") {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        ok = document.execCommand("copy");
        textarea.remove();
      } catch {
        ok = false;
      }
    }
    if (!ok || !mountedRef.current) return;
    setVersionCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setVersionCopied(false);
      }
      copyTimerRef.current = null;
    }, 1800);
  }, []);

  const versionAriaLabel = versionCopied
    ? "已复制版本信息"
    : APP_BUILD
      ? `SeeCue 版本 ${APP_VERSION}，第 ${APP_BUILD} 次构建，点击复制版本信息`
      : `SeeCue 版本 ${APP_VERSION}，点击复制版本信息`;

  const renderPolicyFooter = () => (
    <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-xs">
      <span className="tabular-nums text-fg-subtle">
        更新日期：{PRIVACY_POLICY.updatedAt}
      </span>
      <button
        type="button"
        onClick={() => onOpenSettings("advanced")}
        className="inline-flex items-center gap-1.5 text-accent-fg transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
      >
        <SlidersHorizontal className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span>管理隐私与授权</span>
      </button>
    </footer>
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas text-fg">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4 md:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <IconButton
            icon={ChevronLeft}
            label="返回"
            size="sm"
            onClick={onBack ?? onOpenMobileNav}
            className="md:hidden"
          />
          <SegmentedControl<AboutTabKey>
            ariaLabel="关于与隐私切换"
            size="sm"
            value={tab}
            onChange={setTab}
            items={ABOUT_TABS}
          />
        </div>
        <span className="hidden shrink-0 text-xs tabular-nums sm:inline">
          <span className="text-fg-muted">v{APP_VERSION}</span>
          {APP_BUILD && <span className="text-fg-subtle"> ({APP_BUILD})</span>}
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-5 py-7 md:px-8 md:py-9">
          {tab === "about" ? (
            <div className="space-y-8">
              <section className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <BrandMark variant="badge" size={44} className="shrink-0" />
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-xl font-medium text-fg">
                      {ABOUT_INFO.name}
                    </h1>
                    <button
                      type="button"
                      onClick={() => void handleCopyVersion()}
                      aria-label={versionAriaLabel}
                      title={versionCopied ? "已复制版本信息" : "点击复制版本信息"}
                      className={cn(
                        "group inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60",
                        versionCopied
                          ? "border-success-border bg-success-bg"
                          : "border-line-strong bg-surface-2 hover:bg-hover"
                      )}
                    >
                      {versionCopied ? (
                        <>
                          <Check
                            className="size-3 shrink-0 text-success-fg"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                          <span className="font-medium text-success-fg">已复制</span>
                        </>
                      ) : (
                        <>
                          <span className="inline-flex items-center gap-1">
                            <span className="font-medium text-fg-secondary">
                              v{APP_VERSION}
                            </span>
                            {APP_BUILD && (
                              <>
                                <span
                                  className="text-fg-subtle/60"
                                  aria-hidden="true"
                                >
                                  ·
                                </span>
                                <span className="font-normal text-fg-subtle">
                                  Build {APP_BUILD}
                                </span>
                              </>
                            )}
                          </span>
                          <Copy
                            className="size-3 shrink-0 text-fg-subtle opacity-45 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <p className="text-sm text-fg-secondary">{ABOUT_INFO.subtitle}</p>
                <p className="text-[13px] leading-relaxed text-fg-muted">
                  {ABOUT_INFO.description}
                </p>
                {publicWeb && <PublicWebMigrationLinks />}
              </section>

              <section aria-label="产品特点" className="divide-y divide-line border-y border-line">
                {ABOUT_INFO.features.map((feature, idx) => {
                  const Icon = FEATURE_ICONS[idx] ?? Sparkles;
                  return (
                    <div key={feature.title} className="flex items-start gap-3.5 py-4">
                      <Icon
                        className="mt-0.5 size-4 shrink-0 text-fg-subtle"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-1">
                        <h2 className="text-[13px] font-medium text-fg">
                          {feature.title}
                        </h2>
                        <p className="text-[13px] leading-relaxed text-fg-muted">
                          {feature.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </section>

              <section aria-label={publicWeb ? "数据存储位置" : "本地数据存储位置"} className="space-y-3">
                <h2 className="text-xs font-medium text-fg-secondary">
                  {publicWeb ? "数据存储位置" : "本地数据存储位置"}
                </h2>
                <dl className="divide-y divide-line border-y border-line">
                  {ABOUT_INFO.storageLocations.map((loc) => (
                    <div
                      key={loc.path}
                      className="grid grid-cols-1 gap-1.5 py-3.5 sm:grid-cols-12 sm:gap-4"
                    >
                      <dt className="space-y-0.5 sm:col-span-5">
                        <div className="text-[13px] font-medium text-fg">
                          {loc.label}
                        </div>
                        <div className="text-[11px] text-fg-muted">
                          {loc.path}
                        </div>
                      </dt>
                      <dd className="text-xs leading-relaxed text-fg-muted sm:col-span-7">
                        {loc.description}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section
                aria-label="快捷入口"
                className="flex flex-wrap items-center gap-2 pt-1"
              >
                <Button variant="primary" icon={BookOpen} onClick={onOpenGuide}>
                  打开使用文档
                </Button>
                <Button variant="subtle" icon={RotateCcw} onClick={onReplayTour}>
                  重播新手引导
                </Button>
                <Button
                  variant="ghost"
                  icon={Settings2}
                  onClick={() => onOpenSettings("ai")}
                >
                  检查 AI 配置
                </Button>
              </section>

              {renderPolicyFooter()}
            </div>
          ) : tab === "privacy" ? (
            <div className="space-y-8">
              <section
                aria-label="隐私要点"
                className="rounded-lg border border-info-border bg-info-bg px-4 py-3.5"
              >
                <div className="flex items-center gap-2 text-info-fg">
                  <ShieldCheck className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <h1 className="text-[13px] font-medium">3 句话看懂</h1>
                </div>
                <ol className="mt-2.5 space-y-1.5">
                  {PRIVACY_POLICY.tldr.map((line, idx) => (
                    <li
                      key={line}
                      className="flex items-start gap-2 text-[13px] leading-relaxed text-fg-secondary"
                    >
                      <span className="mt-0.5 shrink-0 text-xs font-medium tabular-nums text-info-fg">
                        {idx + 1}.
                      </span>
                      <span>{line}</span>
                    </li>
                  ))}
                </ol>
              </section>

              <div className="divide-y divide-line border-t border-line">
                {PRIVACY_POLICY.sections.map((section) => {
                  const Icon = PRIVACY_SECTION_ICONS[section.id] ?? FileText;
                  return (
                    <section key={section.id} className="space-y-3 py-6">
                      <div className="flex items-center gap-2">
                        <Icon
                          className="size-4 shrink-0 text-fg-subtle"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <h2 className="text-sm font-medium text-fg">
                          {section.title}
                        </h2>
                      </div>
                      <div className="space-y-2">
                        {section.paragraphs.map((paragraph) => (
                          <p
                            key={paragraph}
                            className="text-[13px] leading-relaxed text-fg-secondary"
                          >
                            {paragraph}
                          </p>
                        ))}
                      </div>
                      {section.bullets && section.bullets.length > 0 && (
                        <ul className="space-y-1.5 pt-1">
                          {section.bullets.map((bullet) => (
                            <li
                              key={bullet}
                              className="flex items-start gap-2 text-[13px] leading-relaxed text-fg-muted"
                            >
                              <span
                                aria-hidden="true"
                                className="mt-2 size-1 shrink-0 rounded-full bg-fg-subtle"
                              />
                              <span>{bullet}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  );
                })}
              </div>

              {renderPolicyFooter()}
            </div>
          ) : (
            <div className="space-y-8">
              {/* User Terms */}
              <section aria-label="用户须知" className="space-y-3">
                <div className="flex items-center gap-2">
                  <FileText
                    className="size-4 shrink-0 text-fg-subtle"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <h1 className="text-sm font-medium text-fg">用户须知</h1>
                </div>
                <div className="divide-y divide-line border-y border-line">
                  {USER_TERMS.map((term) => (
                    <div key={term.id} className="space-y-1.5 py-4">
                      <h2 className="text-[13px] font-medium text-fg">
                        {term.title}
                      </h2>
                      {term.paragraphs.map((p) => (
                        <p
                          key={p}
                          className="text-[13px] leading-relaxed text-fg-muted"
                        >
                          {p}
                        </p>
                      ))}
                    </div>
                  ))}
                </div>
              </section>

              {/* Personal Info Checklist */}
              <section aria-label="本机处理数据清单" className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-sm font-medium text-fg">
                    本机处理数据清单
                  </h2>
                  <span className="text-[11px] font-medium tabular-nums text-success-fg">
                    开发者云端收集：0 项
                  </span>
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-hidden border-y border-line sm:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-line text-[11px] font-medium text-fg-subtle">
                        <th className="py-2.5 pr-3 font-medium">数据类型</th>
                        <th className="py-2.5 pr-3 font-medium">包含内容与用途</th>
                        <th className="py-2.5 pr-3 font-medium">存放位置</th>
                        <th className="py-2.5 font-medium">云端收集</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {PERSONAL_INFO_CHECKLIST.map((item) => (
                        <tr key={item.category} className="align-top">
                          <td className="w-[120px] py-3 pr-3 font-medium text-fg">
                            {item.category}
                          </td>
                          <td className="py-3 pr-3 leading-relaxed text-fg-muted">
                            <div className="text-fg-secondary">{item.content}</div>
                            <div className="mt-0.5 text-[11px] text-fg-subtle">
                              用途：{item.purpose}
                            </div>
                          </td>
                          <td className="w-[156px] py-3 pr-3 leading-relaxed text-fg-muted">
                            {item.storage}
                          </td>
                          <td className="w-[100px] py-3 tabular-nums text-success-fg">
                            {item.cloudCollected}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Stacked Rows */}
                <div className="divide-y divide-line border-y border-line sm:hidden">
                  {PERSONAL_INFO_CHECKLIST.map((item) => (
                    <div key={item.category} className="space-y-1 py-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-fg">
                          {item.category}
                        </span>
                        <span className="shrink-0 text-[11px] tabular-nums text-success-fg">
                          {item.cloudCollected}
                        </span>
                      </div>
                      <p className="leading-relaxed text-fg-secondary">
                        {item.content}
                      </p>
                      <p className="text-[11px] text-fg-muted">
                        用途：{item.purpose}
                      </p>
                      <p className="text-[11px] text-fg-subtle">
                        位置：{item.storage}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              {/* External Services Checklist */}
              <section aria-label="外部服务直连说明清单" className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-sm font-medium text-fg">
                    外部服务直连说明清单
                  </h2>
                  <span className="text-[11px] font-medium text-success-fg">
                    零广告 / 统计 SDK
                  </span>
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-hidden border-y border-line sm:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-line text-[11px] font-medium text-fg-subtle">
                        <th className="py-2.5 pr-3 font-medium">服务</th>
                        <th className="py-2.5 pr-3 font-medium">触发时机与内容</th>
                        <th className="py-2.5 font-medium">目标与说明</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {EXTERNAL_SERVICE_CHECKLIST.map((item) => (
                        <tr key={item.service} className="align-top">
                          <td className="w-[150px] py-3 pr-3 font-medium text-fg">
                            {item.service}
                          </td>
                          <td className="py-3 pr-3 leading-relaxed text-fg-muted">
                            <div className="text-fg-secondary">{item.trigger}</div>
                            <div className="mt-0.5 text-[11px] text-fg-subtle">
                              发送：{item.dataSent}
                            </div>
                          </td>
                          <td className="w-[190px] py-3 leading-relaxed text-fg-muted">
                            <div className="text-fg-secondary">
                              {item.destination}
                            </div>
                            <div className="mt-0.5 text-[11px] text-fg-subtle">
                              {item.note}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Stacked Rows */}
                <div className="divide-y divide-line border-y border-line sm:hidden">
                  {EXTERNAL_SERVICE_CHECKLIST.map((item) => (
                    <div key={item.service} className="space-y-1 py-3.5 text-xs">
                      <div className="font-medium text-fg">{item.service}</div>
                      <p className="leading-relaxed text-fg-secondary">
                        {item.trigger}
                      </p>
                      <p className="text-[11px] text-fg-muted">
                        发送：{item.dataSent}
                      </p>
                      <p className="text-[11px] text-fg-subtle">
                        去向：{item.destination} · {item.note}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              {renderPolicyFooter()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
