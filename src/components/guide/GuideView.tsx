"use client";

import { isPublicWebRuntime } from "@/lib/api-client";
import { PublicWebMigrationLinks } from "@/components/PublicWebMigrationLinks";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronLeft, RotateCcw } from "lucide-react";
import { GuideDiagram } from "@/components/guide/GuideDiagrams";
import { Button, IconButton } from "@/components/ui";
import {
  GUIDE_GROUPS,
  USER_GUIDE_META,
  USER_GUIDE_SECTIONS,
  type GuideActionLink,
} from "@/content/user-guide";
import { formatVersionCompact } from "@/lib/app-version";
import { cn } from "@/lib/cn";

export interface GuideViewProps {
  initialSectionId?: string | null;
  onOpenMobileNav?: () => void;
  onBack?: () => void;
  onReplayTour: () => void;
  onNavigateAction: (action: GuideActionLink) => void;
}

export function GuideView({
  initialSectionId = null,
  onOpenMobileNav,
  onBack,
  onReplayTour,
  onNavigateAction,
}: GuideViewProps) {
  const publicWeb = isPublicWebRuntime();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const [activeId, setActiveId] = useState<string>(
    initialSectionId || USER_GUIDE_SECTIONS[0]?.id || ""
  );

  const getScrollBehavior = (): ScrollBehavior =>
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";

  const scrollToSection = (sectionId: string, behavior?: ScrollBehavior) => {
    const el = sectionRefs.current[sectionId];
    if (!el) return;
    setActiveId(sectionId);
    el.scrollIntoView({ behavior: behavior ?? getScrollBehavior(), block: "start" });
  };

  useEffect(() => {
    if (!initialSectionId) return;
    const exists = USER_GUIDE_SECTIONS.some((s) => s.id === initialSectionId);
    if (!exists) return;
    setActiveId(initialSectionId);
    const frame = window.requestAnimationFrame(() => {
      sectionRefs.current[initialSectionId]?.scrollIntoView({
        behavior: getScrollBehavior(),
        block: "start",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialSectionId]);

  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;

    const visibleRatios = new Map<string, number>();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.guideSectionId;
          if (!id) continue;
          if (entry.isIntersecting) {
            visibleRatios.set(id, entry.intersectionRatio);
          } else {
            visibleRatios.delete(id);
          }
        }
        if (visibleRatios.size === 0) return;

        // Pick the earliest visible section in document order for predictable outline tracking
        const firstVisible = USER_GUIDE_SECTIONS.find((section) =>
          visibleRatios.has(section.id)
        );
        if (firstVisible) {
          setActiveId(firstVisible.id);
        }
      },
      {
        root,
        rootMargin: "-10% 0px -65% 0px",
        threshold: [0, 0.25, 0.5],
      }
    );

    for (const section of USER_GUIDE_SECTIONS) {
      const node = sectionRefs.current[section.id];
      if (node) {
        observer.observe(node);
      }
    }

    return () => observer.disconnect();
  }, []);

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
          <h1 className="truncate text-sm font-medium text-fg">使用文档</h1>
          <span className="hidden text-[11px] tabular-nums text-fg-subtle sm:inline">
            {formatVersionCompact(USER_GUIDE_META.version, USER_GUIDE_META.build)} · {USER_GUIDE_META.updatedAt}
          </span>
        </div>

        <Button
          variant="subtle"
          size="sm"
          icon={RotateCcw}
          onClick={onReplayTour}
        >
          <span className="hidden sm:inline">重新播放新手引导</span>
          <span className="sm:hidden">重播引导</span>
        </Button>
      </header>

      {/* Mobile horizontal anchor bar */}
      <nav
        aria-label="文档章节"
        className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line px-3 py-2 lg:hidden"
      >
        {USER_GUIDE_SECTIONS.map((section) => {
          const isActive = activeId === section.id;
          return (
            <button
              key={section.id}
              type="button"
              aria-current={isActive ? "location" : undefined}
              onClick={() => scrollToSection(section.id)}
              className={cn(
                "shrink-0 rounded-md px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent",
                isActive
                  ? "bg-hover font-medium text-fg"
                  : "text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
              )}
            >
              {section.navLabel}
            </button>
          );
        })}
      </nav>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop left outline */}
        <aside
          aria-label="文档目录"
          className="hidden w-52 shrink-0 flex-col overflow-y-auto border-r border-line px-3 py-5 lg:flex"
        >
          <div className="space-y-5">
            {GUIDE_GROUPS.map((group) => {
              const items = USER_GUIDE_SECTIONS.filter(
                (section) => section.group === group.key
              );
              if (items.length === 0) return null;
              return (
                <div key={group.key}>
                  <div className="mb-1.5 px-2.5 text-[11px] font-medium text-fg-subtle">
                    {group.label}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((section) => {
                      const isActive = activeId === section.id;
                      return (
                        <button
                          key={section.id}
                          type="button"
                          aria-current={isActive ? "location" : undefined}
                          onClick={() => scrollToSection(section.id)}
                          className={cn(
                            "relative flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent",
                            isActive
                              ? "bg-hover font-medium text-fg"
                              : "text-fg-muted hover:bg-hover-subtle hover:text-fg-secondary"
                          )}
                        >
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent"
                            />
                          )}
                          <span className="truncate">{section.navLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right reading pane */}
        <div
          ref={scrollContainerRef}
          className="min-h-0 flex-1 overflow-y-auto motion-safe:scroll-smooth"
        >
          <div className="mx-auto w-full max-w-3xl space-y-12 px-5 py-6 pb-16 md:py-8 lg:px-10">
            {USER_GUIDE_SECTIONS.map((section, idx) => (
              <section
                key={section.id}
                id={`guide-${section.id}`}
                data-guide-section-id={section.id}
                ref={(node) => {
                  sectionRefs.current[section.id] = node;
                }}
                className="scroll-mt-6 border-b border-line pb-10 last:border-b-0 last:pb-0"
              >
                <div className="space-y-2">
                  {!publicWeb && (
                    <div className="text-[11px] font-medium tabular-nums text-accent-fg">
                      {String(idx + 1).padStart(2, "0")}
                    </div>
                  )}
                  <h2 className="text-lg font-medium text-fg">{section.title}</h2>
                  <p className="text-[13px] leading-relaxed text-fg-muted">
                    {section.summary}
                  </p>
                </div>

                {publicWeb && section.id === "public-web" && <div className="mt-3"><PublicWebMigrationLinks /></div>}

                {section.diagramId && (
                  <figure className="mt-5 rounded-lg border border-line bg-surface/50 p-4 md:p-5">
                    <div className="overflow-x-auto">
                      <div className="min-w-[480px]">
                        <GuideDiagram id={section.diagramId} />
                      </div>
                    </div>
                    {section.diagramCaption && (
                      <figcaption className="mt-3 text-center text-[11px] text-fg-subtle">
                        {section.diagramCaption}
                      </figcaption>
                    )}
                  </figure>
                )}

                {section.steps && section.steps.length > 0 && (
                  <ol className="mt-5 divide-y divide-line border-t border-line">
                    {section.steps.map((step, stepIdx) => (
                      <li key={step.title} className="flex gap-3.5 py-4">
                        <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-line-strong text-[11px] font-medium tabular-nums text-fg-muted">
                          {stepIdx + 1}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <h3 className="text-[13px] font-medium text-fg">
                            {step.title}
                          </h3>
                          <p className="text-[13px] leading-relaxed text-fg-secondary">
                            {step.detail}
                          </p>
                          {step.tip && (
                            <p className="border-l-2 border-accent pl-3 text-xs leading-relaxed text-fg-muted">
                              {step.tip}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}

                {section.tips && section.tips.length > 0 && (
                  <ul className="mt-4 space-y-1.5 rounded-md border border-line bg-surface/50 px-4 py-3">
                    {section.tips.map((tip) => (
                      <li
                        key={tip}
                        className="flex items-start gap-2 text-xs leading-relaxed text-fg-muted"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-2 size-1 shrink-0 rounded-full bg-fg-subtle"
                        />
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {section.faqs && section.faqs.length > 0 && (
                  <dl className="mt-5 divide-y divide-line border-y border-line">
                    {section.faqs.map((faq) => (
                      <div key={faq.question} className="space-y-1.5 py-4">
                        <dt className="text-[13px] font-medium text-fg">
                          {faq.question}
                        </dt>
                        <dd className="text-[13px] leading-relaxed text-fg-muted">
                          {faq.answer}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}

                {section.action && (
                  <div className="mt-5">
                    <Button
                      variant="subtle"
                      size="sm"
                      icon={ArrowRight}
                      onClick={() => onNavigateAction(section.action!)}
                    >
                      {section.action.label}
                    </Button>
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
