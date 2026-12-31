"use client";

import { useState } from "react";
import { BookmarkPlus, Check, CheckCheck, UserPlus } from "lucide-react";
import type {
  AgentActionLinkTarget,
  AgentArtifact,
  AgentMutationType,
} from "@/lib/agent/types";
import type { ContactRecord } from "@/types/domain";
import { InlineArrowLink, isSeeCueTargetValid } from "../shared";

type MutationArtifact = Extract<AgentArtifact, { kind: "mutation" }>;

function getMutationIcon(type: AgentMutationType) {
  switch (type) {
    case "contact_created":
      return UserPlus;
    case "proposal_resolved":
      return CheckCheck;
    case "lesson_changed":
      return BookmarkPlus;
    default:
      return Check;
  }
}

export interface MutationStripListProps {
  items: MutationArtifact[];
  contacts: ContactRecord[];
  onNavigate: (target: AgentActionLinkTarget) => void;
}

export function MutationStripList({
  items,
  contacts,
  onNavigate,
}: MutationStripListProps) {
  const [expanded, setExpanded] = useState(false);
  if (items.length === 0) return null;

  const visible = expanded ? items : items.slice(0, 3);
  const hiddenCount = items.length - visible.length;

  return (
    <div className="space-y-1">
      {visible.map((item) => {
        const Icon = getMutationIcon(item.mutationType);
        const link = item.link;
        const linkValid = link
          ? isSeeCueTargetValid(link.target, contacts, link.href)
          : false;

        return (
          <div
            key={item.id}
            className="flex min-h-7 flex-wrap items-center gap-1.5 text-xs text-fg-muted"
          >
            <Icon
              className="size-3.5 shrink-0 text-success-fg"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="min-w-0 truncate tabular-nums text-fg-secondary">
              {item.summary}
            </span>
            {link && linkValid && (
              <>
                <span className="text-fg-subtle" aria-hidden="true">
                  ·
                </span>
                <InlineArrowLink
                  label={link.label}
                  href={link.href}
                  target={link.target}
                  onNavigate={onNavigate}
                />
              </>
            )}
          </div>
        );
      })}
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="rounded-sm text-xs text-fg-subtle transition-colors hover:text-fg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
        >
          还有 <span className="tabular-nums">{hiddenCount}</span> 项改动
        </button>
      )}
    </div>
  );
}
