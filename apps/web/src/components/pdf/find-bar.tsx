import { ph } from '@lingui/core/macro';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import type { RefObject } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { ChevronDownIcon, CloseIcon, SearchIcon } from '../ui/icons.tsx';
import { ToolButton } from './reader-toolbar.tsx';

/** What a search in the open file has found so far. */
export interface FoundText {
  /** False while there is nothing to look for. */
  active: boolean;
  total: number;
  /** There are more than that. */
  more?: boolean;
  /** Place of the current match among them all, from 1; 0 without one. */
  position: number;
  done: boolean;
  /** Some page so far has text; a scan has none. */
  hasText: boolean;
  step: (direction: 1 | -1) => void;
}

export interface FindBarProps {
  /** What is searched, when it is no file: “Find in this note”. */
  label?: string;
  query: string;
  onQuery: (query: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  search: FoundText;
  /** Pages whose text is still being read from their picture. */
  pagesLeft?: number;
  onClose: () => void;
}

/** Search in the open file or note. It takes the place of a name in the toolbar, so it never covers a page. */
export function FindBar({
  label,
  query,
  onQuery,
  inputRef,
  search,
  pagesLeft = 0,
  onClose,
}: FindBarProps) {
  const { t } = useLingui();
  const format = useFormatters();
  const name = label ?? t`Find in this file`;
  const { active, total, more, position, done, hasText, step } = search;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-0.5">
      <div className="fairuz-field flex h-7 min-h-0 min-w-0 flex-1 items-center gap-1.5 px-2 py-0">
        <SearchIcon size={13} className="shrink-0 text-tool" />
        <input
          ref={inputRef}
          type="text"
          role="searchbox"
          dir="auto"
          autoFocus
          spellCheck={false}
          aria-label={name}
          placeholder={name}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') step(e.shiftKey ? -1 : 1);
            else if (e.key === 'Escape') onClose();
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
          className="min-w-0 flex-1 bg-transparent text-stone-900 outline-none placeholder:text-stone-500"
        />
        <span
          role="status"
          className="shrink-0 text-xs whitespace-nowrap text-stone-500 tabular-nums"
        >
          {!active ? null : total > 0 ? (
            <Trans comment="Search in a PDF: which match is shown, and how many there are, e.g. 3 of 17">
              {ph({ position: format.number(position) })} of{' '}
              {ph({ total: `${format.number(total)}${more ? '+' : ''}` })}
            </Trans>
          ) : !done ? (
            <Trans>Searching…</Trans>
          ) : pagesLeft > 0 ? (
            <Plural
              comment="Search in a scanned PDF: nothing was found so far, and this many pages are still being turned into text"
              value={pagesLeft}
              one="Still reading # page"
              other="Still reading # pages"
            />
          ) : hasText ? (
            <Trans comment="Search in a PDF found nothing">No matches</Trans>
          ) : (
            <Trans comment="Search in a scanned PDF, which has only pictures of pages">
              This file has no text to search
            </Trans>
          )}
        </span>
      </div>
      <ToolButton
        aria-label={t`Previous match`}
        title={t`Previous match`}
        disabled={total === 0}
        onClick={() => step(-1)}
      >
        <ChevronDownIcon size={14} className="rotate-180" />
      </ToolButton>
      <ToolButton
        aria-label={t`Next match`}
        title={t`Next match`}
        disabled={total === 0}
        onClick={() => step(1)}
      >
        <ChevronDownIcon size={14} />
      </ToolButton>
      <ToolButton aria-label={t`Close search`} title={t`Close search`} onClick={onClose}>
        <CloseIcon size={13} />
      </ToolButton>
    </div>
  );
}
