import { type PurposeChange, withoutEscapes } from '@fairuz/contracts';
import { Fragment } from 'react';
import { changedText } from '../lib/changed-text.ts';

/** What went and what came, in the sentences it is in: all of it, so nothing gets in there unseen. */
export function ChangedText({ from, to }: PurposeChange) {
  const parts = changedText(withoutEscapes(from), withoutEscapes(to));
  if (parts.length === 0) return null;
  return (
    <p dir="auto" className="mt-0.5 font-reading text-sm leading-snug">
      {parts.map(({ kind, text }, i) => (
        // The parts of one change stay as they are.
        <Fragment key={i}>
          {kind === 'removed' ? (
            <del className="text-stone-500">{text}</del>
          ) : kind === 'added' ? (
            <ins className="text-stone-950 no-underline">{text}</ins>
          ) : (
            text
          )}{' '}
        </Fragment>
      ))}
    </p>
  );
}
