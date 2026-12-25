import { useLingui } from '@lingui/react';
import { memo, useMemo } from 'react';
import { usePageLabels } from '../lib/page-names.ts';
import { citedTextOf, renderRichInline } from '../lib/rich-text.ts';
import { clickedLink, letSelect, pressLink } from '../lib/text-link.ts';

/** Markdown and formulas in a part of a line. `onPage` opens a page that the text links to. */
export const RichInline = memo(function RichInline({
  text,
  className = '',
  onPage,
}: {
  text: string;
  className?: string;
  onPage: (fileId: string, page: number, words: string) => void;
}) {
  const { i18n } = useLingui();
  const html = useMemo(() => ({ __html: renderRichInline(text) }), [text, i18n.locale]);
  return (
    <span
      className={`fairuz-inline ${className}`}
      onMouseDown={letSelect}
      onKeyDown={pressLink}
      onClick={(event) => {
        const link = clickedLink(event);
        if (!link?.dataset.fairuzPage) return;
        // A page of no file in particular is one of the only file there is.
        const { pdfs } = usePageLabels.getState();
        const file = link.dataset.fairuzPdf ?? (pdfs.length === 1 ? pdfs[0] : undefined);
        if (file) onPage(file, Number(link.dataset.fairuzPage), citedTextOf(link));
      }}
      dangerouslySetInnerHTML={html}
    />
  );
});
