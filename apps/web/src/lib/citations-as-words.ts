import { msg, ph } from '@lingui/core/macro';
import { citedTextInAddress, mapOutsideCode, parseCitationHref } from '@fairuz/contracts';
import { i18n } from '../i18n/i18n.ts';

const PAGE_LINK = /(?<!\\)\[(?:\\.|[^\]\\])*\]\((fairuz-resource:[^)\s]+)\)/g;

/** A text with “(p. 12)” for each link to a page, for where nothing can open them. */
export function citationsAsWords(
  markdown: string,
  nameOf: (resourceId: string | null, page: number) => string,
): string {
  return mapOutsideCode(citedTextInAddress(markdown), (prose) =>
    prose.replace(PAGE_LINK, (link, href: string) => {
      const { resourceId = null, pageNum = null } = parseCitationHref(href) ?? {};
      if (pageNum === null) return link;
      const page = i18n._(
        msg({
          message: `p. ${ph({ page: nameOf(resourceId, pageNum) })}`,
          comment: 'Short page reference on a citation button',
        }),
      );
      return `(${page})`;
    }),
  );
}
