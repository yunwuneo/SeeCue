"use client";

import { useEffect, useState } from "react";
import {
  ArchiveRestore,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  Globe,
  HardDrive,
  MessagesSquare,
  RotateCcw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  SunMoon,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { Button, IconButton, SegmentedControl, type TabItem } from "@/components/ui";
import {
  ABOUT_INFO,
  APP_VERSION,
  PRIVACY_POLICY,
} from "@/content/about-privacy";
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
  { value: "about", label: "关于 NewMeet" },
  { value: "privacy", label: "隐私政策" },
];

const FEATURE_ICONS: LucideIcon[] = [
  HardDrive,
  Sparkles,
  MessagesSquare,
  SunMoon,
];

const PRIVACY_SECTION_ICONS: Record<string, LucideIcon> = {
  storage: HardDrive,
  network: Globe,
  backup: ArchiveRestore,
  secrets: FileText,
  control: Trash2,
};

export function AboutView({
  initialTab = "about",
  onOpenMobileNav,
  onBack,
  onOpenGuide,
  onReplayTour,
  onOpenSettings,
}: AboutViewProps) {
  const [tab, setTab] = useState<AboutTabKey>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas text-fg">
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line px-4 md:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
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
        <span className="shrink-0 text-xs tabular-nums text-fg-subtle">
          v{APP_VERSION}
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-5 py-7 md:px-8 md:py-9 max-md:pb-8">
          {tab === "about" ? (
            <div className="space-y-8">
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-xl font-medium text-fg">
                    {ABOUT_INFO.name}
                  </h1>
                  <span className="rounded border border-line-strong bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-fg-muted">
                    v{ABOUT_INFO.version}
                  </span>
                </div>
                <p className="text-sm text-fg-secondary">{ABOUT_INFO.subtitle}</p>
                <p className="text-[13px] leading-relaxed text-fg-muted">
                  {ABOUT_INFO.description}
                </p>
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

              <section aria-label="本地数据存储位置" className="space-y-3">
                <h2 className="text-xs font-medium text-fg-secondary">
                  本地数据存储位置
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
                aria-label={ABOUT_INFO.usageBoundary.title}
                className="rounded-lg border border-warning-border bg-warning-bg px-4 py-3.5"
              >
                <div className="flex items-center gap-2 text-warning-fg">
                  <ShieldAlert
                    className="size-4 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <h2 className="text-[13px] font-medium">
                    {ABOUT_INFO.usageBoundary.title}
                  </h2>
                </div>
                <ol className="mt-2.5 space-y-1.5">
                  {ABOUT_INFO.usageBoundary.points.map((point, idx) => (
                    <li
                      key={point}
                      className="flex items-start gap-2 text-[13px] leading-relaxed text-fg-secondary"
                    >
                      <span className="mt-0.5 shrink-0 text-xs font-medium tabular-nums text-warning-fg">
                        {idx + 1}.
                      </span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ol>
              </section>

              <section aria-label="开源许可与知识致谢" className="space-y-3">
                <h2 className="text-xs font-medium text-fg-secondary">
                  开源许可与知识致谢
                </h2>
                <div className="divide-y divide-line border-y border-line">
                  {ABOUT_INFO.openSourceCredits.map((credit) => (
                    <article key={credit.name} className="space-y-2.5 py-3.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-fg">
                            {credit.name}
                          </span>
                          <span className="rounded border border-line-strong bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-fg-muted">
                            {credit.license}
                          </span>
                        </div>
                        <span className="text-[11px] tabular-nums text-fg-subtle">
                          {credit.copyright}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-fg-muted">
                        {credit.summary}
                      </p>
                      <details className="group text-xs text-fg-subtle">
                        <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded py-0.5 transition-colors hover:text-fg-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 max-md:min-h-9 [&::-webkit-details-marker]:hidden">
                          <ChevronRight
                            className="size-3.5 shrink-0 motion-safe:transition-transform group-open:rotate-90"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>查看完整 {credit.license} 原文</span>
                        </summary>
                        <pre className="mt-2.5 max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-line bg-surface/60 p-3 font-mono text-[11px] leading-relaxed text-fg-muted">
                          {credit.licenseText}
                        </pre>
                      </details>
                    </article>
                  ))}
                </div>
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
            </div>
          ) : (
            <div className="space-y-8">
              <section
                aria-label="隐私要点"
                className="rounded-lg border border-info-border bg-info-bg px-4 py-3.5"
              >
                <div className="flex items-center gap-2 text-info-fg">
                  <ShieldCheck className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <h1 className="text-[13px] font-medium">3 句话省流版</h1>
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

              <footer className="border-t border-line pt-4 text-xs tabular-nums text-fg-subtle">
                更新日期：{PRIVACY_POLICY.updatedAt}
              </footer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
