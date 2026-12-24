import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { WorkPages } from '@fairuz/contracts';
import { usePageNames } from './page-names.ts';

/** "pp. 12–18"; `name` says what a page is called in the book. */
export function usePagesText(): (pages: WorkPages, name: (page: number) => string) => string {
  const { t } = useLingui();
  return (pages, name) => {
    const from = name(pages.from);
    const to = name(pages.to);
    return pages.to > pages.from
      ? t({ message: `pp. ${from}–${to}`, comment: 'A range of book pages, short' })
      : t({
          message: `p. ${ph({ page: from })}`,
          comment: 'Short page reference on a citation button',
        });
  };
}

/** The same for a file of the open project. */
export function usePages(): (pages: WorkPages) => string {
  const names = usePageNames();
  const text = usePagesText();
  return (pages) =>
    text(pages, (page) =>
      page === pages.to ? names.name(pages.resourceId, page) : names.short(pages.resourceId, page),
    );
}
