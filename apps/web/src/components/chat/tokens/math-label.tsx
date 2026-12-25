import { citedTextInAddress, LINK_RE, markdownParts } from '@fairuz/contracts';
import katex from 'katex';
import { Fragment, useMemo } from 'react';

// From the private use area, so no text holds them.
const FORMULA = '\uE000';
const CODE = '\uE001';

/** A Markdown text on one line, as words and formulas in turn. */
export function mathParts(text: string): ({ words: string } | { tex: string })[] {
  const codes: string[] = [];
  const withCode = (part: string, asRead = (raw: string) => raw) =>
    part.replace(/\uE001(\d+)\uE001/g, (_match, i: string) => asRead(codes[Number(i)] ?? ''));
  // A code or a formula can have shorter code in it, which has its mark already.
  const codeMark = (raw: string) => `${CODE}${codes.push(withCode(raw).trim()) - 1}${CODE}`;
  // A `>` alone on its line is one of a quote if the next line has one too; else it can be code.
  const unquoted = citedTextInAddress(text).replace(/^[ \t]*>(?:[ \t]+|$(?=\n[ \t]*>))/gm, '');
  // Before all is on one line: a fence starts one, also when the text is cut off before its end.
  const oneLine = markdownParts(unquoted)
    .map((part) => (part.kind === 'code' ? codeMark(part.raw.replace(/\s+/g, ' ')) : part.raw))
    .join('')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  const formulas: string[] = [];
  const marked = markdownParts(oneLine)
    .map((part) => {
      if (part.kind === 'text') return part.raw;
      if (part.kind === 'code') return codeMark(part.raw);
      return `${FORMULA}${formulas.push(withCode(part.tex)) - 1}${FORMULA}`;
    })
    .join('');
  // Links are their words, and a page is one without its brackets.
  const words = marked.replace(LINK_RE, '$1').replace(/(?<!\\)\[(p\.\s*\d+)\]/gi, '$1');
  return words.split(FORMULA).map((part, i) =>
    // Every other part is a formula.
    i % 2 === 1
      ? { tex: formulas[Number(part)] ?? '' }
      : {
          words: withCode(
            part.replace(/\\([ -/:-@[-`{-~])|[*`]+/g, (_match, written?: string) => written ?? ''),
            // Code is as it is written.
            (raw) => raw.replace(/^(?:`+|~{3,})|(?:`+|~{3,})$/g, '').trim(),
          ),
        },
  );
}

/** Null for a formula that cannot be drawn: some mistakes KaTeX throws whatever it is told. */
function drawFormula(tex: string): string | null {
  try {
    return katex.renderToString(tex, {
      displayMode: false,
      output: 'html',
      throwOnError: false,
      strict: false,
    });
  } catch {
    return null;
  }
}

/** A short Markdown text as a name, on one line: its formulas drawn, its other marks dropped. */
export function MathLabel({ text }: { text: string }) {
  const parts = useMemo(
    () =>
      mathParts(text).map((part) =>
        'tex' in part ? { tex: part.tex, html: drawFormula(part.tex) } : part,
      ),
    [text],
  );
  return parts.map((part, i) =>
    'words' in part ? (
      <Fragment key={i}>{part.words}</Fragment>
    ) : part.html === null ? (
      // Not `code`, which has a box around it in messages.
      <bdi key={i} dir="ltr" className="font-mono">
        {part.tex}
      </bdi>
    ) : (
      <Fragment key={i}>
        <span
          dir="ltr"
          aria-hidden
          className="[&_.katex]:text-[1em]"
          dangerouslySetInnerHTML={{ __html: part.html }}
        />
        {/* Read aloud as it is written. */}
        <bdi className="sr-only">{part.tex}</bdi>
      </Fragment>
    ),
  );
}
