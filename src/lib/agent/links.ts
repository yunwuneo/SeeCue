/**
 * Canonical `seecue://` deep-link builder, parser, sanitizer, and deduplicator.
 * 100% pure TypeScript — ZERO `node:*` imports.
 */

import { newEntityId } from "@/lib/bytes";
import { normalizeSettingsSectionId, type SettingsSectionId } from "@/lib/settings-nav";
import { parseExternalHttpUrl } from "@/lib/external-url";
import type { RuntimeDeploymentMode, SimulationMode } from "@/types/domain";
import type {
  AgentActionLink,
  AgentActionLinkIconKind,
  AgentActionLinkTarget,
  AgentArtifact,
} from "./types";

const DANGEROUS_SCHEME_RE = /^(?:javascript|data|vbscript|file):/i;
const MARKDOWN_LINK_RE = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;

const SAFE_LINK_TOKEN = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_RELATION_TABS = new Set(["profile", "memory", "history"]);
const VALID_SIMULATION_MODES = new Set(["coach", "sandbox", "postmortem"]);
const VALID_ABOUT_TABS = new Set(["about", "privacy", "terms"]);

function normalizeSettingsAlias(raw: string | undefined | null): SettingsSectionId {
  const lower = (raw || "").trim().toLowerCase();
  switch (lower) {
    case "ai":
    case "deepseek":
    case "vision":
      return "ai";
    case "collector":
    case "social":
    case "browser":
      return "collector";
    case "data":
    case "backup":
    case "migration":
      return "data";
    case "advanced":
    case "app":
    case "storage":
      return "advanced";
    default:
      return normalizeSettingsSectionId(lower);
  }
}

export function buildSeeCueHref(target: AgentActionLinkTarget): string {
  switch (target.view) {
    case "agent": {
      if (target.conversationId) {
        return `seecue://agent/${encodeURIComponent(target.conversationId)}`;
      }
      return "seecue://agent";
    }
    case "cue": {
      if (target.cueMode) {
        return `seecue://cue?mode=${encodeURIComponent(target.cueMode)}`;
      }
      return "seecue://cue";
    }
    case "self":
      return "seecue://self";
    case "contact": {
      const encodedContactId = encodeURIComponent(target.contactId);
      let path = `seecue://contact/${encodedContactId}`;
      const params = new URLSearchParams();

      if (target.simulationId) {
        path += `/sim/${encodeURIComponent(target.simulationId)}`;
      } else if (target.relationTab && VALID_RELATION_TABS.has(target.relationTab)) {
        path += `/${target.relationTab}`;
      }

      if (target.openRelationDrawer && !target.relationTab) {
        params.set("drawer", "1");
      }
      if (target.openProposals) {
        params.set("proposals", "1");
      }
      if (target.cueMode) {
        params.set("mode", target.cueMode);
      }
      if (target.openSocialCollector) {
        params.set("collector", "1");
      }

      const qs = params.toString();
      return qs ? `${path}?${qs}` : path;
    }
    case "settings": {
      const section = normalizeSettingsAlias(target.settingsSection);
      return `seecue://settings/${section}`;
    }
    case "guide": {
      if (target.guideSection) {
        return `seecue://guide/${encodeURIComponent(target.guideSection)}`;
      }
      return "seecue://guide";
    }
    case "about": {
      if (target.aboutTab && VALID_ABOUT_TABS.has(target.aboutTab)) {
        return `seecue://about/${target.aboutTab}`;
      }
      return "seecue://about";
    }
  }
}

