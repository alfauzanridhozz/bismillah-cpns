import katex from 'katex';
import { Fragment } from 'react';
import { isSafeImageUrl } from '../utils/questionImport';

interface MathToken {
  type: 'text' | 'inline' | 'block';
  value: string;
}

function tokenizeLatex(input: string): MathToken[] {
  const tokens: MathToken[] = [];
  let cursor = 0;
  const regex = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > cursor) {
      tokens.push({ type: 'text', value: input.slice(cursor, match.index) });
    }
    if (match[1] !== undefined) {
      tokens.push({ type: 'block', value: match[1] });
    } else if (match[2] !== undefined) {
      tokens.push({ type: 'inline', value: match[2] });
    }
    cursor = match.index + match[0].length;
  }

  if (cursor < input.length) {
    tokens.push({ type: 'text', value: input.slice(cursor) });
  }
  return tokens;
}

export function MathText({ text, className = '' }: { text: string; className?: string }) {
  if (!text) return null;
  const tokens = tokenizeLatex(text);

  return (
    <span className={`whitespace-pre-line break-words ${className}`}>
      {tokens.map((tok, idx) => {
        if (tok.type === 'text') {
          return <Fragment key={idx}>{tok.value}</Fragment>;
        }
        try {
          const html = katex.renderToString(tok.value, {
            displayMode: tok.type === 'block',
            throwOnError: false,
            trust: false,
            strict: false,
          });
          return (
            <span
              key={idx}
              className={tok.type === 'block' ? 'block my-2 overflow-x-auto' : 'inline-block align-middle mx-0.5'}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } catch {
          return <Fragment key={idx}>{tok.value}</Fragment>;
        }
      })}
    </span>
  );
}

export function QuestionImagePreview({ url, alt = 'Gambar soal' }: { url?: string; alt?: string }) {
  const trimmed = (url ?? '').trim();
  if (!trimmed || !isSafeImageUrl(trimmed)) return null;
  return (
    <div className="my-3">
      <img
        src={trimmed}
        alt={alt}
        referrerPolicy="no-referrer"
        className="max-h-72 rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-white"
      />
    </div>
  );
}
