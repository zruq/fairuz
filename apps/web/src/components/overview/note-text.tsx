import { useMemo } from 'react';
import { MathLabel } from '../chat/tokens/math-label.tsx';
import { noteLines } from './note-lines.ts';

/** How a note begins, line by line as it looks in it. What is around it has the size of its words. */
export function NoteText({ text }: { text: string }) {
  const lines = useMemo(() => noteLines(text), [text]);
  return lines.map(({ is, mark, text: line }, i) => (
    <span key={i} dir="auto" data-is={is}>
      {mark ? <i>{mark}</i> : null}
      <span>
        <MathLabel text={line} />
      </span>
    </span>
  ));
}
