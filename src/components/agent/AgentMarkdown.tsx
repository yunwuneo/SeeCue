"use client";

import { Fragment, useMemo } from "react";
import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/cn";
import { parseSeeCueHref } from "@/lib/agent/links";
import type { AgentActionLinkTarget } from "@/lib/agent/types";
import type { ContactRecord } from "@/types/domain";
import { isSeeCueTargetValid, openExternalUrlSafely } from "./shared";

export interface AgentMarkdownProps {
  content: string;
  contacts: ContactRecord[];
  onNavigate: (target: AgentActionLinkTarget) => void;
  streaming?: boolean;
  className?: string;
}

type BlockNode =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; lines: string[] }
  | { type: "blockquote"; lines: string[] }
  | { type: "code"; lang?: string; code: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "hr" }
  | { type: "table"; headers: string[]; rows: string[][] };

const DANGEROUS_SCHEME_RE = /^(?:javascript|data|vbscript|file):/i;
const INLINE_TOKEN_RE_SOURCE =
  "(\\[[^\\]\\[\\n]+\\]\\([^)\\s]+\\)|`[^`\\n]+`|\\*\\*[^*\\n]+?\\*\\*|__[^_\\n]+?__|~~[^~\\n]+?~~|\\*(?!\\s)[^*\\n]+?(?<!\\s)\\*)";

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(trimmed);
}

