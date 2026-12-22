"use client";

import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";

const KEYWORDS = new Set([
  "const", "let", "var", "function", "return", "if", "else", "for", "while",
  "switch", "case", "break", "continue", "import", "from", "export", "default",
  "async", "await", "try", "catch", "finally", "throw", "new", "class",
  "extends", "implements", "interface", "type", "enum", "true", "false",
  "null", "undefined", "void", "typeof", "instanceof", "in", "of", "def",
  "elif", "None", "True", "False", "lambda", "with", "as", "pass", "yield",
  "SELECT", "FROM", "WHERE", "INSERT", "UPDATE", "DELETE", "CREATE", "TABLE",
  "pub", "fn", "mut", "struct", "impl", "match", "use", "mod", "package",
  "func", "go", "defer", "chan",
]);

const TOKEN_RE =
  /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|`[^`]*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

function highlightCodeLine(line: string, lineIndex: number): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;

  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null = TOKEN_RE.exec(line);
  while (match !== null) {
    if (match.index > cursor) {
      nodes.push(line.slice(cursor, match.index));
    }
    const token = match[0];
    const key = `${lineIndex}-${match.index}`;

    if (token.startsWith("//") || token.startsWith("/*") || (token.startsWith("#") && !token.startsWith("#!"))) {
      nodes.push(
        <span key={key} className="text-[#8F8F8B] italic">
          {token}
        </span>,
      );
    } else if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) {
      nodes.push(
        <span key={key} className="text-[#4A4A4F]">
          {token}
        </span>,
      );
    } else if (/^\d/.test(token)) {
      nodes.push(
        <span key={key} className="text-[#2B2B2F] font-medium">
          {token}
        </span>,
      );
    } else if (KEYWORDS.has(token)) {
      nodes.push(
        <span key={key} className="text-[#0B0B0C] font-semibold">
          {token}
        </span>,
      );
    } else {
      nodes.push(token);
    }

    cursor = match.index + token.length;
    match = TOKEN_RE.exec(line);
  }

  if (cursor < line.length) {
    nodes.push(line.slice(cursor));
  }
  return nodes;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  const lines = code.replace(/\n$/, "").split("\n");

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-[#E5E5E2] bg-[#F7F7F5]">
      <div className="flex items-center justify-between border-b border-[#E5E5E2] bg-[#EFEFED] px-3.5 py-2">
        <span className="font-mono text-[0.7rem] tracking-wide text-[#6C6C72]">
          {language || "text"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code"
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[0.7rem] text-[#6C6C72] transition-colors hover:bg-black/[0.06] hover:text-[#0B0B0C]"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-[#0B0B0C]" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="assistant-scroll overflow-x-auto p-3.5 font-mono text-[0.8rem] leading-6 text-[#2B2B2F]">
        <code>
          {lines.map((line, idx) => (
            <div key={idx} className="min-h-[1.5rem]">
              {highlightCodeLine(line, idx)}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
}

const INLINE_RE =
  /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|~~[^~]+~~|\[[^\]]+\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]+))/g;

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;

  INLINE_RE.lastIndex = 0;
  let match: RegExpExecArray | null = INLINE_RE.exec(text);
  while (match !== null) {
    if (match.index > cursor) {
      nodes.push(text.slice(cursor, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${match.index}`;

    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded-md border border-[#E5E5E2] bg-[#F7F7F5] px-1.5 py-0.5 font-mono text-[0.84em] text-[#0B0B0C]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#0B0B0C]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={key} className="italic text-[#2B2B2F]">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      nodes.push(
        <del key={key} className="text-[#6C6C72] line-through">
          {token.slice(2, -2)}
        </del>,
      );
    } else if (token.startsWith("[")) {
      const labelEnd = token.indexOf("](");
      const label = token.slice(1, labelEnd);
      const href = match[2] ?? "";
      if (isSafeHttpUrl(href)) {
        nodes.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className="text-[#0B0B0C] underline decoration-[#0B0B0C]/35 underline-offset-2 transition-colors hover:decoration-[#0B0B0C]"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else if (isSafeHttpUrl(token)) {
      const cleaned = token.replace(/[.,;:!?]+$/, "");
      const trailing = token.slice(cleaned.length);
      nodes.push(
        <a
          key={key}
          href={cleaned}
          target="_blank"
          rel="noreferrer noopener"
          className="break-all text-[#0B0B0C] underline decoration-[#0B0B0C]/35 underline-offset-2 transition-colors hover:decoration-[#0B0B0C]"
        >
          {cleaned}
        </a>,
      );
      if (trailing) nodes.push(trailing);
    } else {
      nodes.push(token);
    }

    cursor = match.index + token.length;
    match = INLINE_RE.exec(text);
  }

  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}

interface Block {
  type: "code" | "heading" | "ul" | "ol" | "quote" | "hr" | "paragraph";
  text: string;
  language?: string;
  level?: number;
  items?: string[];
}

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const language = trimmed.slice(3).trim();
      const buffer: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        buffer.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: "code", language, text: buffer.join("\n") });
      continue;
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push({ type: "hr", text: "" });
      i += 1;
      continue;
    }

    const heading = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      blocks.push({
        type: "heading",
        level: heading[1].length,
        text: heading[2],
      });
      i += 1;
      continue;
    }

    if (trimmed.startsWith("> ")) {
      const buffer: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("> ")) {
        buffer.push(lines[i].trim().slice(2));
        i += 1;
      }
      blocks.push({ type: "quote", text: buffer.join("\n") });
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ul", text: "", items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ol", text: "", items });
      continue;
    }

    const paragraph: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !lines[i].trim().startsWith("> ") &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^[-*_]{3,}$/.test(lines[i].trim())
    ) {
      paragraph.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: "paragraph", text: paragraph.join("\n") });
  }

  return blocks;
}

/**
 * Safe, dependency-free markdown renderer with syntax-highlighted code blocks,
 * copy controls, and safe external links.
 */
export default function MarkdownContent({
  content,
  streaming = false,
}: {
  content: string;
  streaming?: boolean;
}) {
  const blocks = parseBlocks(content);

  return (
    <div className="space-y-2.5 text-[0.9375rem] leading-[1.68] text-[#2B2B2F]">
      {blocks.map((block, index) => {
        const isLast = index === blocks.length - 1;
        const caret =
          streaming && isLast ? (
            <span
              aria-hidden="true"
              className="ml-1 inline-block h-[1.05em] w-[2px] translate-y-[2px] animate-pulse rounded-full bg-[#0B0B0C]"
            />
          ) : null;

        switch (block.type) {
          case "code":
            return (
              <CodeBlock
                key={index}
                language={block.language ?? ""}
                code={block.text}
              />
            );
          case "heading":
            if (block.level === 1) {
              return (
                <h2
                  key={index}
                  className="pt-2 text-[1.18rem] font-semibold tracking-[-0.02em] text-[#0B0B0C]"
                >
                  {renderInline(block.text, `h1-${index}`)}
                  {caret}
                </h2>
              );
            }
            if (block.level === 2) {
              return (
                <h3
                  key={index}
                  className="pt-1.5 text-[1.05rem] font-semibold tracking-[-0.015em] text-[#0B0B0C]"
                >
                  {renderInline(block.text, `h2-${index}`)}
                  {caret}
                </h3>
              );
            }
            return (
              <h4
                key={index}
                className="pt-1 text-[0.96rem] font-medium text-[#0B0B0C]"
              >
                {renderInline(block.text, `h3-${index}`)}
                {caret}
              </h4>
            );
          case "quote":
            return (
              <blockquote
                key={index}
                className="border-l-2 border-[#0B0B0C]/30 pl-3.5 text-[#6C6C72]"
              >
                {renderInline(block.text, `q-${index}`)}
                {caret}
              </blockquote>
            );
          case "ul":
            return (
              <ul key={index} className="list-disc space-y-1.5 pl-5 marker:text-[#6C6C72]">
                {(block.items ?? []).map((item, itemIdx) => (
                  <li key={itemIdx} className="pl-0.5">
                    {renderInline(item, `ul-${index}-${itemIdx}`)}
                    {itemIdx === (block.items?.length ?? 1) - 1 ? caret : null}
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={index} className="list-decimal space-y-1.5 pl-5 marker:text-[#6C6C72]">
                {(block.items ?? []).map((item, itemIdx) => (
                  <li key={itemIdx} className="pl-0.5">
                    {renderInline(item, `ol-${index}-${itemIdx}`)}
                    {itemIdx === (block.items?.length ?? 1) - 1 ? caret : null}
                  </li>
                ))}
              </ol>
            );
          case "hr":
            return <hr key={index} className="my-4 border-[#E5E5E2]" />;
          case "paragraph":
          default:
            return (
              <p key={index} className="whitespace-pre-wrap break-words">
                {renderInline(block.text, `p-${index}`)}
                {caret}
              </p>
            );
        }
      })}
    </div>
  );
}
