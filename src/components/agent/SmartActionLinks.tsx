"use client";

import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";
import type { AgentActionLink, AgentActionLinkTarget } from "@/lib/agent/types";
import type { ContactRecord } from "@/types/domain";
import {
  getContactAvatarTone,
  getContactInitial,
} from "@/components/workbench/types";
import { getActionLinkIcon, resolveAgentLinkTarget } from "./shared";

export interface SmartActionLinksProps {
  links: AgentActionLink[];
  contacts: ContactRecord[];
  onNavigate: (target: AgentActionLinkTarget) => void;
}

export function SmartActionLinks({
  links,
  contacts,
  onNavigate,
}: SmartActionLinksProps) {
  const validLinks = links
    .flatMap((link) => {
      const target = resolveAgentLinkTarget(link?.target, contacts, link?.href);
      return target ? [{ link, target }] : [];
    })
    .slice(0, 3);

  if (validLinks.length === 0) return null;

  return (
    <div className="mt-1 flex flex-wrap gap-1.5">
      {validLinks.map(({ link, target }) => {
        const isContactTarget =
          link.iconKind === "contact" &&
          Boolean(link.contactId && link.contactNickname);
        const ModuleIcon = getActionLinkIcon(link.iconKind);

        return (
          <button
            key={link.id}
            type="button"
            onClick={() => onNavigate(target)}
            className="group inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border border-line pl-2.5 pr-2 text-xs text-fg-secondary transition-colors hover:border-accent-border hover:bg-accent-soft hover:text-accent-fg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 max-md:h-9"
          >
            {isContactTarget && link.contactId && link.contactNickname ? (
              <span
                className={cn(
                  "flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-medium leading-none",
                  getContactAvatarTone(link.contactId)
                )}
                aria-hidden="true"
              >
                {getContactInitial(link.contactNickname)}
              </span>
            ) : (
              <ModuleIcon
                className="size-3.5 shrink-0 text-fg-subtle group-hover:text-accent-fg"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}
            <span className="truncate">{link.label}</span>
            <ArrowRight
              className="size-3.5 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent-fg"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>
        );
      })}
    </div>
  );
}
