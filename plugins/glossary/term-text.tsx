import { Markdown, useWords } from 'fairuz';
import { Fragment, type ReactNode, useMemo } from 'react';
import './glossary.css';
import { type Term, termTextParts } from './term';
import * as words from './words';

/** Draws the name of another term where a text uses it. */
export type LinkTerm = (name: string, label: ReactNode) => ReactNode;

/** A text of a glossary. Without `link`, other terms are only words. */
export function TermText({ text, link }: { text: string; link?: LinkTerm }) {
  const parts = useMemo(() => termTextParts(text), [text]);
  return parts.map((part, i) => {
    if (typeof part === 'string') {
      return (
        <Markdown key={i} inline>
          {part}
        </Markdown>
      );
    }
    const label = <Markdown inline>{part.label}</Markdown>;
    return <Fragment key={i}>{link ? link(part.term, label) : label}</Fragment>;
  });
}

/** Everything on one line of its own, so that it can be covered as one. */
const Said = ({ text, link }: { text: string; link?: LinkTerm }) => (
  <span className="glossary-said">
    <TermText text={text} link={link} />
  </span>
);

/** What a term means, then it at work, then where readers go wrong. */
export function Meaning({
  term: { meaning, example, notThis },
  link,
  isHidden = false,
}: {
  term: Pick<Term, 'meaning' | 'example' | 'notThis'>;
  link?: LinkTerm;
  /** Covered in its place, so that nothing moves when it is shown. */
  isHidden?: boolean;
}) {
  const { say, count } = useWords();
  const parts = [
    { label: count(words.examplesOf, example.length), texts: example },
    { label: say(words.watchOut), texts: notThis, isWarning: true },
  ];
  return (
    <div className="glossary-meaning" data-hidden={isHidden || undefined} inert={isHidden}>
      <p dir="auto">
        <Said text={meaning} link={link} />
      </p>
      {example.length + notThis.length > 0 ? (
        <dl>
          {parts.map(({ label, texts, isWarning }) =>
            texts.length > 0 ? (
              <div key={label} data-warning={isWarning}>
                <dt>
                  <span className="glossary-said">{label}</span>
                </dt>
                {texts.map((text, i) => (
                  // Two can say the same; their place tells them apart.
                  // oxlint-disable-next-line react/no-array-index-key
                  <dd key={i} dir="auto">
                    <Said text={text} link={link} />
                  </dd>
                ))}
              </div>
            ) : null,
          )}
        </dl>
      ) : null}
    </div>
  );
}