export function parseSeeCueHref(href: string): AgentActionLinkTarget | null {
  if (typeof href !== "string" || href.length > 1024 || !/^seecue:\/\/[a-z]+(?:[/?]|$)/i.test(href) ||
      /[\s\u0000-\u001f\u007f-\u009f\\#]/u.test(href)) return null;

  let url: URL;
  let segments: string[];
  try {
    url = new URL(href);
    if (url.protocol !== "seecue:" || url.username || url.password || url.port) return null;
    const path = href.match(/^seecue:\/\/[a-z]+([^?]*)/i)?.[1] ?? "";
    segments = path && path !== "/" ? path.slice(1).replace(/\/$/, "").split("/").map(decodeURIComponent) : [];
    if (segments.some((segment) => !SAFE_LINK_TOKEN.test(segment))) return null;
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  const allowedParams = new Map<string, string[]>([
    ["agent", ["id"]], ["ask", ["id"]], ["cue", ["mode"]],
    ["contact", ["id", "drawer", "tab", "sim", "proposals", "mode", "collector"]],
    ["settings", ["section"]], ["guide", ["section"]], ["about", ["tab"]], ["self", []],
  ]).get(host);
  if (!allowedParams || segments.length > (host === "contact" ? 3 : host === "self" ? 0 : 1)) return null;
  const seenParams = new Set<string>();
  for (const [key, value] of url.searchParams) {
    if (!allowedParams.includes(key) || seenParams.has(key) || !SAFE_LINK_TOKEN.test(value)) return null;
    seenParams.add(key);
  }

  if (host === "agent" || host === "ask") {
    const conversationId = segments[0] || url.searchParams.get("id") || undefined;
    return {
      view: "agent",
      ...(conversationId ? { conversationId } : {}),
    };
  }

  if (host === "cue") {
    const modeRaw = (url.searchParams.get("mode") || segments[0] || "").toLowerCase();
    const cueMode =
      modeRaw === "coach" || modeRaw === "sandbox" ? modeRaw : undefined;
    if (modeRaw && !cueMode) return null;
    return {
      view: "cue",
      ...(cueMode ? { cueMode } : {}),
    };
  }

  if (host === "self") {
    return { view: "self" };
  }

  if (host === "contact") {
    const contactId = segments[0] || url.searchParams.get("id") || "";
    if (!contactId) return null;

    if ((segments[1] === "sim" && !segments[2]) ||
        (segments[1] && segments[1] !== "sim" &&
          (!VALID_RELATION_TABS.has(segments[1]) || segments.length > 2))) return null;
    if (url.searchParams.has("tab") && !VALID_RELATION_TABS.has(url.searchParams.get("tab")!)) return null;
    if (url.searchParams.has("mode") && !VALID_SIMULATION_MODES.has(url.searchParams.get("mode")!)) return null;
    for (const flag of ["drawer", "proposals", "collector"]) {
      if (url.searchParams.has(flag) && !/^(?:0|1|true|false)$/.test(url.searchParams.get(flag)!)) return null;
    }
    let relationTab: "profile" | "memory" | "history" | undefined;
    let simulationId: string | undefined;
    let openRelationDrawer = url.searchParams.get("drawer") === "1";

    const seg1 = segments[1]?.toLowerCase();
    if (seg1 === "sim" && segments[2]) {
      simulationId = segments[2];
      if (openRelationDrawer) {
        relationTab = "history";
      }
    } else if (seg1 && VALID_RELATION_TABS.has(seg1)) {
      relationTab = seg1 as "profile" | "memory" | "history";
      openRelationDrawer = true;
    }

    const tabParam = (url.searchParams.get("tab") || "").toLowerCase();
    if (!relationTab && VALID_RELATION_TABS.has(tabParam)) {
      relationTab = tabParam as "profile" | "memory" | "history";
      openRelationDrawer = true;
    }

    const simParam = url.searchParams.get("sim")?.trim();
    if (!simulationId && simParam) {
      simulationId = simParam;
    }

    const proposalsRaw = (url.searchParams.get("proposals") || "").toLowerCase();
    const openProposals =
      proposalsRaw === "1" || proposalsRaw === "true" || undefined;

    const modeParam = (url.searchParams.get("mode") || "").toLowerCase();
    const cueMode = VALID_SIMULATION_MODES.has(modeParam)
      ? (modeParam as SimulationMode)
      : undefined;

    const collectorRaw = (url.searchParams.get("collector") || "").toLowerCase();
    const openSocialCollector =
      collectorRaw === "1" || collectorRaw === "true" || undefined;

    return {
      view: "contact",
      contactId,
      ...(openRelationDrawer ? { openRelationDrawer: true } : {}),
      ...(relationTab ? { relationTab } : {}),
      ...(simulationId ? { simulationId } : {}),
      ...(openProposals ? { openProposals: true } : {}),
      ...(cueMode ? { cueMode } : {}),
      ...(openSocialCollector ? { openSocialCollector: true } : {}),
    };
  }

  if (host === "settings") {
    const rawSection = segments[0] || url.searchParams.get("section") || "ai";
    if (!/^(?:ai|deepseek|vision|collector|social|browser|data|backup|migration|advanced|app|storage)$/i.test(rawSection)) return null;
    const settingsSection = normalizeSettingsAlias(rawSection);
    return {
      view: "settings",
      settingsSection,
    };
  }

  if (host === "guide") {
    const guideSection =
      segments[0] || url.searchParams.get("section") || undefined;
    return {
      view: "guide",
      ...(guideSection ? { guideSection } : {}),
    };
  }

  if (host === "about") {
    const tabRaw = (segments[0] || url.searchParams.get("tab") || "").toLowerCase();
    const aboutTab = VALID_ABOUT_TABS.has(tabRaw)
      ? (tabRaw as "about" | "privacy" | "terms")
      : undefined;
    if (tabRaw && !aboutTab) return null;
    return {
      view: "about",
      ...(aboutTab ? { aboutTab } : {}),
    };
  }

  return null;
}

export function isPublicWebActionTargetSupported(target: AgentActionLinkTarget): boolean {
  return !(target.view === "settings" && target.settingsSection === "collector") &&
    !(target.view === "contact" && target.openSocialCollector);
}

export function parseSeecueLink(
  href: string,
  deploymentMode?: RuntimeDeploymentMode
): AgentActionLinkTarget | null {
  const target = parseSeeCueHref(href);
  if (target && deploymentMode === "public-web" && !isPublicWebActionTargetSupported(target)) return null;
  return target;
}

function defaultIconKindForTarget(
  target: AgentActionLinkTarget
): AgentActionLinkIconKind {
  switch (target.view) {
    case "self":
      return "self";
    case "cue":
    case "agent":
      return "cue";
    case "guide":
      return "guide";
    case "about":
      return "about";
    case "settings": {
      const section = target.settingsSection ?? "ai";
      if (section === "collector") return "settings_collector";
      if (section === "data") return "settings_data";
      if (section === "advanced") return "settings_advanced";
      return "settings_ai";
    }
    case "contact": {
      if (target.relationTab === "profile") return "profile";
      if (target.relationTab === "memory") return "memory";
      if (target.relationTab === "history") return "history";
      return "contact";
    }
  }
}

export function createActionLink(params: {
  id?: string;
  label: string;
  target: AgentActionLinkTarget;
  iconKind?: AgentActionLinkIconKind;
  contactId?: string;
  contactNickname?: string;
}): AgentActionLink {
  const contactId =
    params.contactId ??
    (params.target.view === "contact" ? params.target.contactId : undefined);
  return {
    id: params.id || newEntityId("lnk"),
    label: params.label.trim() || "查看详情",
    href: buildSeeCueHref(params.target),
    iconKind: params.iconKind ?? defaultIconKindForTarget(params.target),
    ...(contactId ? { contactId } : {}),
    ...(params.contactNickname
      ? { contactNickname: params.contactNickname }
      : {}),
    target: params.target,
  };
}

export interface LinkValidationWhitelist {
  deploymentMode?: RuntimeDeploymentMode;
  validContactIds: Set<string>;
  validSimulationIds: Set<string>;
  deletedContactIds: Set<string>;
}

export function isActionLinkValid(
  link: AgentActionLink,
  whitelist: LinkValidationWhitelist
): boolean {
  if (whitelist.deploymentMode === "public-web" && !isPublicWebActionTargetSupported(link.target)) return false;
  if (link.contactId && whitelist.deletedContactIds.has(link.contactId)) {
    return false;
  }
  if (link.target.view === "contact") {
    const cid = link.target.contactId;
    if (whitelist.deletedContactIds.has(cid)) return false;
    if (!whitelist.validContactIds.has(cid)) return false;
    if (
      link.target.simulationId &&
      !whitelist.validSimulationIds.has(link.target.simulationId)
    ) {
      return false;
    }
  }
  return true;
}

export function sanitizeMarkdownAndResolveLinks(
  markdown: string,
  whitelist: LinkValidationWhitelist
): {
  sanitizedMarkdown: string;
  extractedLinks: AgentActionLink[];
} {
  const extractedLinks: AgentActionLink[] = [];
  const seenHrefs = new Set<string>();

  const sanitizedMarkdown = markdown.replace(
    MARKDOWN_LINK_RE,
    (fullMatch, rawLabel: string, rawHref: string) => {
      const label = rawLabel.trim();
      const href = rawHref.trim();

      if (DANGEROUS_SCHEME_RE.test(href)) {
        return label;
      }

      if (href.toLowerCase().startsWith("seecue://")) {
        const target = parseSeecueLink(href, whitelist.deploymentMode);
        if (!target) {
          return label;
        }
        if (target.view === "contact") {
          if (
            whitelist.deletedContactIds.has(target.contactId) ||
            !whitelist.validContactIds.has(target.contactId)
          ) {
            return label;
          }
          if (
            target.simulationId &&
            !whitelist.validSimulationIds.has(target.simulationId)
          ) {
            return label;
          }
        }

        const canonicalHref = buildSeeCueHref(target);
        if (!seenHrefs.has(canonicalHref)) {
          seenHrefs.add(canonicalHref);
          extractedLinks.push(
            createActionLink({
              label,
              target,
            })
          );
        }
        return `[${label}](${canonicalHref})`;
      }

      // Allow standard http/https links and relative anchors; strip unknown schemes
      if (
        parseExternalHttpUrl(href) ||
        href.startsWith("#") ||
        (href.startsWith("/") && !href.startsWith("//") && !href.includes("\\"))
      ) {
        return fullMatch;
      }

      return label;
    }
  );

  return { sanitizedMarkdown, extractedLinks };
}

export function dedupeActionLinks(
  links: AgentActionLink[],
  artifacts: AgentArtifact[],
  deletedContactIds?: Set<string>,
  maxCount = 3
): AgentActionLink[] {
  const artifactHrefs = new Set<string>();
  for (const artifact of artifacts) {
    if ("link" in artifact && artifact.link?.href) {
      artifactHrefs.add(artifact.link.href);
    }
  }

  const out: AgentActionLink[] = [];
  const seen = new Set<string>();

  for (const link of links) {
    if (!link?.href) continue;
    if (
      deletedContactIds &&
      ((link.contactId && deletedContactIds.has(link.contactId)) ||
        (link.target.view === "contact" &&
          deletedContactIds.has(link.target.contactId)))
    ) {
      continue;
    }
    if (artifactHrefs.has(link.href)) continue;
    if (seen.has(link.href)) continue;
    seen.add(link.href);
    out.push(link);
    if (out.length >= maxCount) break;
  }

  return out;
}
