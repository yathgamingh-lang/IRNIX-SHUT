import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
}

function isSafeHref(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderInline(text: string): React.ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[0.85em] text-emerald-700 dark:text-emerald-300"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-zinc-900 dark:text-white">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    const linkMatch = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const [, label, href] = linkMatch;
      if (isSafeHref(href)) {
        return (
          <a
            key={i}
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className="underline decoration-emerald-500/50 text-emerald-600 hover:text-emerald-400 dark:text-emerald-300"
          >
            {label}
          </a>
        );
      }
      return <React.Fragment key={i}>{label}</React.Fragment>;
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

const CodeBlock: React.FC<{ language: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-emerald-500/20 bg-[#050807] text-zinc-100">
      <div className="flex items-center justify-between border-b border-emerald-500/15 bg-[#0a130e] px-3 py-1.5 text-xs text-zinc-400">
        <span className="font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs text-zinc-300 transition-colors hover:bg-emerald-500/15 hover:text-emerald-300"
          aria-label="Copy code snippet"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-emerald-100/90">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(trimmed);
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content }) => {
  const segments = content.split(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g);
  const elements: React.ReactNode[] = [];

  for (let i = 0; i < segments.length; i += 3) {
    const textPart = segments[i];
    if (textPart) {
      const lines = textPart.split('\n');
      let idx = 0;
      while (idx < lines.length) {
        const line = lines[idx];
        const trimmed = line.trim();

        // Detect Markdown Pipe Table
        if (trimmed.startsWith('|') && idx + 1 < lines.length && isTableSeparator(lines[idx + 1])) {
          const headers = parseTableRow(trimmed);
          idx += 2;
          const rows: string[][] = [];
          while (idx < lines.length && lines[idx].trim().startsWith('|')) {
            rows.push(parseTableRow(lines[idx]));
            idx++;
          }
          elements.push(
            <div key={`tbl-${i}-${idx}`} className="my-3 overflow-x-auto rounded-lg border border-emerald-500/20">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-emerald-500/20 bg-emerald-500/10 text-zinc-900 dark:text-emerald-300">
                  <tr>
                    {headers.map((h, hi) => (
                      <th key={hi} className="px-3 py-2 font-semibold">
                        {renderInline(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-500/10">
                  {rows.map((r, ri) => (
                    <tr key={ri} className="hover:bg-emerald-500/5">
                      {headers.map((_, ci) => (
                        <td key={ci} className="px-3 py-2 text-zinc-700 dark:text-zinc-300">
                          {renderInline(r[ci] || '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
          continue;
        }

        if (!trimmed) {
          elements.push(<div key={`sp-${i}-${idx}`} className="h-2" />);
        } else if (trimmed.startsWith('### ')) {
          elements.push(
            <h4 key={`h4-${i}-${idx}`} className="mt-3 mb-1 font-display text-sm font-semibold text-zinc-900 dark:text-emerald-300">
              {renderInline(trimmed.slice(4))}
            </h4>
          );
        } else if (trimmed.startsWith('## ')) {
          elements.push(
            <h3 key={`h3-${i}-${idx}`} className="mt-3 mb-1.5 font-display text-base font-semibold text-zinc-900 dark:text-white">
              {renderInline(trimmed.slice(3))}
            </h3>
          );
        } else if (trimmed.startsWith('# ')) {
          elements.push(
            <h2 key={`h2-${i}-${idx}`} className="mt-3 mb-2 font-display text-lg font-bold text-zinc-900 dark:text-white">
              {renderInline(trimmed.slice(2))}
            </h2>
          );
        } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          elements.push(
            <div key={`li-${i}-${idx}`} className="flex gap-2 pl-1 text-sm leading-relaxed">
              <span className="text-emerald-500">•</span>
              <span className="flex-1">{renderInline(trimmed.slice(2))}</span>
            </div>
          );
        } else {
          elements.push(
            <p key={`p-${i}-${idx}`} className="text-sm leading-relaxed">
              {renderInline(line)}
            </p>
          );
        }
        idx++;
      }
    }

    if (i + 2 < segments.length) {
      const lang = segments[i + 1] || 'text';
      const code = segments[i + 2] || '';
      elements.push(<CodeBlock key={`cb-${i}`} language={lang} code={code.trimEnd()} />);
    }
  }

  return <div className="space-y-0.5 break-words">{elements}</div>;
};