function parseBlocks(raw: string): BlockNode[] {
  const text = raw.replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const blocks: BlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim() || undefined;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push({ type: "code", lang, code: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: "heading",
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    // Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const curr = lines[i];
      const currTrim = curr.trim();
      if (
        !currTrim ||
        currTrim.startsWith("```") ||
        /^(?:---+|\*\*\*+|___+)$/.test(currTrim) ||
        /^(#{1,4})\s+/.test(currTrim) ||
        currTrim.startsWith(">") ||
        /^[-*+]\s+/.test(currTrim) ||
        /^\d+\.\s+/.test(currTrim) ||
        (curr.includes("|") &&
          i + 1 < lines.length &&
          isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(curr);
      i += 1;
    }
    blocks.push({ type: "paragraph", lines: paraLines });
  }

  return blocks;
}

function renderInline(
  text: string,
  contacts: ContactRecord[],
  onNavigate: (target: AgentActionLinkTarget) => void,
  keyPrefix: string,
  depth = 0
): React.ReactNode[] {
  if (depth >= 4) {
    return [text];
  }

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let tokenIdx = 0;

  const tokenRe = new RegExp(INLINE_TOKEN_RE_SOURCE, "g");
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${tokenIdx++}`;

    if (token.startsWith("[")) {
      const linkMatch = token.match(/^\[([^\]\[\n]+)\]\(([^)\s]+)\)$/);
      if (linkMatch) {
        const label = linkMatch[1];
        const href = linkMatch[2].trim();

        if (DANGEROUS_SCHEME_RE.test(href)) {
          nodes.push(<span key={key}>{label}</span>);
        } else if (href.toLowerCase().startsWith("seecue://")) {
          const target = parseSeeCueHref(href);
          if (!target || !isSeeCueTargetValid(target, contacts)) {
            nodes.push(
              <span
                key={key}
                title="这个内容已不存在"
                className="text-fg-muted line-through decoration-line-strong"
              >
                {label}
              </span>
            );
          } else {
            nodes.push(
              <button
                key={key}
                type="button"
                onClick={() => onNavigate(target)}
                className="inline cursor-pointer rounded-sm text-left text-accent-fg underline decoration-accent-border decoration-1 underline-offset-[3px] transition-colors hover:decoration-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
              >
                {label}
              </button>
            );
          }
        } else if (/^https?:\/\//i.test(href)) {
          nodes.push(
            <a
              key={key}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternalUrlSafely(href);
              }}
              className="inline items-center rounded-sm text-accent-fg underline decoration-accent-border decoration-1 underline-offset-[3px] transition-colors hover:decoration-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/60"
            >
              <span>{label}</span>
              <ExternalLink
                className="ml-0.5 inline size-3 -translate-y-px"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </a>
          );
        } else {
          nodes.push(<span key={key}>{label}</span>);
        }
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[13px] text-fg-secondary"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(
        <strong key={key} className="font-medium text-fg">
          {renderInline(token.slice(2, -2), contacts, onNavigate, key, depth + 1)}
        </strong>
      );
    } else if (token.startsWith("~~")) {
      nodes.push(
        <del key={key} className="text-fg-muted line-through">
          {renderInline(token.slice(2, -2), contacts, onNavigate, key, depth + 1)}
        </del>
      );
    } else if (token.startsWith("*")) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1), contacts, onNavigate, key, depth + 1)}
        </em>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

const STREAM_CURSOR = (
  <span
    aria-hidden="true"
    className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[3px] rounded-full bg-accent motion-safe:animate-pulse"
  />
);

export function AgentMarkdown({
  content,
  contacts,
  onNavigate,
  streaming = false,
  className,
}: AgentMarkdownProps) {
  const blocks = useMemo(() => parseBlocks(content), [content]);

  if (blocks.length === 0) {
    return streaming ? <div className={className}>{STREAM_CURSOR}</div> : null;
  }

  return (
    <div className={cn("space-y-3 text-[15px] leading-[1.75] text-fg", className)}>
      {blocks.map((block, idx) => {
        const isLast = idx === blocks.length - 1;
        const showCursor = streaming && isLast;
        const key = `b-${idx}`;

        switch (block.type) {
          case "heading":
            return (
              <h3
                key={key}
                className="mb-1.5 mt-5 text-[15px] font-medium leading-[1.55] text-fg first:mt-0"
              >
                {renderInline(block.text, contacts, onNavigate, key)}
                {showCursor && STREAM_CURSOR}
              </h3>
            );

          case "hr":
            return (
              <Fragment key={key}>
                <hr className="my-5 border-line" />
                {showCursor && STREAM_CURSOR}
              </Fragment>
            );

          case "code":
            return (
              <div key={key} className="space-y-1">
                <pre className="overflow-x-auto rounded-xl border border-line bg-surface px-4 py-3 font-mono text-[13px] leading-relaxed text-fg-secondary">
                  <code>{block.code}</code>
                </pre>
                {showCursor && STREAM_CURSOR}
              </div>
            );

          case "blockquote":
            return (
              <blockquote
                key={key}
                className="space-y-1 border-l-2 border-accent-border pl-3.5 text-[14px] leading-[1.65] text-fg-muted"
              >
                {block.lines.map((line, lIdx) => (
                  <p key={lIdx}>
                    {renderInline(line, contacts, onNavigate, `${key}-q-${lIdx}`)}
                    {showCursor && lIdx === block.lines.length - 1 && STREAM_CURSOR}
                  </p>
                ))}
              </blockquote>
            );

          case "ul":
            return (
              <ul
                key={key}
                className="list-disc space-y-1.5 pl-5 marker:text-fg-subtle"
              >
                {block.items.map((item, iIdx) => (
                  <li key={iIdx} className="break-words">
                    {renderInline(item, contacts, onNavigate, `${key}-u-${iIdx}`)}
                    {showCursor && iIdx === block.items.length - 1 && STREAM_CURSOR}
                  </li>
                ))}
              </ul>
            );

          case "ol":
            return (
              <ol
                key={key}
                className="list-decimal space-y-1.5 pl-5 marker:tabular-nums marker:text-fg-subtle"
              >
                {block.items.map((item, iIdx) => (
                  <li key={iIdx} className="break-words">
                    {renderInline(item, contacts, onNavigate, `${key}-o-${iIdx}`)}
                    {showCursor && iIdx === block.items.length - 1 && STREAM_CURSOR}
                  </li>
                ))}
              </ol>
            );

          case "table":
            return (
              <div key={key} className="overflow-x-auto">
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr>
                      {block.headers.map((h, hIdx) => (
                        <th
                          key={hIdx}
                          className="border-b border-line px-2 py-1.5 text-left font-normal text-fg-subtle"
                        >
                          {renderInline(h, contacts, onNavigate, `${key}-th-${hIdx}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {block.headers.map((_, cIdx) => (
                          <td
                            key={cIdx}
                            className="border-b border-line px-2 py-1.5 tabular-nums text-fg-secondary"
                          >
                            {renderInline(
                              row[cIdx] ?? "",
                              contacts,
                              onNavigate,
                              `${key}-td-${rIdx}-${cIdx}`
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {showCursor && STREAM_CURSOR}
              </div>
            );

          case "paragraph":
          default:
            return (
              <p key={key} className="break-words">
                {block.lines.map((line, lIdx) => (
                  <Fragment key={lIdx}>
                    {lIdx > 0 && <br />}
                    {renderInline(line, contacts, onNavigate, `${key}-p-${lIdx}`)}
                  </Fragment>
                ))}
                {showCursor && STREAM_CURSOR}
              </p>
            );
        }
      })}
    </div>
  );
}
