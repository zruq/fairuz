import { Element, isTag, Text } from 'domhandler';
import katex from 'katex';

/** A formula written in LaTeX, as the MathML that a page draws. */
export function formulaHtml(tex: string, displayed: boolean): string {
  return katex.renderToString(tex.trim(), {
    displayMode: displayed,
    output: 'mathml',
    throwOnError: false,
    strict: false,
  });
}

/** `<mfenced>` is no longer drawn by browsers: the same with its brackets written out. */
export function writeOutFences(element: Element): void {
  const { open = '(', close = ')', separators = ',' } = element.attribs;
  const mark = (text: string) => new Element('mo', {}, [new Text(text)]);
  const parts = element.children.filter(isTag);
  const marks = Array.from(separators.replace(/\s+/g, ''));
  element.name = 'mrow';
  element.attribs = {};
  const inside = parts.flatMap((part, i) => {
    const separator = marks[Math.min(i, marks.length) - 1] ?? marks.at(-1);
    return i > 0 && separator ? [mark(separator), part] : [part];
  });
  element.children = [mark(open), ...inside, mark(close)];
  for (const child of element.children) child.parent = element;
}
