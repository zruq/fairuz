import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { PdfCitation } from '@fairuz/contracts';
import { useCallback } from 'react';
import { usePageNames } from '../lib/page-names.ts';

/** What a saved item's citation button says, with the page as printed in the book. */
export function useCitationText(): (citation: PdfCitation) => string {
  const { t } = useLingui();
  const pages = usePageNames();
  return useCallback(
    ({ label, resourceId, pageNum }) => {
      if (label && !/^p\.\s*\d+$/.test(label)) {
        // Its text may name a PDF that is not in the project: leave that page number alone.
        return resourceId ? pages.citation(label, resourceId, pageNum) : label;
      }
      return t({
        message: `p. ${ph({ page: pages.name(resourceId ?? pages.onlyPdf, pageNum) })}`,
        comment: 'Short page reference on a citation button',
      });
    },
    [t, pages],
  );
}
