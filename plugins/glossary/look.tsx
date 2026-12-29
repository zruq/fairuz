import { Markdown } from 'fairuz';
import type { LookProps } from 'fairuz/next';
import './look.css';
import { type Glossary, type Term, termsIn, withoutTermLinks } from './term';

/** As many as there is room for on two pages. */
const MOST = 8;

/** A glossary from further away: a book that is open at its first words. */
export function GlossaryLook({ data }: LookProps<Glossary>) {
  const terms = termsIn(data).slice(0, MOST);
  const half = Math.ceil(terms.length / 2);
  return (
    <span className="glossary-look">
      <Page terms={terms.slice(0, half)} />
      <Page terms={terms.slice(half)} />
    </span>
  );
}

const Page = ({ terms }: { terms: readonly Term[] }) => (
  <span className="glossary-look-page">
    {terms.map(({ id, term, meaning }) => (
      <span key={id} dir="auto" className="glossary-look-entry">
        <b>
          <Markdown inline>{term}</Markdown>
        </b>
        <span>
          <Markdown inline>{withoutTermLinks(meaning)}</Markdown>
        </span>
      </span>
    ))}
  </span>
);
